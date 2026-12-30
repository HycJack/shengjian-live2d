import {icon} from './visual.js'
import {studio,confirmAction} from './studio.js'
import {createSession} from './session.js'
import {backendName,messageKindLabel} from './history.js'
import {setupOpenAIUi} from './openai-ui.js'
import {registerAppWorker} from './sw-client.js'

const element = id => document.getElementById(id)
const stage = element('stage'), start = element('start'), action = element('action'), mute = element('mute')
const prompt = element('prompt'), log = element('log'), messages = element('messages'), notice = element('notice')
const models = element('models'), backendSelect = element('backend'), connection = element('connection')
const historyDialog = element('historyDialog')
const narrow = matchMedia('(max-width:820px)')

let session, openaiUi, draft = null, currentAssistant = null, completedAssistant = null, lastQuestion = ''
let historyView = null, previewId = null, latestPhase = 'idle', latestHint = ''

const voices = studio({onVoice:voice => element('voiceBadge').querySelector('span').textContent = voice.name})

function warn(message, callback) {
  notice.hidden = false
  notice.querySelector('span').textContent = message
  element('retry').hidden = !callback
  element('retry').onclick = () => {notice.hidden = true;callback?.()}
}
element('dismiss').onclick = () => {notice.hidden = true}
function sendState() {
  element('send').disabled = session?.waiting || !prompt.value.trim()
}
function paintSpeech(speech) {
  if (!speech) return
  const box = element('speechPolicy'), label = element('speechPolicyText'), restore = element('speechRestore')
  const parts = []
  if (speech.mode === 'quiet') parts.push('会话静音 · 等待你恢复')
  else if (speech.last.action === 'no_reply') parts.push(speech.last.source === 'model' ? '模型判断本轮不朗读' : '本轮不朗读')
  else if (speech.last.caption) parts.push(speech.last.caption)
  if (speech.language !== 'auto') parts.push(speech.language === 'en' ? '回复用 English' : '回复用中文')
  if (speech.rate !== 1) parts.push(`${speech.rate}× 语速`)
  box.hidden = !parts.length
  box.dataset.mode = speech.mode
  box.dataset.action = speech.last.action || 'none'
  label.textContent = parts.join(' · ')
  restore.hidden = speech.mode !== 'quiet'
}
function paint(phase, hint) {
  latestPhase = phase
  latestHint = hint || ''
  stage.dataset.phase = phase
  const listeningHint = phase === 'listening' && /打断/.test(hint || '') ? hint : ''
  const status = {
    idle:['想聊点什么？',narrow.matches?'开始语音对话，或在下方输入文字':'开始语音对话，或在右侧输入文字'],
    loading:['正在准备语音识别','正在加载本机中英混合模型…'],
    listening:['正在听',listeningHint || (hint || '请说话：中文、English 或句内夹杂都可以，停顿后自动发送')],
    thinking:['正在思考','等待本机模型回复。此时也可以直接开口打断'],
    writing:['正在回复',hint || '本机模型正在生成回答'],
    speaking:['正在朗读',hint || '播放中持续监听，开口即可打断'],
    resume:['准备继续听',hint || '正在切换麦克风状态'],
    interrupted:['已被打断','已停止旧回答，继续听你说']
  }[phase] || ['想聊点什么？','']
  element('headline').textContent = status[0]
  element('subtitle').textContent = status[1]
  const active = Boolean(session?.session || session?.current)
  start.innerHTML = icon(active ? 'stop' : 'mic') + `<span>${session?.waiting ? '取消' : session?.session ? '结束对话' : session?.current ? '停止回复' : '开始对话'}</span>`
  start.classList.toggle('active',active)
  const manualVisible = Boolean(session?.current || (session?.session && !session?.waiting))
  action.hidden = !manualVisible
  action.textContent = session?.current ? (session?.session ? '打断并继续听' : '停止回答') : '结束本轮发言'
  action.disabled = Boolean(session?.waiting)
  element('voiceBadge').hidden = active
  for (const id of ['settings','studio','connection']) element(id).disabled = active
  sendState()
}
narrow.onchange = () => paint(latestPhase,latestHint)

