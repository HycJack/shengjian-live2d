import {icon} from './visual.js'
import {createAvatarStage} from './avatar-stage.js'
import {createLive2DStage} from './live2d-stage.js'
import {createSession} from './session.js'
import {loadVoices, saveVoice} from './voices.js'
import {backendName,messageKindLabel} from './history.js'
import {splitSentences} from './language.js'
import {STATIC} from './build-env.js'
import {setupOpenAIUi} from './openai-ui.js'
import {registerAppWorker} from './sw-client.js'

const byId = id => document.getElementById(id)
const stageElement = byId('stage')
let canvas = byId('avatarCanvas')
const messages = byId('messages')
const log = byId('log')
const emptyState = byId('emptyState')
const prompt = byId('prompt')
const notice = byId('notice')
const backendSelect = byId('backendSelect')
const modelSelect = byId('modelSelect')
const voiceSelect = byId('voiceSelect')
const enVoiceSelect = byId('enVoiceSelect')
const temperature = byId('temperature')
const modelPick = byId('modelPick')
const scenePick = byId('scenePick')
const coachScene = byId('coachScene')
const coachLevel = byId('coachLevel')
const replyMode = byId('replyMode')
const coachGoal = byId('coachGoal')
const asrModelSelect = byId('asrModel')
const ttsBackend = byId('ttsBackend')
const breezeEnVoice = byId('breezeEnVoice')
const breezeZhVoice = byId('breezeZhVoice')
const bargeSensitivity = byId('bargeSensitivity')
const bargeConfirm = byId('bargeConfirm')
const historyToggle = byId('historyToggle')
const historyDialog = byId('historyDialog')
const confirmDialog = byId('confirmDialog')
const startButton = byId('start')
const interruptButton = byId('interrupt')

const preferences = {
  get temperature() {
    const value = Number(localStorage.getItem('shengjian-temperature'))
    return Number.isFinite(value) && value >= .1 && value <= .7 ? value : Number(temperature.value)
  }
}

if (STATIC) {
  backendSelect.querySelector('option[value="dsh"]')?.remove()
  ttsBackend.replaceChildren(new Option('NeuTTS Mini 1 · 浏览器内 WASM','neu'))
  asrModelSelect.replaceChildren(new Option('中英流式轻量 · 浏览器内 WASM','small'))
  const enBreezeLabel = breezeEnVoice.closest('label')
  const zhBreezeLabel = breezeZhVoice.closest('label')
  if (enBreezeLabel) enBreezeLabel.hidden = true
  if (zhBreezeLabel) zhBreezeLabel.hidden = true
  const dshMode = byId('dshModeLabel')
  if (dshMode) dshMode.hidden = true
  const nova = modelPick.querySelector('option[value="nova"]')
  if (nova) nova.remove()
  const localNote = document.querySelector('.local-note')
  if (localNote) localNote.textContent = '公开轻量版：中英流式识别与 NeuTTS Mini 1 都在浏览器内按需加载 WASM，模型来自当前静态站，不上传录音、不调用云端语音。Breeze、强识别终审与 DSH 仅保留在本机完整版。'
}

let voices = []
let selectedVoice = null
let selectedEnVoice = null
let session, openaiUi
let historyView = null
let previewId = null
let currentAssistant = null
let completedAssistant = null
let draftBlock = null
let latestAssistantText = ''
let lastQuestion = ''
let latestPhase = 'idle'
let latestHint = ''
let flashTimer = null
let lastModels = []
let stageRenderer
let usingFallback = false
const savedScene = (() => {
  try {return localStorage.getItem('shengjian-avatar-scene') || 'moon'} catch {return 'moon'}
})()

function stageMeta() {
  if (usingFallback) return '原创 Canvas 回退角色 · 非 Live2D Cubism'
  const state = stageRenderer?.getState?.()
  if (state?.isCubism && state.loaded) return `Live2D Cubism 4 · ${state.modelLabel} · 实际播放音频驱动口型`
  return 'Live2D Cubism 4 · 正在载入本地模型…'
}

