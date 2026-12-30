const libUrl = name => new URL('./lib/' + name, self.location.href).href
importScripts(libUrl('sherpa-onnx-wasm-web.js'),libUrl('sherpa-onnx-asr.js'))
let recognizer, stream, turn, previous, count, activeFrames, quietChunks
let strongMode = false, utterance = []
let revision = 0
let refineAbort = null
let formatText = text => text
const lead = []

async function boot() {
  const {loadFiles, asrLarge, asrSmall} = await import('./assets.js')
  const model = new URLSearchParams(location.search).get('model')
  strongMode = model === 'strong'
  const large = model !== 'small'
  const modelKeys = large ? asrLarge : asrSmall
  const [runtime, files, formatter] = await Promise.all([
    SherpaOnnx({locateFile: name => libUrl(name)}),
    loadFiles(modelKeys, (loaded,total,stored) => postMessage({type:'progress',loaded,total,stored})),
    import('./asr-format.js')
  ])
  formatText = formatter.formatMixed
  const diskNames = large
    ? {largeEncoder:'encoder.onnx', largeDecoder:'decoder.onnx', largeJoiner:'joiner.onnx', largeTokens:'tokens.txt'}
    : {bilingualEncoder:'encoder.onnx', bilingualDecoder:'decoder.onnx', bilingualJoiner:'joiner.onnx', bilingualTokens:'tokens.txt'}
  for (const [name, content] of Object.entries(files)) runtime.FS.writeFile('/' + (diskNames[name] || name), content)
  recognizer = createOnlineRecognizer(runtime, {
    featConfig:{sampleRate:16000, featureDim:80},
    modelConfig:{transducer:{encoder:'/encoder.onnx',decoder:'/decoder.onnx',joiner:'/joiner.onnx'}, tokens:'/tokens.txt', numThreads:1, provider:'cpu', debug:0, modelType:'zipformer'},
    decodingMethod:'greedy_search', maxActivePaths:4, enableEndpoint:0,
    rule1MinTrailingSilence:6, rule2MinTrailingSilence:0.9, rule3MinUtteranceLength:28,
    hotwordsFile:'', hotwordsScore:1.5, ruleFsts:'', ruleFars:''
  })
  if (!recognizer.handle) throw Error('中英混合识别初始化失败')
  for (const name of Object.keys(files)) runtime.FS.unlink('/' + (diskNames[name] || name))
  postMessage({type:'ready'})
}

function reset(id) {
  revision++
  const pending = refineAbort
  refineAbort = null
  if (pending) {
    pending.abort()
    fetch('/api/asr/cancel', {
      method:'POST',
      credentials:'same-origin',
      cache:'no-store',
      redirect:'error',
      keepalive:true
    }).catch(()=>{})
  }
  stream?.free()
  turn = id
  stream = id == null ? null : recognizer.createStream()
  previous = ''
  count = activeFrames = 0
  quietChunks = 0
  utterance = []
  lead.length = 0
}

function read() {
  while (recognizer.isReady(stream)) recognizer.decode(stream)
  return formatText(recognizer.getResult(stream).text)
}

function makeWav(chunks) {
  let length = 0
  for (const chunk of chunks) length += chunk.length
  const output = new ArrayBuffer(44 + length * 2)
  const view = new DataView(output)
  const writeText = (offset,text) => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index,text.charCodeAt(index))
  }
  writeText(0,'RIFF')
  view.setUint32(4,36 + length * 2,true)
  writeText(8,'WAVE')
  writeText(12,'fmt ')
  view.setUint32(16,16,true)
  view.setUint16(20,1,true)
  view.setUint16(22,1,true)
  view.setUint32(24,16000,true)
  view.setUint32(28,32000,true)
  view.setUint16(32,2,true)
  view.setUint16(34,16,true)
  writeText(36,'data')
  view.setUint32(40,length * 2,true)
  let offset = 44
  for (const chunk of chunks) {
    for (let index = 0; index < chunk.length; index++) {
      const sample = Math.max(-1,Math.min(1,chunk[index]))
      view.setInt16(offset,Math.round(sample * 32767),true)
      offset += 2
    }
  }
  return output
}