function refreshLog() {
  element('empty').hidden = Boolean(messages.childElementCount)
  log.scrollTop = log.scrollHeight
}
function bubble(role, text, live = false, backend = session?.backend || 'ollama', extra = '') {
  const block = document.createElement('article')
  block.className = role + (live ? ' live' : '')
  block.innerHTML = `<small>${role === 'user' ? live ? '我 · 识别中' : '我' : icon('waves') + `声间 · ${backendName(backend)}`}</small><p></p>`
  if (extra) {
    block.firstChild.append(' · ' + extra)
    if (role === 'assistant') block.dataset.kind = extra
  }
  messages.append(block)
  block.lastChild.textContent = text
  refreshLog()
  return block
}
function discardDraft() {
  draft?.remove()
  draft = null
  refreshLog()
}
function rebuild(conversation) {
  messages.replaceChildren()
  draft = null
  currentAssistant = null
  completedAssistant = null
  if (!conversation) return refreshLog()
  for (let index = 0; index < conversation.messages.length; index += 2) {
    const user = conversation.messages[index]
    const assistant = conversation.messages[index+1]
    if (user?.role === 'user') bubble('user',user.content,false,conversation.backend)
    if (assistant?.role === 'assistant') bubble('assistant',assistant.content,false,conversation.backend,messageKindLabel(assistant.kind))
  }
  refreshLog()
}
function scrollNear() {
  const bottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 80
  if (bottom) log.scrollTop = log.scrollHeight
}

const callbacks = {
  voice:()=>voices.selected,
  temperature:()=>voices.temperature,
  onPhase(phase,hint) {
    paint(phase,hint)
  },
  onSpeech:paintSpeech,
  onUser(text) {
    lastQuestion = text
    discardDraft()
    bubble('user',text)
    element('subtitle').textContent = text
  },
  onUserDraft(text,{discard}={}) {
    if (discard) return discardDraft()
    if (!draft) draft = bubble('user',text,true)
    draft.lastChild.textContent = text
    paint('listening',text)
    scrollNear()
  },
  onAssistantStart() {
    currentAssistant = bubble('assistant','',true)
    completedAssistant = null
    element('subtitle').textContent = '正在思考…'
  },
  onAssistantText(id,text) {
    if (!currentAssistant) currentAssistant = bubble('assistant',text,true)
    currentAssistant.classList.remove('live')
    currentAssistant.lastChild.textContent = text
    element('subtitle').textContent = text
    scrollNear()
  },
  onAssistantDone(id,text,{saved,kind}) {
    const kindLabel = messageKindLabel(kind)
    if (!currentAssistant) currentAssistant = bubble('assistant',text,false,session?.backend || 'ollama',kindLabel)
    currentAssistant.classList.remove('live')
    currentAssistant.lastChild.textContent = text
    if (kind && !currentAssistant.dataset.kind) {
      currentAssistant.dataset.kind = kind
      if (kindLabel) currentAssistant.firstChild.append(' · ' + kindLabel)
    }
    if (saved) currentAssistant.firstChild.append(' · 已存') 
    completedAssistant = currentAssistant
    currentAssistant = null
    element('subtitle').textContent = text
    scrollNear()
  },
  onAssistantStopped(id,text,complete) {
    const target = currentAssistant || completedAssistant
    currentAssistant = null
    completedAssistant = null
    if (target) {
      if (text) {
        target.classList.remove('live')
        target.lastChild.textContent = text
        if (!/朗读已打断|已打断/.test(target.firstChild.textContent)) {
          target.firstChild.append(complete ? ' · 朗读已打断' : ' · 已打断')
        }
      } else if (!complete) target.remove()
    }
    refreshLog()
    element('subtitle').textContent = complete ? '朗读已打断，继续听你说' : '回答已打断，继续听你说'
  },
  onAssistantFailed(id,text,message) {
    if (currentAssistant) {
      if (text) {
        currentAssistant.classList.remove('live')
        currentAssistant.lastChild.textContent = text
        currentAssistant.firstChild.append(' · 未完成')
      } else currentAssistant.remove()
      currentAssistant = null
    }
    refreshLog()
    element('subtitle').textContent = message
  },
  onNotice(message) {
    warn(message,lastQuestion || session?.backend === 'ollama'
      ? () => lastQuestion ? session.ask(lastQuestion,{reuse:true}) : session.connect()
      : null)
  },
  onHistory(view) {
    historyView = view
    element('historyCount').textContent = String(view.records.length)
    element('historyMode').textContent = view.enabled ? '本机历史' : '仅本页'
    element('historyToggle').checked = view.enabled
    renderHistory(view)
  },
  onModels(names,model) {
    if (session?.backend !== 'ollama') return
    models.disabled = false
    models.replaceChildren(...(names.length ? names.map(name=>new Option(name,name)) : [new Option('无可用模型','')]))
    if (model && names.includes(model)) models.value = model
  },
  onBackendChange(backend) {
    backendSelect.value = backend
    if (element('dshNote')) element('dshNote').hidden = backend !== 'dsh'
    if (element('dshModeLabel')) element('dshModeLabel').hidden = backend !== 'dsh'
    if (element('dshMode')) element('dshMode').value = session?.dshMode || 'fast'
    models.disabled = backend !== 'ollama'
    if (backend === 'dsh') models.replaceChildren(new Option('gemma4:e4b-mlx · DSH 专用','gemma4:e4b-mlx'))
    openaiUi?.show(backend === 'openai')
  },
  onBackendState(state) {
    connection.classList.remove('online','offline','dsh')
    if (state.status === 'online') {
      connection.classList.add('online')
      if (state.backend === 'dsh') {
        connection.classList.add('dsh')
        element('modelLabel').textContent = `本机 DSH · ${state.version}`
        element('linkState').textContent = `DSH 隔离模式 · ${session?.dshMode === 'thinking' ? '思考 high' : '快速 none'} · 仅连接本机 Ollama · ${state.model}`
        connection.title = '本机 DSH 隔离模式已就绪 · 切换后端'
      } else if (state.backend === 'openai') {
        element('modelLabel').textContent = `OpenAI · ${state.model || ''}`
        element('linkState').textContent = `OpenAI 兼容接口已就绪 · ${state.baseUrl}`
        connection.title = 'OpenAI 兼容接口已配置 · 切换后端'
      } else {
        element('modelLabel').textContent = state.model || 'Ollama 已连接'
        element('linkState').textContent = '本机 Ollama 直连已连接'
        connection.title = '本机 Ollama 已连接 · 切换模型'
      }
      notice.hidden = true
    } else if (state.status === 'offline') {
      connection.classList.add('offline')
      element('modelLabel').textContent = state.backend === 'dsh' ? 'DSH 不可用' : state.backend === 'openai' ? 'OpenAI 未配置' : '连接失败'
      element('linkState').textContent = state.message || '连接失败'
    } else {
      element('modelLabel').textContent = state.backend === 'dsh' ? '检查 DSH…' : state.backend === 'openai' ? '检查 OpenAI 配置…' : '正在连接'
      element('linkState').textContent = state.backend === 'dsh' ? '正在检查本机 DSH…' : state.backend === 'openai' ? '正在检查 Base URL 与模型名…' : '正在连接本机 Ollama…'
    }
  },
  onConversationLoaded(conversation) {
    rebuild(conversation)
    lastQuestion = ''
    notice.hidden = true
    renderHistory(historyView)
  },
  onMic(state) {
    const badge = element('micBadge')
    let name = 'off', text = '麦克风未开启'
    if (state.active && state.listening) {name = 'listening';text = '麦克风监听中'}
    else if (state.active && state.bargeArmed) {name = 'armed';text = '持续监听 · 开口可打断'}
    else if (state.active) {name = 'on';text = '麦克风已开启'}
    badge.dataset.state = name
    badge.lastChild.textContent = text
    const toggle = element('duplexButton')
    toggle.setAttribute('aria-pressed',String(Boolean(session?.duplex)))
    toggle.querySelector('span').textContent = `开口打断：${session?.duplex ? '开' : '关'}`
  }
}