function setSubtitle(text, meta = stageMeta()) {
  byId('subtitle').textContent = text
  byId('subtitleMeta').textContent = meta
}
function paintSpeech(speech) {
  if (!speech) return
  const box = byId('speechPolicy'), label = byId('speechPolicyText'), restore = byId('speechRestore')
  const parts = []
  if (speech.mode === 'quiet') parts.push('会话静音 · 等待你恢复')
  else if (speech.last.action === 'no_reply') parts.push(speech.last.source === 'model' ? '模型判断本轮不朗读' : '本轮不朗读')
  else if (speech.last.caption) parts.push(speech.last.caption)
  if (speech.language !== 'auto') parts.push(speech.language === 'en' ? 'English 回复' : '中文回复')
  if (speech.rate !== 1) parts.push(`${speech.rate}× 语速`)
  box.hidden = !parts.length
  box.dataset.mode = speech.mode
  box.dataset.action = speech.last.action || 'none'
  label.textContent = parts.join(' · ')
  restore.hidden = speech.mode !== 'quiet'
}

function fallbackStage(reason) {
  if (usingFallback) return
  usingFallback = true
  try { stageRenderer?.destroy?.() } catch {}
  const stale = byId('avatarCanvas')
  if (stale) {
    const fresh = stale.cloneNode(false)
    fresh.removeAttribute('style')
    fresh.id = 'avatarCanvas'
    stale.replaceWith(fresh)
    canvas = fresh
  }
  stageRenderer = createAvatarStage(canvas,stageElement)
  stageRenderer.setScene(savedScene)
  stageRenderer.setPhase(latestPhase)
  canvas.style.opacity = '1'
  modelPick.disabled = true
  setSubtitle(defaultSubtitle(latestPhase), 'Live2D 加载失败 · 已回退为原创 Canvas 角色（非 Live2D Cubism）')
  if (reason) console.warn('Live2D 加载失败，已回退 Canvas：', reason.message || reason)
}

stageRenderer = createLive2DStage(canvas,stageElement,{
  onFallback:fallbackStage,
  onModelChange(id,definition) {
    modelPick.value = id
    try {localStorage.setItem('shengjian-avatar-model',id)} catch {}
    setSubtitle(byId('subtitle').textContent)
  }
})
stageRenderer.boot()
stageRenderer.setScene(savedScene)
scenePick.value = savedScene
canvas.style.opacity = '1'

function defaultSubtitle(phase) {
  return {
    idle:'点「开始连续对话」开口说，或直接输入文字。',
    loading:'正在本机载入中英混合识别；首次读取后可缓存。',
    listening:'中/English 夹着说，停顿后自动发送；也可打字。',
    thinking:'外教在思考怎么回应。随时可以直接开口打断。',
    writing:'正在组织回答…',
    speaking:'正在朗读；直接开口会停音并转去听你说。',
    resume:'正在切换麦克风状态…',
    interrupted:'已停止旧回答，继续听你说。'
  }[phase] || ''
}

const phaseLabels = {
  idle:'安静待机',
  loading:'正在唤醒',
  listening:'正在听',
  thinking:'正在思考',
  writing:'正在组织回答',
  speaking:'正在说话',
  resume:'正在切换',
  interrupted:'已被打断'
}

function applyPhase(phase, hint = '') {
  latestPhase = phase
  latestHint = hint
  stageElement.dataset.phase = phase
  stageRenderer.setPhase(phase)
  byId('phaseLabel').textContent = phaseLabels[phase] || '安静待机'
  if (hint) setSubtitle(hint)
  else if (!['writing','speaking'].includes(phase) || !latestAssistantText) setSubtitle(defaultSubtitle(phase))
  paintButtons()
}

function showPhase(phase, hint = '') {
  clearTimeout(flashTimer)
  const interrupted = phase === 'listening' && /打断/.test(hint || '')
  applyPhase(interrupted ? 'interrupted' : phase, hint)
  if (interrupted) {
    flashTimer = setTimeout(() => {
      if (latestPhase === 'listening') applyPhase('listening', latestHint || defaultSubtitle('listening'))
    }, 620)
  }
}

function paintButtons() {
  const stop = Boolean(session?.session || session?.current || session?.replaying)
  stageElement.dataset.session = String(Boolean(session?.session))
  stageElement.dataset.waiting = String(Boolean(session?.waiting))
  stageElement.dataset.current = String(Boolean(session?.current))
  stageElement.dataset.replaying = String(Boolean(session?.replaying))
  startButton.classList.toggle('active',stop)
  startButton.innerHTML = icon(stop ? 'stop' : 'mic') + `<span>${session?.session ? '结束连续对话' : session?.current ? '停止回答' : session?.replaying ? '停止重听' : '开始连续对话'}</span>`
  startButton.disabled = false
  const sendDisabled = session.waiting || !prompt.value.trim()
  byId('send').disabled = sendDisabled
  const visible = Boolean(session?.session || session?.current || session?.replaying)
  interruptButton.hidden = !visible
  if (!visible) return
  if (session.waiting) {
    interruptButton.innerHTML = icon('pause') + '<span>正在整理</span>'
    interruptButton.disabled = true
  } else if (session.replaying && !session.current) {
    interruptButton.innerHTML = icon('pause') + '<span>停止重听</span>'
    interruptButton.disabled = false
  } else if (session.current) {
    interruptButton.innerHTML = icon('pause') + '<span>停止并打断</span>'
    interruptButton.disabled = false
  } else {
    interruptButton.innerHTML = icon('up') + '<span>完成这句话</span>'
    interruptButton.disabled = false
  }
}

