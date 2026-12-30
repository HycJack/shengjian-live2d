const RECORDS_KEY = 'shengjian-conversations-v1'
const ENABLED_KEY = 'shengjian-history-enabled'
const ACTIVE_KEY = 'shengjian-active-conversation'
const BACKEND_NAMES = {ollama:'Ollama 直连', dsh:'本机 DSH', openai:'OpenAI 兼容'}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {return fallback}
}

function readFlag(key) {
  try {return localStorage.getItem(key) === 'true'} catch {return false}
}

function write(key, value) {
  try {
    localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
    return true
  } catch {return false}
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim().slice(0, 800) : ''
}

function copy(value) {
  return JSON.parse(JSON.stringify(value))
}

function normalise(records) {
  if (!Array.isArray(records)) return []
  return records.flatMap(item => {
    if (!item || typeof item.id !== 'string' || !['ollama','dsh','openai'].includes(item.backend)) return []
    if (!item.createdAt || !item.updatedAt || !Array.isArray(item.messages)) return []
    const messages = item.messages.flatMap(message => {
      if (!message || !['user','assistant'].includes(message.role)) return []
      const content = cleanText(message.content)
      if (!content) return []
      return [{role:message.role,content, ...(typeof message.kind === 'string' ? {kind:message.kind.slice(0,24)} : {})}]
    })
    const pairs = []
    for (let index = 0; index < messages.length - 1; index++) {
      if (messages[index].role === 'user' && messages[index+1].role === 'assistant') {
        pairs.push(messages[index], messages[index+1])
        index++
      }
    }
    if (!pairs.length) return []
    return [{
      id:item.id,
      backend:item.backend,
      title:String(item.title || pairs[0].content).slice(0,28),
      createdAt:item.createdAt,
      updatedAt:item.updatedAt,
      messages:pairs
    }]
  }).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

export const backendName = backend => BACKEND_NAMES[backend] || '本机模型'

export function messageKindLabel(kind) {
  if (kind === 'silent') return '未朗读 · 状态确认'
  if (kind === 'quiet' || kind === 'muted') return '仅显示 · 未朗读'
  if (['empty','filler','random','fragment'].includes(kind)) return '没听清 · 本地澄清'
  return ''
}

export function createStore(defaultBackend = 'ollama') {
  let enabled = readFlag(ENABLED_KEY)
  let records = normalise(readJSON(RECORDS_KEY, []))
  let activeId = null
  try {activeId = localStorage.getItem(ACTIVE_KEY)} catch {}
  let current = null
  let storageOk = true

  const find = id => records.find(item=>item.id === id)
  const blank = backend => ({id:null,backend,title:'新对话',createdAt:null,updatedAt:null,messages:[]})
  const persistRecords = () => {
    if (!enabled) return
    if (!write(RECORDS_KEY, records)) storageOk = false
    if (current?.id) write(ACTIVE_KEY, current.id)
  }
  const startNew = (backend = current?.backend || defaultBackend) => {
    current = blank(backend)
    return current
  }

  if (enabled && activeId) {
    const saved = find(activeId)
    if (saved) current = copy(saved)
  }
  if (!current) startNew(defaultBackend)

  return {
    get enabled() {return enabled},
    get current() {return current},
    get records() {return records.slice().map(copy)},
    get storageOk() {return storageOk},
    setEnabled(next, backend = current?.backend || defaultBackend) {
      enabled = Boolean(next)
      write(ENABLED_KEY, String(enabled))
      if (enabled) {
        startNew(backend)
      } else if (current?.id) {
        // 保留内存中的本页内容，但不再更新或覆盖已有记录。
        current = {...current, id:null, persisted:false}
      }
      return enabled
    },
    startNew,
    switchTo(id, backend) {
      const saved = find(id)
      if (!saved) return null
      if (backend && saved.backend !== backend) return null
      current = copy(saved)
      if (enabled) write(ACTIVE_KEY, saved.id)
      return current
    },
    savePair(userText, assistantText, meta = {}) {
      const user = cleanText(userText)
      const assistant = cleanText(assistantText)
      if (!user || !assistant) return null
      current.messages.push(
        {role:'user',content:user},
        {role:'assistant',content:assistant, ...(meta.assistantKind ? {kind:String(meta.assistantKind).slice(0,24)} : {})}
      )
      if (!enabled) return current
      const now = new Date().toISOString()
      if (!current.id) {
        current.id = crypto.randomUUID()
        current.createdAt = now
        current.title = user.slice(0,28)
      }
      current.updatedAt = now
      const stored = copy(current)
      const existing = records.findIndex(item=>item.id === stored.id)
      if (existing >= 0) records[existing] = stored
      else records.unshift(stored)
      persistRecords()
      return current
    },
    context() {
      return current?.messages
        ?.filter(message=>!(message.role === 'assistant' && message.kind === 'silent'))
        .slice(-8)
        .map(({role,content})=>({role,content})) || []
    },
    remove(id) {
      if (!enabled) return false
      records = records.filter(item=>item.id !== id)
      if (current?.id === id) startNew(current.backend)
      persistRecords()
      return true
    },
    clearAll(backend = current?.backend || defaultBackend) {
      if (!enabled) return false
      records = records.filter(item=>item.backend !== backend)
      startNew(backend)
      persistRecords()
      try {localStorage.removeItem(ACTIVE_KEY)} catch {}
      return true
    },
    clearEverything() {
      if (!enabled) return false
      records = []
      startNew(current?.backend || defaultBackend)
      persistRecords()
      try {localStorage.removeItem(ACTIVE_KEY)} catch {}
      return true
    }
  }
}
