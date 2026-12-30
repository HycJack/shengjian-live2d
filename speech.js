export const SPEECH_PROTOCOL = [
  '本轮是否需要语音朗读，由你在回复最前面用自己的判断决定。第一行必须完整等于一个严格 JSON：{"action":"speak"} 或 {"action":"no_reply"}。不要代码块、不要解释、不要省略第一行。',
  '换行后才写用户可见正文。控制行、思考和分析绝不能进入正文或交给 TTS；正文不要提到控制字段。action=no_reply 时正文留空。',
  '普通问答、英语口语陪练、要求用中文或英文说、要求慢一点或正常速度，以及“不要停，继续说”都必须 action=speak。用户明确说本轮不用回复，或明确要求只显示文字、不要读出声音时，用 action=no_reply。',
  '“别说了、安静、闭嘴、Stop talking”由客户端即时处理；不要把“别说中文、不要停、继续说”误判成禁声。用户某轮说过不回复，不代表下一轮也不回复，除非客户端明确说明当前会话静音。',
  '如果客户端说明当前会话静音，保持 action=no_reply，直到本轮明确恢复后再正常判断；文字仍可显示在屏幕上。'
].join('\n')

export const SPEECH_DECISION_SYSTEM = [
  '你是本地语音助手的朗读决策器。只决定这一轮是否应该用 TTS 朗读回答，不生成回答。',
  '只输出一个大写标记：SPEAK 或 NO_REPLY。不要标点、解释、代码块或其他文字。',
  '普通问候、提问、英语口语练习、澄清请求、要求用中文或英文、要求慢一点，以及“不要停，继续说”，都选 SPEAK。',
  '用户明确说这一轮不用回复、只要屏幕文字、不要读出声音，或者这句话只是结束语、附和声、明显不需要再出声时，选 NO_REPLY。',
  '“别说了、安静、停止朗读”选 NO_REPLY；“别说中文、不要停、继续说”是正常调整，选 SPEAK。',
  '当客户端明确说明会话静音时选 NO_REPLY。单轮不回复不代表下一轮也不回复。不确定时，如果用户像是在提问或练习，选 SPEAK。'
].join('\n')

export function normaliseSpeech(input) {
  const value = input && typeof input === 'object' ? input : {}
  return {
    language:['auto','en','zh'].includes(value.language) ? value.language : 'auto',
    rate:value.rate === 0.8 ? 0.8 : 1,
    quiet:Boolean(value.quiet)
  }
}

export function speechDirectives(input) {
  const speech = normaliseSpeech(input)
  const lines = []
  if (speech.language === 'en') lines.push('本轮用户已明确要求用英语回答，请使用自然英语。')
  if (speech.language === 'zh') lines.push('本轮用户已明确要求用中文回答，请使用自然中文。')
  if (speech.rate === 0.8) lines.push('用户已要求较慢语速；客户端会按慢速播放，按正常文字回答即可，不要解释这个设置。')
  if (speech.quiet) lines.push('客户端当前处于会话静音，仍保持 action=no_reply；屏幕文字可以正常显示。')
  return lines.join('\n')
}

export function speechInstruction(input) {
  return [SPEECH_PROTOCOL,speechDirectives(input)].filter(Boolean).join('\n')
}

export function parseSpeechControl(line) {
  const value = String(line || '').trim()
  if (!value || value.length > 80) return null
  let parsed
  try {parsed = JSON.parse(value)} catch {return null}
  if (!parsed || Array.isArray(parsed) || parsed.action !== 'speak' && parsed.action !== 'no_reply') return null
  if (Object.keys(parsed).some(key=>key !== 'action')) return null
  return {action:parsed.action}
}

export function parseSpeechDecision(text) {
  const value = String(text || '').trim().replace(/[。.!！]+$/u,'')
  if (value === 'SPEAK') return {action:'speak',source:'model'}
  if (value === 'NO_REPLY') return {action:'no_reply',source:'model'}
  return null
}