function updateSend() {
  prompt.style.height = 'auto'
  prompt.style.height = Math.min(104,prompt.scrollHeight) + 'px'
  paintButtons()
}

function refreshEmpty() {
  const has = messages.childElementCount > 0
  emptyState.hidden = has
  log.scrollTop = log.scrollHeight
}

function labelFor(role, backend, extra = '') {
  if (role === 'user') return `<small>我${extra}</small>`
  return `<small>外教 · <b>${backendName(backend)}</b>${extra}</small>`
}

function appendBubble(role, text, backend = session?.backend || 'ollama', extra = '') {
  const article = document.createElement('article')
  article.className = role
  article.innerHTML = labelFor(role,backend,extra) + '<p></p>'
  article.querySelector('p').textContent = text
  messages.append(article)
  refreshEmpty()
  return article
}

function scrollIfNear() {
  const bottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 90
  if (bottom) log.scrollTop = log.scrollHeight
}

function discardDraft() {
  draftBlock?.remove()
  draftBlock = null
  refreshEmpty()
}

function rebuildConversation(conversation) {
  messages.replaceChildren()
  currentAssistant = null
  completedAssistant = null
  draftBlock = null
  latestAssistantText = ''
  if (!conversation) return refreshEmpty()
  for (let index = 0; index < conversation.messages.length; index += 2) {
    const user = conversation.messages[index]
    const assistant = conversation.messages[index+1]
    if (user?.role === 'user') appendBubble('user',user.content,conversation.backend)
    if (assistant?.role === 'assistant') {
      const extra = messageKindLabel(assistant.kind)
      const article = appendBubble('assistant',assistant.content,conversation.backend,extra ? ' · ' + extra : '')
      if (assistant.kind !== 'silent') replayBar(article,assistant.content)
    }
  }
  refreshEmpty()
}

function replayBar(article,text) {
  article.querySelector('.replay-box')?.remove()
  const sentences = splitSentences(text)
  if (!sentences.length) return
  const box = document.createElement('div')
  box.className = 'replay-box'
  const hint = document.createElement('small')
  hint.className = 'replay-hint'
  hint.textContent = '点句重听或跟读 · 0.8× 为实验性变速（真实改变播放速率，非引擎原生慢速）'
  const list = document.createElement('div')
  list.className = 'replay-list'
  for (const sentence of sentences) {
    const item = document.createElement('div')
    item.className = 'replay-item'
    const normal = document.createElement('button')
    normal.type = 'button'
    normal.className = 'replay-sentence'
    normal.textContent = sentence
    normal.title = '点句重听并跟读'
    normal.onclick = () => { session.replaySentence(sentence,{rate:1}) }
    const slow = document.createElement('button')
    slow.type = 'button'
    slow.className = 'replay-rate'
    slow.textContent = '0.8×'
    slow.title = '慢速重听：Web Audio 0.8× 变速，实验性，音高会随速度略降'
    slow.setAttribute('aria-label','慢速 0.8 倍重听：' + sentence)
    slow.onclick = () => { session.replaySentence(sentence,{rate:0.8}) }
    item.append(normal,slow)
    list.append(item)
  }
  box.append(hint,list)
  article.append(box)
}