function formatTime(value) {
  try {return new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value))}
  catch {return ''}
}

function renderHistory(view) {
  if (!view) return
  const list = element('historyList'), preview = element('historyPreview')
  element('historyHelp').textContent = view.enabled
    ? '历史已开启：仅在浏览器中保存完整问答终稿、时间和后端等必要元数据。关闭后已有记录保留且不再写入。'
    : `历史当前关闭：已有 ${view.records.length} 段记录继续保留，不会被写入或自动删除。重新开启后可管理它们。`
  element('historyClear').disabled = !view.enabled || !view.records.length
  list.replaceChildren()
  if (!view.records.length) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = '还没有保存的文字对话'
    list.append(empty)
    preview.innerHTML = '<p class="muted">开启历史并完成一轮问答后，可在这里回看。</p>'
    previewId = null
    return
  }
  if (!view.records.some(item=>item.id === previewId)) previewId = view.records[0].id
  for (const item of view.records) {
    const row = document.createElement('div')
    row.className = 'history-row'
    row.setAttribute('aria-current',String(item.id === previewId))
    const open = document.createElement('button')
    open.className = 'history-open'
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
    remove.disabled = !view.enabled
    remove.title = view.enabled ? '删除会话' : '开启历史后可删除'
    remove.setAttribute('aria-label',remove.title)
    remove.innerHTML = icon('trash')
    remove.onclick = async () => {
      if (!view.enabled) return
      if (!await confirmAction('删除这段会话？','该会话的终稿文字会永久移除，音频和推理从未保存。')) return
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
    label.textContent = message.role === 'user' ? '我' : `声间 · ${backendName(chosen.backend)}${kindLabel ? ' · ' + kindLabel : ''}`
    const text = document.createElement('p')
    text.textContent = message.content
    block.append(label,text)
    conversation.append(block)
  }
  preview.append(head,conversation)
}

