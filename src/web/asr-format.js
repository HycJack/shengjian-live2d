const CJK = '\\p{Script=Han}'
const PROPER = new Map([
  ['english','English'],['chinese','Chinese'],['china','China'],['beijing','Beijing'],['shanghai','Shanghai'],
  ['monday','Monday'],['tuesday','Tuesday'],['wednesday','Wednesday'],['thursday','Thursday'],['friday','Friday'],
  ['saturday','Saturday'],['sunday','Sunday'],['january','January'],['february','February'],['march','March'],
  ['april','April'],['may','May'],['june','June'],['july','July'],['august','August'],
  ['september','September'],['october','October'],['november','November'],['december','December']
])

function truecase(text) {
  return text.replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g, (word, offset, source) => {
    const lower = word.toLowerCase()
    const before = source.slice(0, offset)
    const sentenceStart = !before.trim() || /[.!?]\s*$/.test(before)
    let out
    if (lower === 'i' || lower.startsWith("i'")) out = 'I' + lower.slice(1)
    else if (PROPER.has(lower)) out = PROPER.get(lower)
    else if (sentenceStart) out = lower[0].toUpperCase() + lower.slice(1)
    else out = lower
    return out
  })
}

export function formatMixed(raw, {final = false} = {}) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  text = text.replace(new RegExp(`(${CJK})([A-Za-z])`, 'gu'), '$1 $2')
    .replace(new RegExp(`([A-Za-z])(${CJK})`, 'gu'), '$1 $2')
    .replace(/\s+([，。！？、；：,.!?;:])/g, '$1')
    .replace(/([，。！？、；：])\s+/g, '$1')
    .replace(/ +/g, ' ')
    .trim()
  text = truecase(text)
  // Zipformer 常只给词间空格，不会恢复脚本切换处停顿；在完整中文片段与英文片段交界补逗号。
  text = text.replace(new RegExp(`(${CJK}{3,})\\s+([A-Za-z])`, 'gu'), '$1，$2')
    .replace(new RegExp(`([A-Za-z]+(?:'[A-Za-z]+)?)\\s+(${CJK}{2,})`, 'gu'), '$1，$2')
  text = text.replace(/(?<=[^，。！？,.!?\s])\s*(然后|但是|可是|所以|不过|而且|另外)/g, '，$1')
  text = text.replace(/\s+(然后|但是|可是|所以|不过|而且|另外)/g, '，$1')
  if (!final) return text
  if (/[。！？.!?]$/.test(text)) return text
  const lower = text.toLowerCase()
  const question = /[吗呢]$|什么|怎么|哪里|哪儿|为什么|谁|多少|几|是不是|能不能|可不可以|有没有|要不要|是不是/.test(text) ||
    /^(what|where|when|who|why|how|which|do you|does|did you|can you|could you|would you|should we|is it|are you|am i|have you|will you)\b/.test(lower)
  const englishOnly = !new RegExp(CJK, 'u').test(text)
  return text + (question ? '？' : englishOnly ? '.' : '。')
}