const callbacks = {
  voice:()=>selectedVoice,
  voices:()=>({
    zh:selectedVoice,
    en:selectedEnVoice || selectedVoice,
    ttsBackend:ttsBackend.value === 'breeze' ? 'breeze' : 'neu',
    breeze:{en:breezeEnVoice.value,zh:breezeZhVoice.value}
  }),
  tutor:()=>({
    coach:true,
    scene:coachScene.value,
    level:coachLevel.value,
    replyMode:replyMode.value,
    goal:coachGoal.value.trim()
  }),
  temperature:()=>preferences.temperature,
  onPhase:showPhase,
  onSpeech:paintSpeech,
  onUser(text) {
    lastQuestion = text
    discardDraft()
    appendBubble('user',text,session.backend)
    setSubtitle(text)
  },
  onUserDraft(text,{discard}={}) {
    if (discard) {
      discardDraft()
      return
    }
    if (!draftBlock) draftBlock = appendBubble('user',text,session.backend,' · 识别中')
    draftBlock.className = 'user live'
    draftBlock.querySelector('p').textContent = text
    setSubtitle(text)
    scrollIfNear()
  },
  onAssistantStart() {
    latestAssistantText = ''
    currentAssistant = appendBubble('assistant','',session.backend)
    completedAssistant = null
    currentAssistant.className = 'assistant live'
    currentAssistant.id = `reply-${session.current?.id || Date.now()}`
    setSubtitle('正在思考…')
  },
  onAssistantText(id,text) {
    latestAssistantText = text
    if (!currentAssistant) currentAssistant = appendBubble('assistant',text,session.backend)
    currentAssistant.querySelector('p').textContent = text
    currentAssistant.classList.remove('live')
    setSubtitle(text)
    scrollIfNear()
  },
  onAssistantDone(id,text,{saved,kind}) {
    if (!currentAssistant) currentAssistant = appendBubble('assistant',text,session.backend)
    currentAssistant.querySelector('p').textContent = text
    currentAssistant.classList.remove('live')
    const kindLabel = messageKindLabel(kind)
    if (kind) {
      if (kindLabel) currentAssistant.querySelector('small').insertAdjacentHTML('beforeend',` <em class="status-tag">${kindLabel}</em>`)
      currentAssistant.dataset.kind = kind
    }
    if (saved) currentAssistant.querySelector('small').insertAdjacentHTML('beforeend',' <em class="status-tag">已存文字</em>')
    if (kind !== 'silent') replayBar(currentAssistant,text)
    latestAssistantText = text
    completedAssistant = currentAssistant
    currentAssistant = null
    setSubtitle(text)
    scrollIfNear()
  },
  onAssistantStopped(id,text,complete) {
    const target = currentAssistant || completedAssistant
    currentAssistant = null
    completedAssistant = null
    if (target) {
      if (text) {
        target.querySelector('p').textContent = text
        target.classList.remove('live')
        const label = target.querySelector('small')
        if (!/朗读已打断|已打断/.test(label.textContent)) {
          label.insertAdjacentHTML('beforeend',` <em class="status-tag">${complete ? '朗读已打断' : '已打断'}</em>`)
        }
        if (complete && target.dataset.kind !== 'silent') replayBar(target,text)
      } else if (!complete) target.remove()
    }
    refreshEmpty()
    setSubtitle(complete ? '朗读已打断，继续听你说。' : '回答已打断，继续听你说。')
  },
  onAssistantFailed(id,text,message) {
    if (currentAssistant) {
      if (text) {
        currentAssistant.querySelector('p').textContent = text
        currentAssistant.classList.remove('live')
        currentAssistant.querySelector('small').insertAdjacentHTML('beforeend',' <em class="status-tag">未完成</em>')
      } else currentAssistant.remove()
      currentAssistant = null
    }
    refreshEmpty()
    setSubtitle(message)
  },
  onNotice(message) {
    notice.hidden = false
    notice.querySelector('span').textContent = message
    byId('retryButton').hidden = !lastQuestion
    byId('ttsFallback').hidden = !(ttsBackend.value === 'breeze' && /Breeze|朗读/.test(message))
  },
  onHistory(view) {
    historyView = view
    historyToggle.checked = view.enabled
    byId('historyCount').textContent = String(view.records.length)
    renderHistory(view)
  },
  onModels(names,model) {
    lastModels = names
    if (session?.backend !== 'ollama') return
    modelSelect.disabled = false
    modelSelect.replaceChildren(...(names.length ? names.map(name=>new Option(name,name)) : [new Option('无可用模型','')]))
    if (model && names.includes(model)) modelSelect.value = model
    paintButtons()
  },
  onBackendChange(backend) {
    backendSelect.value = backend
    if (byId('dshModeLabel')) byId('dshModeLabel').hidden = backend !== 'dsh'
    if (byId('dshMode')) byId('dshMode').value = session?.dshMode || 'fast'
    if (backend === 'dsh') {
      modelSelect.replaceChildren(new Option('gemma4:e4b-mlx · DSH 专用','gemma4:e4b-mlx'))
      modelSelect.disabled = true
    } else if (backend === 'openai') {
      modelSelect.disabled = true
    } else {
      modelSelect.disabled = false
      modelSelect.replaceChildren(...(lastModels.length ? lastModels.map(name=>new Option(name,name)) : [new Option('正在连接…','')]))
    }
    byId('backendChip').classList.toggle('dsh',backend === 'dsh')
    openaiUi?.show(backend === 'openai')
  },
  onBackendState(state) {
    const chip = byId('backendChip')
    chip.classList.remove('offline','dsh')
    if (state.status === 'online') {
      chip.querySelector('span').textContent = state.backend === 'dsh'
        ? `本机 DSH · ${session?.dshMode === 'thinking' ? '思考' : '快速'} · ${state.version}`
        : state.backend === 'openai' ? `OpenAI 兼容 · ${state.model || ''}` : `本机 Ollama · ${state.model || ''}`
      if (state.backend === 'dsh') chip.classList.add('dsh')
    } else if (state.status === 'offline') {
      chip.classList.add('offline')
      chip.querySelector('span').textContent = state.backend === 'dsh' ? '本机 DSH 不可用' : state.backend === 'openai' ? 'OpenAI 兼容待配置' : 'Ollama 连接失败'
    } else {
      chip.querySelector('span').textContent = state.backend === 'dsh' ? '检查本机 DSH…' : state.backend === 'openai' ? '检查 OpenAI 配置…' : '正在连接 Ollama…'
    }
  },
  onConversationLoaded(conversation) {
    rebuildConversation(conversation)
    lastQuestion = ''
    notice.hidden = true
    setSubtitle(defaultSubtitle(session?.session ? latestPhase : 'idle'))
    renderHistory(historyView)
    paintButtons()
  },
  onMic(state) {
    const node = byId('micState')
    let name = 'off', label = '麦克风未开启'
    if (state.active && state.listening) {name = 'listening';label = '麦克风监听中'}
    else if (state.active && state.bargeArmed) {
      name = 'armed'
      label = state.stage === 'confirming' ? '持续监听 · 正在复核词句' : '持续监听 · 开口可打断'
    }
    else if (state.active) {name = 'on';label = '麦克风已开启'}
    node.dataset.state = name
    node.lastChild.textContent = label
    byId('duplexNote').textContent = session?.duplex
      ? `${state.sensitivity === 'stable' ? '更稳' : state.sensitivity === 'sensitive' ? '更灵敏' : '均衡'} · ${state.confirm ? '词句复核' : '连续起音'} · 等待/生成/播放均可打断`
      : '开口打断已关闭；播放时请使用手动打断按钮'
    byId('duplexToggle').setAttribute('aria-pressed',String(Boolean(session?.duplex)))
  }
}