async function refine(chunks) {
  const controller = new AbortController()
  refineAbort = controller
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, 35000)
  try {
    const response = await fetch('/api/asr/refine', {
      method:'POST',
      body:new Blob([makeWav(chunks)],{type:'audio/wav'}),
      credentials:'same-origin',
      cache:'no-store',
      redirect:'error',
      signal:controller.signal
    })
    if (!response.ok) {
      let message = `本机强识别失败（${response.status}）`
      try {message = (await response.json()).error || message} catch {}
      throw Error(message)
    }
    const result = await response.json()
    if (!result || typeof result.text !== 'string' || !result.text.trim()) throw Error('本机强识别没有返回文字')
    return {text:result.text.trim(), ms:Number(result.ms) || 0, backend:result.backend}
  } catch (error) {
    if (timedOut) throw Error('本机强识别终审超时')
    throw error
  } finally {
    clearTimeout(timer)
    if (refineAbort === controller) refineAbort = null
  }
}

async function finish(automatic = false) {
  const finishingTurn = turn
  const isBargeTurn = finishingTurn < 0
  const chunks = utterance.slice()
  const capturedRevision = revision
  const carry = automatic ? lead.slice() : []
  const hadSpeech = activeFrames >= 3
  stream.acceptWaveform(16000, new Float32Array(11200))
  stream.inputFinished()
  while (recognizer.isReady(stream)) recognizer.decode(stream)
  const result = recognizer.getResult(stream)
  let text = formatText(result.text, {final:true})
  // 定稿期间停止吃新帧；即使强模型终审较慢，实时打断路径也不会背着重模型。
  stream.free()
  stream = null
  turn = null
  previous = ''
  count = activeFrames = 0
  quietChunks = 0
  utterance = []
  lead.length = 0
  if (text && hadSpeech) {
    let refined = false, warning = '', refineMs = 0, backend = 'streaming-large', candidateText = ''
    if (strongMode && chunks.length && !isBargeTurn) {
      postMessage({type:'refining', turn:finishingTurn})
      try {
        const strong = await refine(chunks)
        if (revision !== capturedRevision) return
        const latinTokens = value => (String(value).match(/[A-Za-z]{2,}/g) || [])
        const before = latinTokens(text).length, after = latinTokens(strong.text).length
        if (before >= 2 && after < Math.ceil(before * 0.75)) {
          candidateText = strong.text
          warning = `强识别终审漏掉了英文词（保留字词门槛 ${before} → ${after}），未采用该稿，已保留流式初稿。`
        } else if (before > 0 && after === 0) {
          candidateText = strong.text
          warning = '强识别终审没有保留句中的英文词，未采用该稿，已保留流式初稿。'
        } else if (strong.text.length > Math.max(80, text.length * 3.2)) {
          candidateText = strong.text
          warning = '强识别终审输出异常增长，疑似重复，未采用该稿，已保留流式初稿。'
        } else {
          text = strong.text
          refined = true
        }
        refineMs = strong.ms
        if (refined) backend = strong.backend || 'whisper-local'
      } catch (error) {
        if (revision !== capturedRevision) return
        warning = `强识别终审不可用，已明确保留流式初稿：${error.message}`
      }
    }
    if (revision !== capturedRevision) return
    postMessage({type:'final',text,turn:finishingTurn,refined,warning,refineMs,backend,candidateText})
    // 定稿后关闭旧流；不要用同一个 turn 立即接收尾巴帧，否则会生成滞后的“残句”partial。
    reset(null)
  } else {
    postMessage({type:'quiet',turn:finishingTurn})
    reset(finishingTurn)
    for (const chunk of carry) stream.acceptWaveform(16000, chunk)
  }
}

onmessage = async ({data}) => {
  try {
    if (data.type === 'boot') return await boot()
    if (data.type === 'reset') return reset(data.turn)
    if (!stream || data.turn !== turn) return
    if (data.type === 'finish') return finish()
    const {pcm} = data
    lead.push(pcm)
    if (lead.length > 12) lead.shift()
    if (strongMode && count + pcm.length <= 520000) utterance.push(pcm.slice())
    count += pcm.length
    if (count % 32000 < pcm.length) postMessage({type:'heartbeat',turn})
    if (pcm.some(value => Math.abs(value) > 0.006)) activeFrames++
    let energy = 0
    for (const value of pcm) energy += value * value
    const rms = Math.sqrt(energy / Math.max(1, pcm.length))
    if (rms > 0.012) quietChunks = 0
    else quietChunks++
    stream.acceptWaveform(16000, pcm)
    if (!recognizer.isReady(stream)) return
    const text = read()
    if (text !== previous) {
      previous = text
      postMessage({type:'partial',text,turn})
    }
    // 不用解码器端点：中英夹词若尚未出字，解码器的“静音”会提前截断。
    // 持续 0.92 秒真实低能量才自动定稿，短英文词仍算作语音活动。
    if ((quietChunks >= 23 && activeFrames >= 3) || count >= 480000) await finish(true)
  } catch (error) { postMessage({type:'error',message:error.message}) }
}
