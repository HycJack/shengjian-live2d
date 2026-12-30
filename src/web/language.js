const HAN = /\p{Script=Han}/u
const LATIN = /[A-Za-z]/

export function detectLanguage(text) {
  const value = String(text || '')
  const han = (value.match(/\p{Script=Han}/gu) || []).length
  const latinWords = (value.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length
  if (!latinWords) return 'zh'
  if (!han) return 'en'
  return latinWords * 3 >= han ? 'en' : 'zh'
}

export function splitSentences(text) {
  const source = String(text || '').replace(/\r/g,'').replace(/[ \t]+/g,' ').trim()
  if (!source) return []
  const pieces = []
  let start = 0
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    const next = source[index + 1] || ''
    const boundary = /[。！？\n]/.test(char) || (/[.!?]/.test(char) && (char !== '.' || !next || /\s/.test(next)))
    if (!boundary) continue
    let end = index + 1
    while (end < source.length && /[”’」』）)\]"' ]/.test(source[end])) end++
    pieces.push(source.slice(start,end).trim())
    start = end
  }
  if (start < source.length) pieces.push(source.slice(start).trim())
  return pieces.filter(piece => /[\p{L}\p{N}]/u.test(piece))
}

export function splitVoiceRuns(text) {
  const source = String(text || '').trim()
  if (!source) return []
  const runs = []
  let buffer = ''
  let type = null
  const flush = () => {
    const value = buffer.trim()
    if (value && /[\p{L}\p{N}]/u.test(value)) runs.push({text:value,language:type || 'zh'})
    buffer = ''
    type = null
  }
  for (const char of source) {
    const script = LATIN.test(char) ? 'en' : HAN.test(char) ? 'zh' : null
    if (script && type && script !== type) flush()
    buffer += char
    if (script) type = script
  }
  flush()
  return runs
}

export function forTts(text, language) {
  let value = String(text || '').trim()
  if (language === 'en') {
    value = value
      .replace(/[，、]/g,', ').replace(/。/g,'.').replace(/！/g,'!').replace(/？/g,'?')
      .replace(/：/g,': ').replace(/；/g,'; ').replace(/[“”]/g,'"').replace(/[‘’]/g,"'")
      .replace(/\s+/g,' ').trim()
  }
  return value
}