export function afterTtsTransforms(text) {
  return String(text || '').normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[’`]/g, "'").toLocaleLowerCase().trim()
}

function trimClause(value) {
  return value
    .replace(/^(?:(?:please|kindly)\s+)?(?:you\s+)?(?:can you\s+|could you\s+|would you\s+)?/i, '')
    .replace(/^(?:请|麻烦)?(?:你)?(?:先|现在|暂时)?/u, '')
    .replace(/(?:\s+(?:please|now))+$/i, '')
    .replace(/(?:吧|啊|呀|嘛|好吗|好不好|谢谢|一下)+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isQuietClause(value) {
  const cn = value.replace(/\s+/g, '')
  return /^(?:别说话|别说了|不要说话|不要说了|不用说话|不用说了|安静(?:一点|点)?|闭嘴|停一下|停一停|先停下|停止(?:说话|朗读|播放|播报)?|暂停(?:说话|朗读|播放)|静音)$/.test(cn) ||
    /^(?:stop talking(?: and be quiet)?|stop speaking(?: and be quiet)?|be quiet|quiet|silence|mute|stop(?: the)?(?: audio| speech| playback| reading)?|pause(?: the)?(?: speech| reading| audio| playback)?|stop)$/.test(value)
}

function isListenOnlyClause(value) {
  const cn = value.replace(/\s+/g, '')
  return /^(?:我现在|我)?(?:只想|只要|想)?只听(?:你)?(?:说|就好了?|就好)?(?:别说话|不要说话|别回复|不要回复)?$/.test(cn) ||
    /^(?:我现在|先)?听我说$|^听就好$/.test(cn) ||
    /^(?:just listen(?: for a while| to me)?(?: and (?:don't|do not|no) (?:reply|respond|answer|speak|talk))?|listen only|only listen|listen to me|just hear me out|i just want to listen)$/.test(value)
}

function isNoReplyClause(value) {
  const cn = value.replace(/\s+/g, '')
  return /^(?:我)?(?:这轮|这次|现在)?(?:不用|不必|别|不要)(?:回复|回答|回我|理我)(?:我)?$/.test(cn) ||
    /^(?:no reply|don't (?:reply|respond|answer|speak)(?: to me)?|do not (?:reply|respond|answer|speak)(?: to me)?|without replying)$/.test(value)
}

function isRestoreClause(value) {
  const cn = value.replace(/\s+/g, '')
  return /^(?:现在)?(?:可以|能)(?:说话|说话吧|说了|播报|朗读|出声)(?:了|吗)?$|^(?:继续|恢复|开始|接着)(?:说话|朗读|播报|声音)(?:吧)?$|^解除静音$|^现在说吧$/.test(cn) ||
    /^(?:now )?you can (?:speak|talk)(?: now)?$|^resume speaking$|^unmute$|^speak again$|^start speaking again$|^you can continue speaking$/.test(value)
}

function isContinueClause(value) {
  const cn = value.replace(/\s+/g, '')
  return /(?:不要|别|不许|不能)(?:停|停下来|安静|闭嘴|停止)|不要不说话|别不说话|(?:继续|接着)(?:说|讲|聊|说下去)|接着说|讲下去/.test(cn) ||
    /(?:don't|do not|never) stop|keep (?:talking|going|speaking)|carry on|continue (?:speaking|talking|talking please)|don't be quiet/.test(value)
}

function detectAdjustments(value) {
  const packed = value.replace(/\s+/g, '')
  const negChinese = /(?:别|不要|不许|不能|不用)(?:再)?(?:用|说|讲)中文/.test(packed)
  const negEnglish = /(?:别|不要|不许|不能|不用)(?:再)?(?:用|说|讲)(?:英文|英语)/.test(packed)
  let language = null
  if (negChinese) language = 'en'
  else if (negEnglish) language = 'zh'
  else if (/(?:用|说|讲|换成)(?:英文|英语)|(?:speak|use|say it in|reply in|answer in|switch to) english|in english|english (?:only|please)/.test(value)) language = 'en'
  else if (/(?:用|说|讲|换成)中文|(?:speak|use|say it in|reply in|answer in|switch to) chinese|in chinese|chinese (?:only|please)/.test(value)) language = 'zh'
  let rate = null
  if (!/(?:别|不要)(?:说)?慢/.test(packed) && /(?:慢一点|慢些|说慢点|慢点说|放慢|(?:speak|talk) (?:more )?slowly|slow down|slower)/.test(value)) rate = 0.8
  else if (/(?:正常速度|正常语速|原速|恢复速度|normal speed|regular speed|at normal speed)/.test(value)) rate = 1
  return {language,rate}
}

export function classifySpeechCommand(input) {
  const text = afterTtsTransforms(input)
  if (!text) return {type:'none', scope:'turn', caption:'', adjust:{language:null,rate:null}}
  const adjust = detectAdjustments(text)
  const segments = text.split(/[，,。.!?！？；;：:]+/).map(trimClause).filter(Boolean)
  const whole = trimClause(text)
  const textOnly = /(?:只要|只显示|只看)(?:屏幕|文字)|(?:不要|别|不用)(?:读出来|朗读|出声)|只放字幕|text only|on screen only|without (?:audio|reading aloud)|(?:don't|do not) read (?:it )?(?:aloud|out loud)|no audio/.test(text)
  const silent = segments.length > 0 && segments.every(isQuietClause)
  const listen = segments.length > 0 && segments.some(isListenOnlyClause) && segments.every(part=>isListenOnlyClause(part)||isNoReplyClause(part)||isQuietClause(part))
  const noReply = segments.length > 0 && segments.every(isNoReplyClause)
  const restore = segments.some(isRestoreClause)
  const continueRequest = isContinueClause(text)

  if (silent) return {type:'quiet',scope:'session',caption:'已静音，等待你说“可以说了”',adjust}
  if (listen) return {type:'quiet',scope:'session',caption:'已静音，只听你说；等待恢复朗读',adjust}
  if (noReply || textOnly) {
    const caption = adjust.language ? '本轮仅显示文字，不朗读' : '本轮不朗读，听你说'
    return {type:'no_reply',scope:'turn',caption,adjust}
  }
  if (restore) return {type:'restore',scope:'session',caption:'已恢复朗读，下一轮回答会读出',adjust}
  if (continueRequest) return {type:'continue',scope:'session',caption:'',adjust}
  if (adjust.language || adjust.rate !== null) return {type:'adjust',scope:'session',caption:'',adjust}
  return {type:'none',scope:'turn',caption:'',adjust}
}

export function createSpeechParser({clean,segment,onDecision,onText,onSentence}) {
  let raw = '', action = null, decided = false, body = '', displayed = '', cursor = 0
  const publishBody = final => {
    const content = clean(body, final)
    if (!content) return
    onText(content)
    if (!content.startsWith(displayed)) return
    const pending = content.slice(cursor)
    let used = 0
    for (const part of segment(pending, final || /[.!?。！？]$/.test(content))) {
      used += part.length
      if (/[\p{L}\p{N}]/u.test(part)) onSentence(part.trim())
    }
    cursor += used
    displayed = content
  }
  const decide = (line, final) => {
    const parsed = parseSpeechControl(line)
    if (!parsed) throw Error('模型没有返回有效的 speak/no_reply 控制字段，已停止文字与朗读')
    action = parsed.action
    decided = true
    onDecision?.({action,source:'model'})
    if (action === 'no_reply' && body.trim() && !final) body = ''
    if (action === 'speak') publishBody(final)
  }
  return {
    push(chunk) {
      if (decided) {
        if (action === 'speak') {
          body += chunk
          publishBody(false)
        }
        return
      }
      raw += chunk
      const trimmed = raw.replace(/^\s+/, '')
      const close = trimmed.indexOf('}')
      if (close >= 0) {
        const line = trimmed.slice(0,close+1)
        body = trimmed.slice(close+1).replace(/^\r?\n/, '')
        raw = trimmed
        decide(line, false)
        return
      }
      if (trimmed && !trimmed.startsWith('{') || trimmed.length > 120) throw Error('模型控制字段格式无效，已停止文字与朗读')
    },
    finish() {
      if (!decided) {
        const trimmed = raw.replace(/^\s+/, '')
        const close = trimmed.indexOf('}')
        if (close >= 0) {
          const line = trimmed.slice(0,close+1)
          body = trimmed.slice(close+1).replace(/^\r?\n/, '')
          decide(line, true)
        } else decide(trimmed, true)
      } else if (action === 'speak') publishBody(true)
      return {action,text:clean(body,true)}
    },
    get action() {return action},
    get decided() {return decided}
  }
}
