import {answer, answerDsh, answerOpenAI, available, preferred, clampReply} from './chat.js'
import * as audio from './audio.js'
import {createStore} from './history.js'
import {forTts, splitVoiceRuns} from './language.js'
import {tutorInstruction} from './tutor.js'
import {classifyUtterance} from './dialogue.js'
import {classifySpeechCommand} from './speech.js'
import {STATIC} from './build-env.js'
import {initOpenAI, snapshot as openaiSnapshot, updateOpenAI, clearOpenAIKey, fetchOpenAIModels, openaiEndpoints} from './openai.js'

const noOp = () => {}
const abortMessage = error => error?.name === 'AbortError' || /已取消/.test(error?.message || '')

function readFlag(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : raw === 'true'
  } catch {return fallback}
}

function readPref(key) {
  try {return localStorage.getItem(key) || ''} catch {return ''}
}

function writePref(key, value) {
  try {localStorage.setItem(key, String(value))} catch {}
}

export function createSession(callbacks = {}) {
  const emit = name => (...args)=>callbacks[name]?.(...args)
  const onPhase = emit('onPhase'), onUser = emit('onUser'), onUserDraft = emit('onUserDraft')
  const onAssistantStart = emit('onAssistantStart'), onAssistantText = emit('onAssistantText')
  const onAssistantDone = emit('onAssistantDone'), onAssistantStopped = emit('onAssistantStopped')
  const onAssistantFailed = emit('onAssistantFailed'), onNotice = emit('onNotice')
  const onHistory = emit('onHistory'), onModels = emit('onModels')
  const onBackendChange = emit('onBackendChange'), onConversationLoaded = emit('onConversationLoaded')
  const onMic = emit('onMic'), onBackendState = emit('onBackendState')
  const onSpeech = emit('onSpeech')

  const backendChoices = STATIC ? ['ollama','openai'] : ['ollama','dsh','openai']
  const defaultBackend = STATIC ? 'openai' : 'ollama'
  let backend = readPref('shengjian-backend') || defaultBackend
  if (!backendChoices.includes(backend)) backend = defaultBackend
  initOpenAI()
  const store = createStore(backend)
  if (store.enabled && store.current?.id && backendChoices.includes(store.current.backend)) backend = store.current.backend
  let model = null
  let connectionId = 0
  let session = false, waiting = false, muted = false
  let replaying = false
  let duplex = readFlag('shengjian-duplex', true)
  let dshMode = readPref('shengjian-dsh-mode') === 'thinking' ? 'thinking' : 'fast'
  let speechMode = 'normal', speechSettings = {language:'auto',rate:1}
  let lastSpeech = {action:null,source:null,caption:''}
  const savedSensitivity = (readPref('shengjian-barge-sensitivity') || 'stable')
  if (savedSensitivity !== audio.microphoneState().sensitivity) audio.setBargeSensitivity(savedSensitivity)
  if (readFlag('shengjian-barge-confirm', true) !== audio.bargeSettings().confirm) audio.setBargeConfirm(readFlag('shengjian-barge-confirm', true))
  let current = null, draft = null, sequence = 0
  let permission = false, quiet = false, watchdog = null
  let clarifyStreak = 0, quietStreak = 0
  let currentPhase = 'idle'

  const historyView = () => ({
    enabled:store.enabled,
    current:store.current,
    records:store.records,
    backend,
    storageOk:store.storageOk
  })
  const publishHistory = () => onHistory(historyView())
  const publishMic = () => onMic(audio.microphoneState())
  const phase = (name, hint) => {
    currentPhase = name
    onPhase(name, hint)
  }
  const context = () => store.context()
  const speechView = () => ({mode:speechMode,...speechSettings,last:lastSpeech,dshMode})
  const publishSpeech = last => {
    if (last) lastSpeech = {...last}
    onSpeech(speechView())
  }
  const resetSpeech = () => {
    speechMode = 'normal'
    speechSettings = {language:'auto',rate:1}
    publishSpeech({action:null,source:null,caption:''})
  }

  function trackInput() {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      if (session && !current && !waiting) {
        end()
        onNotice('麦克风未返回音频，请检查输入设备')
      }
    }, 16000)
  }

  function discardDraft() {
    if (draft) {
      draft = null
      onUserDraft('', {discard:true})
    }
  }

  function stopCurrent(mark = true) {
    if (!current) return null
    const reply = current
    current = null
    reply.controller.abort()
    audio.speaker.cancel()
    if (mark) onAssistantStopped(reply.id, reply.text, reply.complete)
    return reply
  }

  function end() {
    sequence++
    session = waiting = false
    replaying = false
    clearTimeout(watchdog)
    stopCurrent()
    audio.close()
    discardDraft()
    quiet = false
    clarifyStreak = quietStreak = 0
    resetSpeech()
    publishMic()
    phase('idle')
  }

  function resumeListening({seed = false, hint} = {}) {
    if (!session) {
      audio.close()
      publishMic()
      phase('idle')
      return
    }
    const id = ++sequence
    quiet = false
    phase('resume')
    setTimeout(() => {
      if (id !== sequence || !session || current) return
      try {
        audio.listen({seed})
        trackInput()
        publishMic()
        phase('listening', hint)
      } catch (error) {
        end()
        onNotice(error.message)
      }
    }, 180)
  }

  function interruptToListening({seed = false, hint = '已停止朗读，正在听你说'} = {}) {
    replaying = false
    audio.speaker.cancel()
    if (!session) {
      stopCurrent()
      publishMic()
      phase('idle')
      return
    }
    clearTimeout(watchdog)
    stopCurrent()
    discardDraft()
    sequence++
    quiet = false
    audio.speaker.cancel()
    try {
      audio.listen({seed})
    } catch (error) {
      end()
      onNotice(error.message)
      return
    }
    trackInput()
    publishMic()
    phase('listening', hint)
  }

  function inputEvent(data) {
    if (!session) return
    if (data.type === 'permission') {
      permission = true
      phase('loading')
    }
    if (data.type === 'progress' && permission) {
      phase('loading', `中英混合识别 · ${Math.round(100 * data.loaded / Math.max(1, data.total))}%`)
    }
    if (data.type === 'error') {
      end()
      onNotice(data.message)
      return
    }
    if (data.type === 'refining') {
      phase('resume', '正在用本机强模型重识别定稿，保留中英文原词')
      publishMic()
      return
    }
    if (data.type === 'bargein') {
      publishMic()
      if (current && session) interruptToListening({seed:true, hint:'已打断回答，继续听你说'})
      else if (replaying && session) interruptToListening({seed:true, hint:'已打断跟读，继续听你说'})
      return
    }
    if (waiting || current) return
    if (data.type === 'heartbeat') {
      trackInput()
      publishMic()
    }
    if (data.type === 'quiet') {
      discardDraft()
      quiet = true
      quietStreak++
      trackInput()
      phase('listening', quietStreak >= 2
        ? '没听清没关系，慢慢说一句短的就好'
        : '还没有听清，请再说一次')
    }
    if (data.type === 'partial') {
      trackInput()
      draft = {text:data.text}
      onUserDraft(data.text)
      phase('listening', data.text)
    }
    if (data.type === 'final') {
      draft = null
      onUserDraft('', {discard:true})
      if (data.warning) onNotice(data.warning)
      ask(data.text)
    }
  }
  const sessionInput = data => {
    if (data.type === 'final' || data.type === 'quiet') waiting = false
    if (data.type === 'final') quietStreak = 0
    inputEvent(data)
  }

  async function connectOllama() {
    const id = ++connectionId
    onBackendState({backend:'ollama',status:'connecting'})
    try {
      const names = await available()
      if (id !== connectionId) return false
      if (!names.includes(model)) model = names.includes(preferred) ? preferred : names[0]
      onModels(names, model)
      onBackendState({backend:'ollama',status:'online',model})
      return true
    } catch (error) {
      if (id !== connectionId) return false
      model = null
      onModels([], null)
      onBackendState({backend:'ollama',status:'offline',message:error.message})
      onNotice(error.name === 'TimeoutError' ? '连接本机 Ollama 超时' : error.message)
      return false
    }
  }

  async function inspectDsh() {
    try {
      const response = await fetch('/api/dsh/info', {cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(5000)})
      if (!response.ok) throw Error('本机 DSH 状态不可用')
      const info = await response.json()
      if (!info.available) throw Error('本机 DSH 运行时不可用')
      onBackendState({backend:'dsh',status:'online',...info})
      return info
    } catch (error) {
      onBackendState({backend:'dsh',status:'offline',message:error.message})
      return null
    }
  }

  async function connectOpenAI() {
    const id = ++connectionId
    onBackendState({backend:'openai',status:'connecting'})
    const cfg = openaiSnapshot()
    try {
      openaiEndpoints(cfg.baseUrl)
      if (!cfg.model) throw Error('请填写或从 /models 选择模型名')
      if (id !== connectionId) return false
      onBackendState({backend:'openai',status:'online',model:cfg.model,baseUrl:cfg.baseUrl})
      return true
    } catch (error) {
      if (id !== connectionId) return false
      onBackendState({backend:'openai',status:'offline',message:error.message})
      return false
    }
  }

  async function ensureBackend() {
    if (backend === 'dsh') {
      const info = await inspectDsh()
      if (!info) throw Error('本机 DSH 不可用；没有回退到 Ollama 直连')
      return
    }
    if (backend === 'openai') {
      const cfg = openaiSnapshot()
      try {
        openaiEndpoints(cfg.baseUrl)
        if (!cfg.model) throw Error('请先填写 OpenAI 兼容模型名')
        onBackendState({backend:'openai',status:'online',model:cfg.model,baseUrl:cfg.baseUrl})
        return
      } catch (error) {
        onBackendState({backend:'openai',status:'offline',message:error.message})
        throw error
      }
    }
    if (!model && !await connectOllama()) throw Error('请先连接本机 Ollama，再重新发送')
  }

  async function ask(text, {reuse = false} = {}) {
    text = String(text || '').trim().slice(0,800)
    if (waiting || !text) return
    clearTimeout(watchdog)
    sequence++
    replaying = false
    stopCurrent(true)
    if (session) {
      audio.detachAsr()
      audio.armBarge(duplex)
    }
    discardDraft()
    if (!reuse) onUser(text)
    const reply = current = {
      id:sequence,
      controller:new AbortController(),
      text:'',
      complete:false,
      decision:null
    }
    onAssistantStart(reply.id)
    publishSpeech({action:null,source:null,caption:''})
    const command = classifySpeechCommand(text)
    if (command.adjust.language) speechSettings.language = command.adjust.language
    if (command.adjust.rate !== null) speechSettings.rate = command.adjust.rate
    let forceSpeak = false
    if (command.type === 'restore' || command.type === 'continue' && speechMode === 'quiet') {
      speechMode = 'normal'
      forceSpeak = true
      publishSpeech({action:'speak',source:'local',caption:'已恢复朗读，只读接下来的新回复',reason:command.type})
    } else if (command.type === 'quiet' || command.type === 'no_reply') {
      if (command.scope === 'session') speechMode = 'quiet'
      const caption = speechMode === 'quiet' && command.scope === 'turn'
        ? '仍在静音，等待你说“可以说话了”'
        : command.caption
      reply.complete = true
      reply.text = caption
      reply.decision = 'no_reply'
      onAssistantText(reply.id,caption)
      publishSpeech({action:'no_reply',source:'local',caption,reason:command.type})
      store.savePair(text,caption,{assistantKind:'silent'})
      onAssistantDone(reply.id,caption,{
        saved:Boolean(store.enabled && store.storageOk && store.current?.id),
        kind:'silent',
        speechDecision:'no_reply',
        silentSource:'local',
        spoken:false
      })
      publishHistory()
      clarifyStreak = 0
      current = null
      if (session) resumeListening({seed:false,hint:caption})
      else phase('idle',caption)
      return
    } else if (command.type === 'adjust' || command.type === 'continue') {
      forceSpeak = true
      publishSpeech({
        action:'speak',
        source:'local',
        caption:command.type === 'adjust'
          ? `已应用${command.adjust.language ? '回复语言' : ''}${command.adjust.language && command.adjust.rate !== null ? '与' : ''}${command.adjust.rate !== null ? ` ${speechSettings.rate}× 语速` : ''}`
          : '继续回答',
        reason:command.type
      })
    } else publishSpeech()
    phase('thinking')
    let spoken = false
    let queue
    const canSpeak = speechMode === 'normal' && !muted
    const tutor = callbacks.tutor?.() || null
    const voiceOptions = callbacks.voices?.() || {}
    const ttsOptions = {
      backend:STATIC ? 'neu' : voiceOptions.ttsBackend === 'breeze' ? 'breeze' : 'neu',
      breezeVoices:voiceOptions.breeze || {}
    }
    const sentenceRuns = sentence => {
      const voices = callbacks.voices?.() || {}
      const zhVoice = voices.zh || callbacks.voice?.()
      const enVoice = voices.en || zhVoice
      if (!tutor) return [{text:forTts(sentence,'zh'),language:'zh',voice:zhVoice}]
      // 显式“English”只约束模型作答语言；最终朗读始终按该句实际文字选音色，模型偶发中文也不会交给英文声库。
      return splitVoiceRuns(sentence).map(run => ({
        text:forTts(run.text,run.language),
        language:run.language,
        voice:run.language === 'en' ? enVoice : zhVoice
      }))
    }
    const silence = error => {
      if (current !== reply) return
      onNotice('朗读不可用，已保留文字：' + error.message)
      phase('writing', '暂时只显示文字')
    }
    try {
      if (canSpeak) {
        try {
          await audio.unlock()
          if (current !== reply) return
          queue = audio.speaker.queue(
            callbacks.temperature?.() ?? 0.3,
            data => {
              if (current !== reply) return
              if (data.type === 'audio' && !spoken) {
                spoken = true
                phase('speaking')
              }
              if (data.type === 'progress' && data.stage === 'breeze-audio') {
                if (!spoken) {spoken = true;phase('speaking')}
                phase('speaking', `本机 Breeze 已生成 ${data.seconds} 秒语音，继续下一句`)
              } else if (data.type === 'progress') {
                phase('writing', `正在加载本地音色 · ${Math.round(100 * data.loaded / Math.max(1, data.total))}%`)
              }
            },
            silence,
            ttsOptions
          )
        } catch (error) {silence(error)}
      }
      let speechChars = 0, speechSentences = 0
      const onDecision = decision => {
        if (current !== reply) return
        reply.decision = decision.action
        const caption = decision.action === 'no_reply'
          ? speechMode === 'quiet' ? '会话静音中，等待你说“可以说话了”' : '本轮不朗读，继续听你说'
          : canSpeak ? '' : speechMode === 'quiet' ? '会话静音中，本轮只显示文字' : '静音朗读中，本轮只显示文字'
        publishSpeech({action:decision.action,source:'model',caption})
      }
      const onText = partial => {
        if (current !== reply) return
        const shown = tutor ? clampReply(partial,false,3,360) : partial
        reply.text = shown
        if (currentPhase === 'thinking' && shown) phase('writing')
        onAssistantText(reply.id, shown)
      }
      const onSentence = sentence => {
        if (current !== reply || !queue) return
        let part = String(sentence || '').trim()
        if (!part) return
        if (tutor) {
          if (speechSentences >= 3 || speechChars >= 360) return
          const budget = 360 - speechChars
          part = part.slice(0,budget)
          if (!part) return
          speechSentences += (part.match(/[。！？!?]+|\.(?=\s|$)/g) || []).length
          speechChars += part.length
        }
        for (const run of sentenceRuns(part)) {
          if (!run.voice || !run.text || !/[\p{L}\p{N}]/u.test(run.text)) continue
          queue.push(run.text, run.voice, run.language, speechSettings.rate)
        }
      }
      const check = classifyUtterance(text, tutor, clarifyStreak + 1)
      if (check.clarify) {
        // 明确的口癖音串/随机词不送进对话模型，避免生成看似听懂了的大段答案。
        clarifyStreak++
        reply.complete = true
        reply.text = check.text
        onAssistantText(reply.id, check.text)
        onSentence(check.text)
        store.savePair(text, check.text, {assistantKind:check.kind})
        onAssistantDone(reply.id, check.text, {
          saved:Boolean(store.enabled && store.storageOk && store.current?.id),
          kind:check.kind,
          localClarification:true,
          spoken:Boolean(queue)
        })
        publishHistory()
        await queue?.drain()
        if (current === reply) {
          current = null
          resumeListening({seed:false, hint:'没太听清，可以再说一次'})
        }
        return
      }
      clarifyStreak = 0
      await ensureBackend()
      reply.controller.signal.throwIfAborted()
      const messages = context()
      const speech = {...speechSettings,quiet:speechMode === 'quiet'}
      const result = backend === 'dsh'
        ? await answerDsh(messages, text, reply.controller.signal, onText, onSentence, tutor, {speech,onDecision,dshMode,forceSpeak})
        : backend === 'openai'
          ? await answerOpenAI(openaiSnapshot(), messages, text, reply.controller.signal, onText, onSentence, {
            ...(tutor ? {system:tutorInstruction(tutor)} : {}),
            speech,
            onDecision,
            forceSpeak,
            backend:'openai'
          })
          : await answer(model, messages, text, reply.controller.signal, onText, onSentence, {
            ...(tutor ? {system:tutorInstruction(tutor)} : {}),
            speech,
            onDecision,
            forceSpeak,
            backend:'ollama'
          })
      if (current !== reply) return
      if (result.action === 'no_reply') {
        if (forceSpeak) throw Error('模型没有按本轮明确设置返回可朗读正文，请再试一次')
        const caption = speechMode === 'quiet' ? '仍在静音，等待你说“可以说话了”' : '本轮不朗读，继续听你说'
        reply.complete = true
        reply.text = caption
        onAssistantText(reply.id, caption)
        publishSpeech({action:'no_reply',source:'model',caption})
        store.savePair(text,caption,{assistantKind:'silent'})
        onAssistantDone(reply.id,caption,{
          saved:Boolean(store.enabled && store.storageOk && store.current?.id),
          kind:'silent',
          speechDecision:'no_reply',
          silentSource:'model',
          spoken:false
        })
        publishHistory()
        current = null
        if (session) resumeListening({seed:false,hint:caption})
        else phase('idle',caption)
        return
      }
      let content = result.text
      if (tutor) content = clampReply(content,true,3,360)
      if (!content) throw Error('模型没有返回可显示的文字，请换个问法')
      reply.complete = true
      reply.text = content
      onAssistantText(reply.id, content)
      const kind = speechMode === 'quiet' ? 'quiet' : muted ? 'muted' : undefined
      store.savePair(text, content, kind ? {assistantKind:kind} : {})
      publishSpeech({
        action:'speak',
        source:'model',
        caption:canSpeak ? '' : speechMode === 'quiet' ? '会话静音中，文字已显示但未朗读' : '静音朗读中，文字已显示但未朗读'
      })
      onAssistantDone(reply.id, content, {
        saved:Boolean(store.enabled && store.storageOk && store.current?.id),
        ...(kind ? {kind} : {}),
        speechDecision:'speak',
        spoken
      })
      publishHistory()
      await queue?.drain()
    } catch (error) {
      if (current !== reply || abortMessage(error)) return
      audio.speaker.cancel()
      const message = error.message || '本机模型请求失败'
      if (backend === 'ollama' && /无法连接|模型已不可用|没有可用/.test(message)) {
        model = null
        onModels([],null)
        onBackendState({backend:'ollama',status:'offline',message})
      }
      if (reply.text) onAssistantFailed(reply.id, reply.text, message)
      else {
        current = null
        onAssistantFailed(reply.id, '', message)
      }
      onNotice(message)
      if (session) {
        current = null
        resumeListening({seed:false, hint:'上一条未完成，可以继续问'})
      } else {
        current = null
        publishMic()
        phase('idle')
      }
      return
    }
    if (current === reply) {
      current = null
      resumeListening({seed:false})
    }
  }

  async function begin() {
    if (session || current) return
    if (replaying) {
      replaying = false
      audio.speaker.cancel()
    }
    const id = ++sequence
    resetSpeech()
    permission = quiet = false
    session = true
    waiting = true
    phase('loading')
    publishMic()
    try {
      const tasks = [audio.openInput(sessionInput)]
      if (backend === 'ollama') tasks.push(connectOllama())
      else if (backend === 'openai') tasks.push(connectOpenAI())
      else await inspectDsh()
      const [, connected] = await Promise.all(tasks)
      if (id !== sequence) return
      if (backend === 'ollama' && !connected) {
        end()
        return
      }
      if (backend === 'openai' && !connected) {
        end()
        return
      }
      if (backend === 'dsh' && !await inspectDsh()) {
        end()
        onNotice('本机 DSH 不可用；没有回退到 Ollama 直连')
        return
      }
      waiting = false
      audio.listen({seed:false})
      trackInput()
      publishMic()
      phase('listening')
    } catch (error) {
      if (id !== sequence) return
      end()
      onNotice(error.message)
    }
  }

  function manualAction() {
    if (replaying) {
      replaying = false
      interruptToListening({seed:false, hint:'已停止跟读，正在听你说'})
      return
    }
    if (current) {
      interruptToListening({seed:false, hint:'已手动打断，正在听你说'})
      return
    }
    if (session && !waiting) {
      audio.finish()
      waiting = true
      phase('resume', '正在整理这一句')
      setTimeout(() => {
        if (waiting && !current && session) {
          waiting = false
          phase('listening')
        }
      }, 4500)
    }
  }

  async function replaySentence(text, {rate = 1} = {}) {
    text = String(text || '').trim().slice(0,800)
    if (!text || waiting || current) return false
    if (muted) {
      onNotice('已开启静音朗读；关闭静音后再重听')
      return false
    }
    if (speechMode === 'quiet') {
      speechMode = 'normal'
      publishSpeech({action:'speak',source:'local',caption:'已退出会话静音并重听你点选的句子'})
    }
    const tutor = callbacks.tutor?.() || null
    const voices = callbacks.voices?.() || {}
    const replayTtsOptions = {
      backend:STATIC ? 'neu' : voices.ttsBackend === 'breeze' ? 'breeze' : 'neu',
      breezeVoices:voices.breeze || {}
    }
    const zhVoice = voices.zh || callbacks.voice?.()
    const enVoice = voices.en || zhVoice
    const runs = !tutor
      ? [{text:forTts(text,'zh'),language:'zh',voice:zhVoice}]
      : splitVoiceRuns(text).map(run => ({
        text:forTts(run.text,run.language),
        language:run.language,
        voice:run.language === 'en' ? enVoice : zhVoice
      }))
    const token = ++sequence
    replaying = true
    audio.speaker.cancel()
    if (session) {
      audio.detachAsr()
      audio.armBarge(duplex)
    }
    phase('speaking', rate === 1 ? `重听：${text}` : `慢速重听（实验性 ${rate}× 变速，非引擎原生语速）：${text}`)
    try {
      await audio.unlock()
      if (token !== sequence) return false
      const queue = audio.speaker.queue(
        callbacks.temperature?.() ?? 0.3,
        data => {
          if (token !== sequence || data.type !== 'progress') return
          if (data.stage === 'breeze-audio') phase('speaking', `本机 Breeze 已生成 ${data.seconds} 秒语音，继续重听`)
          else phase('speaking', `正在准备本地音色 · ${Math.round(100 * data.loaded / Math.max(1, data.total))}%`)
        },
        error => {
          if (token === sequence && error?.name !== 'AbortError') {
            replaying = false
            onNotice('重听不可用：' + error.message)
          }
        },
        replayTtsOptions
      )
      for (const run of runs) {
        if (!run.voice || !run.text || !/[\p{L}\p{N}]/u.test(run.text)) continue
        queue.push(run.text,run.voice,run.language,rate)
      }
      await queue.drain()
    } catch (error) {
      if (!abortMessage(error)) onNotice('重听失败：' + (error.message || '语音合成不可用'))
    }
    if (token !== sequence) return false
    replaying = false
    if (session) resumeListening({seed:false, hint:'跟读结束，继续听你说'})
    else phase('idle')
    return true
  }

  function setBackend(next) {
    if (!backendChoices.includes(next) || next === backend) return
    if (session || current) end()
    backend = next
    writePref('shengjian-backend', backend)
    store.startNew(backend)
    publishHistory()
    onConversationLoaded(store.current, {reset:true})
    onBackendChange(backend)
    if (backend === 'ollama') connectOllama()
    else if (backend === 'openai') connectOpenAI()
    else inspectDsh()
  }

  function setModel(next) {
    model = next || null
    writePref('shengjian-model', model || '')
    onBackendState({backend:'ollama',status:model ? 'online' : 'offline',model})
  }

  function setMuted(next) {
    muted = Boolean(next)
    writePref('shengjian-muted', String(muted))
    if (muted && replaying) {
      replaying = false
      audio.speaker.cancel()
      if (session) interruptToListening({seed:false, hint:'已静音，继续听你说'})
      else phase('idle', '已静音')
    } else if (current && muted) {
      audio.speaker.cancel()
      phase('writing', '已静音，本轮只显示文字')
    } else if (current && !muted) phase('writing', '下轮回复恢复朗读')
    return muted
  }

  function restoreSpeech() {
    if (speechMode !== 'quiet') {
      publishSpeech({action:null,source:'local',caption:'当前没有静音'})
      return false
    }
    speechMode = 'normal'
    publishSpeech({action:null,source:'local',caption:'已恢复朗读，只读接下来的新回复'})
    phase(session ? 'listening' : 'idle', '已恢复朗读，只读接下来的新回复')
    return true
  }

  function setDshMode(next) {
    dshMode = next === 'thinking' ? 'thinking' : 'fast'
    writePref('shengjian-dsh-mode',dshMode)
    publishSpeech()
    if (backend === 'dsh') inspectDsh()
    return dshMode
  }

  function setDuplex(next) {
    duplex = Boolean(next)
    writePref('shengjian-duplex', String(duplex))
    if (session && (current || waiting)) audio.armBarge(duplex)
    publishMic()
    return duplex
  }

  function setBargeSensitivity(next) {
    const value = audio.setBargeSensitivity(next)
    writePref('shengjian-barge-sensitivity',value)
    publishMic()
    return value
  }

  function setBargeConfirm(next) {
    const value = audio.setBargeConfirm(next)
    writePref('shengjian-barge-confirm',String(value))
    publishMic()
    return value
  }

  function toggleHistory(enabled) {
    if (session || current) end()
    store.setEnabled(enabled, backend)
    publishHistory()
    onConversationLoaded(store.current, {reset:enabled})
    phase('idle', enabled ? '历史已开启，后续完整问答将保存在此浏览器' : '历史已关闭，已有记录不会被修改或删除')
  }

  function loadConversation(id) {
    if (session || current) end()
    clarifyStreak = quietStreak = 0
    resetSpeech()
    const saved = store.switchTo(id)
    if (!saved) return null
    if (saved.backend !== backend) {
      backend = saved.backend
      writePref('shengjian-backend', backend)
      onBackendChange(backend)
      if (backend === 'ollama') connectOllama()
      else if (backend === 'openai') connectOpenAI()
    }
    publishHistory()
    onConversationLoaded(saved)
    phase('idle', '已恢复这段文字对话，可以继续提问')
    return saved
  }

  function newConversation() {
    if (session || current) end()
    clarifyStreak = quietStreak = 0
    resetSpeech()
    if (!store.enabled) {
      store.startNew(backend)
      onConversationLoaded(store.current, {reset:true})
      phase('idle','新对话已就绪；历史开关关闭，刷新后不保留')
      return
    }
    store.startNew(backend)
    publishHistory()
    onConversationLoaded(store.current, {reset:true})
    phase('idle','新对话已就绪')
  }

  function deleteConversation(id) {
    if (!store.enabled) return false
    if (current && store.current.id === id) end()
    const removed = store.remove(id)
    publishHistory()
    if (removed && (!store.current.id)) onConversationLoaded(store.current, {reset:true})
    return removed
  }

  function clearConversations() {
    if (!store.enabled) return false
    if (session || current) end()
    const cleared = store.clearEverything()
    publishHistory()
    onConversationLoaded(store.current, {reset:true})
    return cleared
  }

  function init() {
    muted = readFlag('shengjian-muted', false)
    const savedModel = readPref('shengjian-model')
    onBackendChange(backend)
    publishHistory()
    publishMic()
    onConversationLoaded(store.current)
    publishSpeech()
    if (savedModel) model = savedModel
    if (backend === 'ollama') connectOllama()
    else if (backend === 'openai') connectOpenAI()
    else inspectDsh()
    phase('idle')
  }

  function connect() {
    if (backend === 'openai') return connectOpenAI()
    if (backend === 'dsh') return inspectDsh()
    return connectOllama()
  }

  function openaiState() {
    return openaiSnapshot()
  }

  function setOpenAIConfig(patch) {
    const snap = updateOpenAI(patch)
    if (backend === 'openai') connectOpenAI()
    return snap
  }

  function clearOpenAIKeyState() {
    const snap = clearOpenAIKey()
    if (backend === 'openai') connectOpenAI()
    return snap
  }

  async function fetchOpenAIModelsState(signal = AbortSignal.timeout(15000)) {
    const names = await fetchOpenAIModels(openaiSnapshot(), signal)
    return names
  }

  return {
    init, begin, end, ask, manualAction, replaySentence,
    setBackend, setModel, setMuted, setDuplex, toggleHistory,
    setBargeSensitivity, setBargeConfirm, setDshMode, restoreSpeech,
    loadConversation, newConversation, deleteConversation, clearConversations,
    connect, inspectDsh, openaiState, setOpenAIConfig,
    clearOpenAIKey:clearOpenAIKeyState, fetchOpenAIModels:fetchOpenAIModelsState,
    get backend() {return backend},
    get model() {return model},
    get dshMode() {return dshMode},
    get muted() {return muted},
    get duplex() {return duplex},
    get replaying() {return replaying},
    get session() {return session},
    get waiting() {return waiting},
    get current() {return current},
    get store() {return store},
    get pending() {return waiting},
    state() {return {backend,model,muted,duplex,dshMode,speech:speechView(),session,waiting,current:Boolean(current),replaying,mic:audio.microphoneState(),barge:audio.bargeSettings()}}
  }
}