function formatTime(value) {
  if (!value) return ''
  try {
    return new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value))
  } catch {return ''}
}

async function confirmAction(title, detail) {
  byId('confirmTitle').textContent = title
  byId('confirmText').textContent = detail
  confirmDialog.returnValue = 'no'
  return new Promise(resolve => {
    confirmDialog.onclose = () => resolve(confirmDialog.returnValue === 'yes')
    confirmDialog.showModal()
  })
}

function renderHistory(view) {
  if (!view) return
  const list = byId('historyList'), preview = byId('historyPreview')
  byId('historyHelp').textContent = view.enabled
    ? '历史已开启：只在本浏览器保存完整问答终稿与时间、后端等必要元数据，不保存音频、思考或工具记录。关闭后已有记录会保留。'
    : `历史当前关闭：已有 ${view.records.length} 段记录会继续保留，不会被写入或自动删除。重新开启后可管理它们。`
  byId('clearHistory').disabled = !view.enabled || !view.records.length
  list.replaceChildren()
  if (!view.records.length) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = '还没有保存的文字对话'
    list.append(empty)
    preview.innerHTML = '<p class="muted">开启历史并完成一轮问答后，可在这里回看与继续。</p>'
    previewId = null
    return
  }
  if (!view.records.some(item=>item.id === previewId)) previewId = view.records[0].id
  for (const item of view.records) {
    const row = document.createElement('div')
    row.className = 'history-item'
    row.dataset.id = item.id
    row.setAttribute('aria-current',String(item.id === previewId))
    const open = document.createElement('button')
    open.className = 'history-open'
    open.setAttribute('aria-current',String(item.id === previewId))
    const title = document.createElement('strong')
    title.textContent = item.title
    const meta = document.createElement('small')
    meta.innerHTML = `<em>${backendName(item.backend)}</em> · ${item.messages.length / 2} 轮 · ${formatTime(item.updatedAt)}`
    open.append(title,meta)
    open.onclick = () => {
      previewId = item.id
      renderHistory(view)
    }
    const remove = document.createElement('button')
    remove.className = 'history-delete'
    remove.title = view.enabled ? '删除这段会话' : '开启历史后可删除'
    remove.setAttribute('aria-label',remove.title)
    remove.disabled = !view.enabled
    remove.innerHTML = icon('trash')
    remove.onclick = async event => {
      event.stopPropagation()
      if (!view.enabled) return
      if (!await confirmAction('删除这段会话？','该会话的终稿文字会被永久移除，音频和推理从未保存。')) return
      session.deleteConversation(item.id)
      previewId = null
    }
    row.append(open,remove)
    list.append(row)
  }
  const chosen = view.records.find(item=>item.id === previewId)
  preview.replaceChildren()
  if (!chosen) return
  const head = document.createElement('div')
  head.className = 'preview-head'
  const title = document.createElement('h3')
  title.textContent = chosen.title
  const resume = document.createElement('button')
  resume.textContent = '继续这段对话'
  resume.onclick = () => {
    session.loadConversation(chosen.id)
    historyDialog.close()
  }
  head.append(title,resume)
  const conversation = document.createElement('div')
  conversation.className = 'preview-messages'
  for (const message of chosen.messages) {
    const block = document.createElement('div')
    block.className = `msg ${message.role}`
    const label = document.createElement('small')
    const kindLabel = messageKindLabel(message.kind)
    label.textContent = message.role === 'user' ? '我' : `外教 · ${backendName(chosen.backend)}${kindLabel ? ' · ' + kindLabel : ''}`
    const text = document.createElement('p')
    text.textContent = message.content
    block.append(label,text)
    conversation.append(block)
  }
  preview.append(head,conversation)
}