session = createSession(callbacks)
session.init()
openaiUi = setupOpenAIUi(session,{notice:warn})
openaiUi?.show(session.backend === 'openai')

start.onclick = () => {
  if (session.session || session.current) session.end()
  else session.begin()
}
action.onclick = () => {
  session.manualAction()
  paint(session.waiting ? 'resume' : 'listening')
}
mute.onclick = () => {
  const muted = session.setMuted(!session.muted)
  mute.title = muted ? '开启朗读' : '静音朗读'
  mute.setAttribute('aria-label',mute.title)
  mute.setAttribute('aria-pressed',String(muted))
  mute.innerHTML = icon(muted ? 'muted' : 'sound')
}
element('duplexButton').onclick = () => {
  session.setDuplex(!session.duplex)
  callbacks.onMic(session.state().mic)
}
element('speechRestore').onclick = () => session.restoreSpeech()
element('backend').onchange = () => session.setBackend(element('backend').value)
if (element('dshMode')) element('dshMode').onchange = () => session.setDshMode(element('dshMode').value)
models.onchange = () => session.setModel(models.value)
element('reconnect').onclick = () => {
  element('reconnect').disabled = true
  const task = session.backend === 'dsh' ? session.inspectDsh() : session.connect()
  task.finally(()=>{element('reconnect').disabled=false})
}
prompt.oninput = () => {
  prompt.style.height = 'auto'
  prompt.style.height = prompt.scrollHeight + 'px'
  sendState()
}
prompt.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    if (!element('send').disabled) element('composer').requestSubmit()
  }
}
element('composer').onsubmit = event => {
  event.preventDefault()
  const text = prompt.value.trim()
  if (session.waiting || !text) return
  session.ask(text)
  prompt.value = ''
  prompt.oninput()
}
document.querySelectorAll('[data-ask]').forEach(button => button.onclick = () => {
  if (!session.waiting) session.ask(button.textContent)
})
element('clear').onclick = async () => {
  if (session.session || session.current) session.end()
  if (messages.childElementCount && !await confirmAction('开始新对话？','已保存到本机的历史不会删除，可以稍后在「回看」中重新打开；当前未保存内容和模型上下文会清空。')) return
  session.newConversation()
  prompt.value = ''
  prompt.oninput()
  notice.hidden = true
}
element('historyBtn').onclick = () => {
  renderHistory(historyView)
  historyDialog.showModal()
}
element('historyClose').onclick = () => historyDialog.close()
historyDialog.addEventListener('click', event => {
  if (event.target === historyDialog) historyDialog.close()
})
element('historyToggle').onchange = () => {
  session.toggleHistory(element('historyToggle').checked)
  if (element('historyToggle').checked && !session.store.storageOk) warn('浏览器拒绝写入本地存储，历史无法保存',null)
  renderHistory(historyView)
}
element('historyNew').onclick = async () => {
  const current = historyView?.current
  if (current?.messages?.length && !await confirmAction('开始新对话？','已有历史记录会保留。')) return
  session.newConversation()
  historyDialog.close()
}
element('historyClear').onclick = async () => {
  if (!historyView?.enabled) return
  if (!await confirmAction('清空全部文字历史？','所有本机的文字会话都会永久移除；音频、模型文件和自定义音色不受影响。')) return
  session.clearConversations()
  previewId = null
}
element('studio').onclick = element('voiceBadge').onclick = () => voices.open('voice')
element('settings').onclick = connection.onclick = () => voices.open('local')
function background() {
  if (element('panel').open) element('panel').close()
  if (element('confirm').open) element('confirm').close('no')
  if (historyDialog.open) historyDialog.close()
  if (session.session || session.current) {
    session.end()
    warn('已切换到后台，对话已停止，麦克风已释放',null)
  }
}
document.addEventListener('visibilitychange',()=>{if (document.hidden) background()})
window.addEventListener('pagehide',background)
registerAppWorker()
