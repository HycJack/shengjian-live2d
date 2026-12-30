// 只处理明确无法组成一句话的输入；其余含糊情况交给本地模型按提示词判断。
// 返回的澄清是本地规则产生的回复，不是模型假装听懂了乱码。
const SHORT_OK = /^(?:hi|hey|hello|ok|okay|no|yes|yeah|yep|go|bye|please|thanks|thank you|我|你|好|请|谢谢|你好|再见|不|是|对|要)$/i
const FILLER = /^(?:嗯+|啊+|呃+|哦+|额+|唉+|咦+|喂+|哈+|呵+|哼+|ah+|um+|uh+|hmm+|er+|emm+)[\s,.!?，。！？…]*$/i
const RANDOM_LATIN = /^(?!(?:yes|why|try|fly|sky|my|by|she|the|this|that|with|what|who|where|when|how|hello|please|thanks|thank|good|great|okay)$)[bcdfghjklmnpqrstvwxyz]{4,}$/i

function compact(text) {
  return String(text || '').replace(/[\s\p{P}\p{S}]/gu,'')
}

export function classifyUtterance(text, tutor, streak = 1) {
  const raw = String(text || '').trim()
  const body = compact(raw)
  if (!body) {
    return {kind:'empty', clarify:true, text:clarification('', tutor, streak)}
  }
  const onlyFillers = body.replace(/[嗯啊呃哦额唉咦喂哈呵哼唔呀哇]/gu,'')
  if (FILLER.test(raw) || (!onlyFillers && body.length > 0) || /^(.{1,2})\1{4,}$/u.test(body)) {
    return {kind:'filler', clarify:true, text:clarification(raw, tutor, streak)}
  }
  if (RANDOM_LATIN.test(body) || /(?:qwert|asdf|zxcv|hjkl|dfgh)/i.test(body) || /(.)\1{7,}/u.test(body)) {
    return {kind:'random', clarify:true, text:clarification(raw, tutor, streak)}
  }
  // 单个汉字、孤立字母没有足够语义；明确常见的短回答放行。
  if (!SHORT_OK.test(raw) && ((/^[\u3400-\u9fff]$/u.test(body)) || (/^[A-Za-z]{1,2}$/.test(body)))) {
    return {kind:'fragment', clarify:true, text:clarification(raw, tutor, streak)}
  }
  return {kind:'normal', clarify:false, text:''}
}

export function clarification(original, tutor, streak = 1) {
  const mode = tutor?.replyMode || 'auto'
  if (streak >= 3) {
    return mode === 'en'
      ? "That's okay. We can pause for a moment and try one short English sentence when you are ready."
      : '没关系，我们先休息一下，准备好以后再说一句短短的英文。'
  }
  if (streak === 2) {
    return mode === 'en'
      ? "It's okay. Let's try one short English word together when you are ready."
      : '没关系，慢慢来，准备好后先说一个短短的英文词就好。'
  }
  if (mode === 'zh' || (mode === 'auto' && /[\u3400-\u9fff]/.test(original))) {
    return '没太听清，你刚才想说什么呀？可以再说一次。'
  }
  return "Sorry, I didn't quite catch that. Could you say it once more?"
}

export function clarificationLabel(kind) {
  return {
    empty:'未收到文字 · 本地澄清',
    filler:'口癖音串 · 本地澄清',
    random:'未成句 · 本地澄清',
    fragment:'残句 · 本地澄清'
  }[kind] || '没听清 · 本地澄清'
}