async function initialiseVoices() {
  const loaded = await loadVoices()
  voices = loaded.list
  const zhVoices = voices.filter(voice=>voice.language !== 'en')
  const enVoices = voices.filter(voice=>voice.language === 'en')
  if (!zhVoices.length) zhVoices.push(voices[0])
  let zhId = loaded.selectedId
  if (!zhVoices.some(voice=>voice.id === zhId)) zhId = 'mei'
  selectedVoice = zhVoices.find(voice=>voice.id === zhId) || zhVoices[0]
  const savedEn = (()=>{try {return localStorage.getItem('shengjian-en-voice') || ''} catch {return ''}})()
  selectedEnVoice = enVoices.find(voice=>voice.id === savedEn) || enVoices.find(voice=>voice.id === 'amelia') || enVoices[0] || selectedVoice
  voiceSelect.replaceChildren(...zhVoices.map(voice=>new Option(voice.name,voice.id)))
  voiceSelect.value = selectedVoice.id
  enVoiceSelect.replaceChildren(...(enVoices.length ? enVoices : [selectedVoice]).map(voice=>new Option(voice.name,voice.id)))
  enVoiceSelect.value = selectedEnVoice.id
  enVoiceSelect.disabled = !enVoices.length
  temperature.value = String(preferences.temperature)
  byId('temperatureValue').value = preferences.temperature.toFixed(2)
}

function restorePreference(select,key,fallback) {
  let value = fallback
  try {value = localStorage.getItem(key) || fallback} catch {}
  if ([...select.options].some(option=>option.value === value)) select.value = value
  else select.value = fallback
}
restorePreference(coachScene,'shengjian-coach-scene','daily')
restorePreference(coachLevel,'shengjian-coach-level','A2')
restorePreference(replyMode,'shengjian-reply-lang','auto')
restorePreference(asrModelSelect,'shengjian-asr-model',STATIC ? 'small' : 'large')
restorePreference(ttsBackend,'shengjian-tts-backend','neu')
restorePreference(breezeEnVoice,'shengjian-breeze-en-voice','en-female')
restorePreference(breezeZhVoice,'shengjian-breeze-zh-voice','zh-female')
restorePreference(bargeSensitivity,'shengjian-barge-sensitivity','stable')
try {bargeConfirm.checked = localStorage.getItem('shengjian-barge-confirm') !== 'false'} catch {bargeConfirm.checked = true}
try {coachGoal.value = localStorage.getItem('shengjian-coach-goal') || ''} catch {}
const savedAvatarModel = (()=>{try {return localStorage.getItem('shengjian-avatar-model') || 'hiyori'} catch {return 'hiyori'}})()
if (savedAvatarModel !== 'hiyori' && [...modelPick.options].some(option=>option.value === savedAvatarModel && !option.disabled)) {
  stageRenderer.setModel(savedAvatarModel)
}

await initialiseVoices()
session = createSession(callbacks)
session.init()
openaiUi = setupOpenAIUi(session,{notice:callbacks.onNotice})
openaiUi?.show(session.backend === 'openai')
{
  const button = byId('muteButton')
  button.setAttribute('aria-pressed',String(session.muted))
  button.querySelector('span').innerHTML = icon(session.muted ? 'muted' : 'sound')
  button.title = session.muted ? '开启朗读' : '静音朗读'
  button.setAttribute('aria-label',button.title)
}

startButton.onclick = () => {
  if (session.session || session.current) session.end()
  else session.begin()
}
interruptButton.onclick = () => {
  session.manualAction()
  paintButtons()
}
byId('muteButton').onclick = () => {
  const muted = session.setMuted(!session.muted)
  const button = byId('muteButton')
  button.setAttribute('aria-pressed',String(muted))
  button.querySelector('span').innerHTML = icon(muted ? 'muted' : 'sound')
  button.title = muted ? '开启朗读' : '静音朗读'
  button.setAttribute('aria-label',button.title)
}
byId('duplexToggle').onclick = () => {
  const on = session.setDuplex(!session.duplex)
  byId('duplexToggle').setAttribute('aria-pressed',String(on))
  callbacks.onMic(session.state().mic)
}
backendSelect.onchange = () => session.setBackend(backendSelect.value)
if (byId('dshMode')) byId('dshMode').onchange = () => session.setDshMode(byId('dshMode').value)
byId('speechRestore').onclick = () => session.restoreSpeech()
modelSelect.onchange = () => session.setModel(modelSelect.value)
voiceSelect.onchange = () => {
  selectedVoice = voices.find(voice=>voice.id === voiceSelect.value) || voices[0]
  saveVoice(selectedVoice.id)
}
enVoiceSelect.onchange = () => {
  selectedEnVoice = voices.find(voice=>voice.id === enVoiceSelect.value) || selectedEnVoice
  try {localStorage.setItem('shengjian-en-voice',selectedEnVoice.id)} catch {}
}
modelPick.onchange = async () => {
  if (usingFallback) {
    modelPick.value = 'hiyori'
    return
  }
  const id = modelPick.value
  if (id === 'nova') {
    modelPick.value = stageRenderer.modelId
    return
  }
  const ok = await stageRenderer.setModel(id)
  if (!ok && !usingFallback) {
    modelPick.value = stageRenderer.modelId
    setSubtitle('这个角色暂时无法加载，请换一个本地 Live2D 角色。')
  }
}
scenePick.onchange = () => {
  const key = scenePick.value
  stageRenderer.setScene(key)
  try {localStorage.setItem('shengjian-avatar-scene',key)} catch {}
}
function persistPractice() {
  try {
    localStorage.setItem('shengjian-coach-scene',coachScene.value)
    localStorage.setItem('shengjian-coach-level',coachLevel.value)
    localStorage.setItem('shengjian-reply-lang',replyMode.value)
    localStorage.setItem('shengjian-coach-goal',coachGoal.value.trim())
  } catch {}
}
for (const field of [coachScene,coachLevel,replyMode]) field.onchange = persistPractice
coachGoal.onchange = persistPractice
coachGoal.onblur = persistPractice
asrModelSelect.onchange = () => {
  const allowed = STATIC ? ['small'] : ['small','large','strong']
  const value = allowed.includes(asrModelSelect.value) ? asrModelSelect.value : (STATIC ? 'small' : 'large')
  try {localStorage.setItem('shengjian-asr-model',value)} catch {}
  setSubtitle({
    small:'已选择快速双语轻量模型：下次开始连续对话时生效。',
    large:'已选择双语大模型：下次开始连续对话时生效。',
    strong:'已选择更准确模式：流式初稿实时监听，定稿整句交本机 Whisper large-v3-turbo 终审并设英文词保留门槛；实时打断仍走轻量流式路径，下次开始连续对话生效。'
  }[value])
}
const saveTtsSettings = () => {
  try {
    localStorage.setItem('shengjian-tts-backend',ttsBackend.value)
    localStorage.setItem('shengjian-breeze-en-voice',breezeEnVoice.value)
    localStorage.setItem('shengjian-breeze-zh-voice',breezeZhVoice.value)
  } catch {}
}
async function announceTtsBackend() {
  if (STATIC) {
    ttsBackend.value = 'neu'
    byId('ttsFallback').hidden = true
    setSubtitle('朗读引擎：浏览器内 NeuTTS Mini 1（WASM）。下一轮回复生效。')
    return
  }
  saveTtsSettings()
  if (ttsBackend.value !== 'breeze') {
    byId('ttsFallback').hidden = true
    setSubtitle('朗读引擎：浏览器内 NeuTTS Mini 1。下一轮回复生效。')
    return
  }
  setSubtitle('正在检查本机 Breeze TTS 2 离线权重与固定进程…')
  try {
    const response = await fetch('/api/breeze/info',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    const info = await response.json()
    if (!info.available) throw Error('Breeze 权重或本机脚本不可用')
    setSubtitle('朗读引擎：本机 Breeze TTS2（固定并发 1，不访问云端）。下一轮回复生效；若失败会明示并可一键切回。')
  } catch (error) {
    notice.hidden = false
    notice.querySelector('span').textContent = `Breeze 本机服务不可用：${error.message}。没有自动冒充或降级。`
    byId('retryButton').hidden = true
    byId('ttsFallback').hidden = false
  }
}
ttsBackend.onchange = announceTtsBackend
breezeEnVoice.onchange = saveTtsSettings
breezeZhVoice.onchange = saveTtsSettings
bargeSensitivity.onchange = () => {
  session.setBargeSensitivity(bargeSensitivity.value)
  setSubtitle(`打断判定：${bargeSensitivity.selectedOptions[0]?.textContent || bargeSensitivity.value}。不要求重复或喊叫，仍可随时手动打断。`)
}
bargeConfirm.onchange = () => {
  session.setBargeConfirm(bargeConfirm.checked)
  setSubtitle(bargeConfirm.checked ? '已开启本机词句复核：持续人声先确认出现词句再停音。' : '已关闭词句复核：使用连续起音与稳定能量确认，误触风险可能上升。')
}
byId('ttsFallback').onclick = () => {
  ttsBackend.value = 'neu'
  announceTtsBackend()
  notice.hidden = true
  if (session.current) setSubtitle('已切换为浏览器 NeuTTS；当前回复不重读也不缺句，下一轮回复使用新引擎。')
}
temperature.oninput = () => {
  byId('temperatureValue').value = Number(temperature.value).toFixed(2)
  try {localStorage.setItem('shengjian-temperature',temperature.value)} catch {}
}
byId('resetPosition').onclick = () => stageRenderer.reset()

prompt.oninput = updateSend
prompt.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    if (!byId('send').disabled) byId('composer').requestSubmit()
  }
}
byId('composer').onsubmit = event => {
  event.preventDefault()
  const text = prompt.value.trim()
  if (!text || session.waiting) return
  session.ask(text)
  prompt.value = ''
  updateSend()
}
for (const button of document.querySelectorAll('[data-ask]')) {
  button.onclick = () => {
    if (session.waiting) return
    session.ask(button.textContent)
  }
}
byId('dismissNotice').onclick = () => {notice.hidden = true}
byId('retryButton').onclick = () => {
  notice.hidden = true
  if (lastQuestion && !session.waiting) session.ask(lastQuestion,{reuse:true})
}

byId('historyOpen').onclick = () => {
  renderHistory(historyView)
  historyDialog.showModal()
}
byId('historyClose').onclick = () => historyDialog.close()
historyDialog.addEventListener('click',event => {
  if (event.target === historyDialog) historyDialog.close()
})
historyToggle.onchange = () => {
  session.toggleHistory(historyToggle.checked)
  if (historyToggle.checked && !session.store.storageOk) {
    callbacks.onNotice('浏览器拒绝写入本地存储，历史无法保存；本次仅保留在页面内存中')
  }
  renderHistory(historyView)
}
byId('newConversation').onclick = async () => {
  const current = historyView?.current
  if (current?.messages?.length && !await confirmAction('开始新对话？','当前已保存的文字记录不会被删除，可以稍后在回看中重新打开。')) return
  session.newConversation()
  historyDialog.close()
}
byId('clearHistory').onclick = async () => {
  if (!historyView?.enabled) return
  if (!await confirmAction('清空全部文字历史？','所有后端的本机文字记录都会被永久移除。音频、模型文件和自定义音色不受影响。')) return
  session.clearConversations()
  previewId = null
}

document.addEventListener('visibilitychange',() => {
  if (document.hidden) session.end()
})
window.addEventListener('pagehide',() => {
  session.end()
})
window.shengjianAvatar = {
  session:()=>session.state(),
  stage:()=>stageRenderer.getState(),
  live2d:()=>stageRenderer.getState(),
  tutor:()=>callbacks.tutor(),
  fallback:()=>usingFallback
}
registerAppWorker()
