import {segment} from './chat.js'
import {STATIC} from './build-env.js'

let context, meter, capture, source, mic, asr, inputEvent
let loading, rawMode = false, feedAsr = false
let captureTurn = 0, asrTurn = 0
let level = 0, noiseFloor = 0.0045
let bargeArmed = false, bargeHits = 0, lastOutput = 0, echoFloor = 0, lastAudioAt = 0
let echoCoupling = 0, echoCalibration = 0, outputEnvelope = 0
let lastProbe = null
const preRoll = []
const preRollLimit = 15
const abort = () => new DOMException('已取消','AbortError')
let bargePreRoll = []
const bargePreRollLimit = 24
let speechWindow = []
const speechWindowLimit = 28
let bargeSensitivity = 'stable'
let bargeConfirm = true
let bargeStage = 'idle'
let bargeTurn = null, bargeAttempt = 0
let bargeOnsetAt = 0, bargeStrongFrames = 0, bargeSpeechEnergy = []
let bargeLastHeardAt = 0, bargeFirstHeardAt = 0

const BARGE_PROFILES = {
  stable: {label:'更稳（默认）', onsetFrames:7, minRms:0.0095, echoMargin:0.019, noiseSnr:3.4, zcrMin:0.018, confirmFrames:30, quietFrames:6},
  balanced: {label:'均衡', onsetFrames:5, minRms:0.008, echoMargin:0.014, noiseSnr:3.0, zcrMin:0.016, confirmFrames:26, quietFrames:5},
  sensitive: {label:'更灵敏', onsetFrames:4, minRms:0.0068, echoMargin:0.010, noiseSnr:2.7, zcrMin:0.014, confirmFrames:22, quietFrames:4}
}

function rms(pcm) {
  let power = 0
  for (const sample of pcm) power += sample*sample
  return Math.sqrt(power / pcm.length)
}

function zeroCrossing(pcm) {
  let crossings = 0, previous = pcm[0] || 0
  for (let index = 1; index < pcm.length; index++) {
    const sample = pcm[index]
    if ((previous < 0 && sample >= 0) || (previous >= 0 && sample < 0)) crossings++
    previous = sample
  }
  return crossings / pcm.length
}

export function unlock() {
  if (!context || context.state === 'closed') {
    context = new AudioContext()
    meter = context.createAnalyser()
    meter.fftSize = 1024
    meter.smoothingTimeConstant = 0.55
    meter.connect(context.destination)
  }
  return context.resume()
}

function outputMetrics() {
  if (!meter || !context) return {rms:0, centroid:0, low:0, high:0}
  const waveform = new Float32Array(meter.fftSize)
  meter.getFloatTimeDomainData(waveform)
  const energy = rms(waveform)
  level *= 0.88
  level = Math.max(level, Math.min(1, energy*6))
  const spectrum = new Float32Array(meter.frequencyBinCount)
  meter.getFloatFrequencyData(spectrum)
  const nyquist = context.sampleRate / 2
  let weighted = 0, power = 0, low = 0, high = 0
  for (let index = 1; index < spectrum.length; index++) {
    const frequency = index / spectrum.length * nyquist
    if (frequency < 80 || frequency > 5200) continue
    const value = 10 ** (spectrum[index] / 10)
    const normalized = (frequency - 80) / 5120
    weighted += normalized * value
    power += value
    if (frequency < 780) low += value
    if (frequency > 1500) high += value
  }
  return {rms:energy, centroid:power ? weighted / power : 0, low:power ? low / power : 0, high:power ? high / power : 0}
}

export function volume() {
  if (!meter) return 0
  outputMetrics()
  return Math.min(1, Math.max(level, 0))
}

export function mouthShape() {
  if (!meter || !context) return {open:0, wide:0, round:0, energy:0, centroid:0, a:0, i:0, u:0, e:0, o:0, source:'tts-output-analyser'}
  const metrics = outputMetrics()
  if (!speaker.nodes.size || metrics.rms < 0.0012) {
    return {open:0, wide:0, round:0, energy:0, centroid:metrics.centroid, a:0, i:0, u:0, e:0, o:0, source:'tts-output-analyser'}
  }
  const open = Math.min(1, metrics.rms * 7.4)
  const round = Math.min(1, Math.max(0, (metrics.low - 0.5) / 0.34))
  const wide = Math.min(1, Math.max(0, (metrics.high - 0.13) / 0.28 + (metrics.centroid - 0.38) * 0.9))
  const mid = Math.max(0, 1 - metrics.low - metrics.high)
  const a = Math.min(1, open * (0.52 + 0.48 * mid))
  const i = Math.min(1, open * (0.3 + 0.7 * wide) * (1 - 0.4 * round))
  const u = Math.min(1, open * round * (1 - 0.45 * wide) * (0.7 + 0.3 * (1 - metrics.centroid)))
  const e = Math.min(1, open * (0.34 + 0.5 * wide) * (1 - 0.45 * round))
  const o = Math.min(1, open * round * (0.72 + 0.45 * (1 - wide)) * (0.55 + 0.45 * metrics.centroid))
  return {open, wide, round, energy:Math.min(1, metrics.rms * 6), centroid:metrics.centroid, a, i, u, e, o, source:'tts-output-analyser'}
}

export function microphoneState() {
  return {
    active:Boolean(mic && mic.getAudioTracks().some(track=>track.readyState === 'live' && track.enabled)),
    listening:feedAsr,
    bargeArmed,
    sensitivity:bargeSensitivity,
    confirm:bargeConfirm,
    stage:bargeStage,
    bargeAt:lastProbe?.confirmed ? lastProbe.at : null,
    echoFloor,
    noiseFloor,
    probe: lastProbe
  }
}

export function setBargeSensitivity(value) {
  const next = Object.hasOwn(BARGE_PROFILES,value) ? value : 'stable'
  if (next === bargeSensitivity) return next
  cancelBargeProbe()
  bargeTurn = null
  bargeSensitivity = next
  resetBarge()
  return next
}

export function setBargeConfirm(value) {
  cancelBargeProbe()
  bargeTurn = null
  bargeConfirm = Boolean(value)
  resetBarge()
  return bargeConfirm
}

export function bargeSettings() {
  return {sensitivity:bargeSensitivity, confirm:bargeConfirm, profiles:BARGE_PROFILES}
}

export function detachAsr() {
  feedAsr = false
  asrTurn++
  asr?.postMessage({type:'reset',turn:null})
  cancelBargeProbe()
  level = 0
}

export function gate() {
  detachAsr()
}

function resetBarge() {
  bargeHits = 0
  bargePreRoll = []
  speechWindow = []
  bargeStrongFrames = 0
  bargeSpeechEnergy = []
  bargeOnsetAt = 0
  bargeLastHeardAt = 0
  bargeFirstHeardAt = 0
  bargeStage = bargeArmed ? 'watching' : 'idle'
}

function cancelBargeProbe() {
  if (bargeTurn != null) {
    asr?.postMessage({type:'reset',turn:null})
    bargeTurn = null
  }
  bargeStage = bargeArmed ? 'watching' : 'idle'
}

export function armBarge(enabled = true) {
  bargeArmed = Boolean(enabled)
  echoCoupling = 0
  echoCalibration = 0
  outputEnvelope = 0
  echoFloor = 0
  resetBarge()
}

export function listen({seed = true} = {}) {
  if (!mic || !capture || !asr) throw Error('麦克风尚未就绪')
  feedAsr = true
  bargeArmed = false
  bargeHits = 0
  bargeStage = 'listening'
  cancelBargeProbe()
  asrTurn++
  asr.postMessage({type:'reset',turn:asrTurn})
  if (seed) {
    // 只回灌已通过回声门限的打断候选帧，绝不把上一轮的 TTS 回声带进新识别流。
    for (const chunk of bargePreRoll) {
      const copy = chunk.slice()
      asr.postMessage({type:'pcm',pcm:copy,turn:asrTurn},[copy.buffer])
    }
  }
  bargePreRoll = []
}

export function finish() {
  if (feedAsr) asr?.postMessage({type:'finish',turn:asrTurn})
}

export function release() {
  detachAsr()
  bargeArmed = false
  loading?.abort()
  loading = null
  mic?.getTracks().forEach(track=>track.stop())
  capture?.port.close()
  capture?.disconnect()
  source?.disconnect()
  asr?.terminate()
  mic = capture = source = asr = inputEvent = null
  captureTurn = asrTurn = 0
  preRoll.length = 0
  bargePreRoll = []
  speechWindow = []
  bargeStrongFrames = 0
  bargeSpeechEnergy = []
  bargeOnsetAt = 0
  bargeLastHeardAt = 0
  bargeFirstHeardAt = 0
  bargeTurn = null
  bargeStage = 'idle'
  echoCoupling = echoCalibration = outputEnvelope = 0
  echoFloor = 0
  lastOutput = 0
  lastProbe = null
  noiseFloor = 0.0045
}

export function close() {
  release()
  speaker.cancel()
  context?.close().catch(()=>{})
  context = meter = null
}

function bargeCandidate(micRms, zcr, output) {
  const now = performance.now()
  const profile = BARGE_PROFILES[bargeSensitivity] || BARGE_PROFILES.stable
  const outRms = output.rms
  const outputActive = outRms > 0.006
  const playing = outputActive || (lastAudioAt && now - lastAudioAt < 420)
  if (outputActive) outputEnvelope = Math.max(outRms, outputEnvelope * 0.94)
  else outputEnvelope *= 0.8
  if (outputEnvelope < 0.006) {
    outputEnvelope = 0
    echoCoupling = 0
    echoCalibration = 0
  }
  lastOutput = outRms
  const base = Math.max(profile.minRms, noiseFloor * profile.noiseSnr)
  let threshold = base
  let residual = micRms
  if (playing && outputEnvelope >= 0.012) {
    const ratio = Math.min(1.2, micRms / Math.max(outputEnvelope, 0.02))
    if (echoCalibration < 5) {
      // 每段播放开头用约 200ms 校准本机残留回声路径；校准帧不触发打断。
      // 若用户恰好在开头说话，原始 mic/output 比值会异常高；上限避免把真实人声永久学成回声。
      if (micRms > 0.003) echoCoupling = Math.max(echoCoupling, Math.min(0.16, ratio))
      echoCalibration++
      if (echoCalibration === 5 && echoCoupling === 0) echoCoupling = 0.08
      threshold = Math.max(base, echoCoupling * outputEnvelope * 1.55 + profile.echoMargin)
      lastProbe = {micRms, zcr, outRms, threshold, echoFloor, noiseFloor, playing, candidate:false, base, coupling:echoCoupling, calibrating:true, at:now, sensitivity:bargeSensitivity}
      return false
    }
    if (micRms > 0.003 && ratio <= echoCoupling * 1.08) {
      echoCoupling = echoCoupling * 0.985 + Math.max(0.02, ratio) * 0.015
    }
    threshold = Math.max(base, echoCoupling * outputEnvelope * 1.55 + profile.echoMargin, echoFloor * 1.25 + profile.echoMargin * 0.55)
    // 以本机播放信号估计残留回声。只有高于“实际输出 + 回声余量”的新起音才能进入候选。
    residual = Math.max(0, micRms - (echoCoupling * outputEnvelope + profile.echoMargin))
    if (micRms > 0.002 && micRms <= threshold * 0.92) {
      echoFloor = echoFloor ? Math.max(micRms, echoFloor * 0.93) : micRms
    } else if (micRms < echoFloor * 1.1) {
      echoFloor = echoFloor * 0.93 + micRms * 0.07
    }
  } else {
    echoFloor *= 0.9
    if (echoFloor < 0.0008) echoFloor = 0
  }
  if (!playing && micRms < threshold * 0.8) {
    noiseFloor = Math.max(0.0025, Math.min(0.052, noiseFloor * 0.985 + Math.min(micRms, 0.025) * 0.015))
  }
  // 真人开口通常有稳定的周期性和接近人声的频谱。碰麦/轻点是一两帧宽频瞬态，不据此累计。
  const voiced = zcr >= profile.zcrMin && zcr <= 0.22
  const candidate = micRms > threshold && residual > profile.echoMargin * 0.35 && voiced
  lastProbe = {micRms, zcr, outRms, threshold, echoFloor, noiseFloor, playing, candidate, base, coupling:echoCoupling, residual, voiced, at:now, sensitivity:bargeSensitivity, centroid:output.centroid, stereoDepth:0}
  return candidate
}

function meaningfulBargeText(text) {
  const clean = String(text || '').trim()
  if (!clean) return false
  const latin = clean.match(/[A-Za-z]{2,}/g) || []
  const han = clean.match(/[\u3400-\u9fff]/g) || []
  // 单字“嗯/啊”和 ASR 偶发单字母不视为一句有效插话。
  if (/^(?:嗯+|啊+|呃+|哦+|唉+|ah+|um+|uh+|hmm+)[，。！？,.!?\s]*$/i.test(clean)) return false
  return latin.length >= 1 || han.length >= 2
}

function beginBargeProbe() {
  if (!asr) return
  bargeAttempt++
  bargeTurn = -(bargeAttempt + 1000)
  bargeStage = bargeConfirm ? 'confirming' : 'ready'
  asr.postMessage({type:'reset',turn:bargeTurn})
  // 从已通过抗回声门控的起音开始回放，保留气口但不把旧 TTS 送进复核。
  for (const chunk of bargePreRoll) {
    const copy = chunk.slice()
    asr.postMessage({type:'pcm',pcm:copy,turn:bargeTurn},[copy.buffer])
  }
  if (!bargeConfirm) confirmBarge()
}

function confirmBarge(probe) {
  if (!bargeArmed) return
  const now = performance.now()
  bargeArmed = false
  bargeHits = 0
  bargeStage = 'triggered'
  if (lastProbe) lastProbe = {
    ...lastProbe,
    candidate:true,
    confirmed:true,
    at:now,
    latencyMs:bargeFirstHeardAt ? Math.round(now - bargeFirstHeardAt) : null,
    onsetLatencyMs:bargeOnsetAt ? Math.round(now - bargeOnsetAt) : null,
    interimText:probe?.text || ''
  }
  cancelBargeProbe()
  bargeStage = 'triggered'
  speechWindow = []
  bargeStrongFrames = 0
  bargeSpeechEnergy = []
  bargeOnsetAt = 0
  inputEvent?.({
    type:'bargein',
    at:now,
    speechStartAt:bargeFirstHeardAt || null,
    onsetAt:bargeOnsetAt || null,
    probe:probe?.text || '',
    sensitivity:bargeSensitivity
  })
}

function bargeProbeMessage(data) {
  if (!bargeArmed || data.turn !== bargeTurn) return false
  if (data.type === 'partial' && meaningfulBargeText(data.text)) {
    confirmBarge(data)
  } else if (data.type === 'quiet' || data.type === 'final') {
    if (data.type === 'final' && meaningfulBargeText(data.text)) confirmBarge(data)
    else {
      asr?.postMessage({type:'reset',turn:null})
      bargeTurn = null
      bargeStage = bargeHits >= 3 ? 'watching' : 'idle'
    }
  }
  return true
}

export async function openInput(event, raw = false) {
  release()
  inputEvent = event
  rawMode = Boolean(raw)
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw Error('无法使用麦克风，请在新版浏览器的本机地址打开')
  const controller = loading = new AbortController()
  const {signal} = controller
  let timer
  const active = unlock()
  const audio = context
  const device = navigator.mediaDevices.getUserMedia({
    audio:{
      channelCount:1,
      echoCancellation:!raw,
      noiseSuppression:!raw,
      autoGainControl:!raw
    },
    video:false
  }).then(stream=>{
    if (signal.aborted) {stream.getTracks().forEach(track=>track.stop());throw abort()}
    mic = stream
    mic.getTracks()[0].onended = () => {if (!signal.aborted) inputEvent?.({type:'error',message:'麦克风已断开，请检查设备后重试'})}
    inputEvent?.({type:'permission'})
  })
  const recognition = raw ? null : new Promise((resolve,reject)=>{
    let asrModel = STATIC ? 'small' : 'large'
    try {
      const saved = localStorage.getItem('shengjian-asr-model')
      const allowed = STATIC ? ['small'] : ['small','large','strong']
      asrModel = allowed.includes(saved) ? saved : asrModel
    } catch {}
    const worker = asr = new Worker(new URL(`./asr.js?model=${asrModel}`, import.meta.url))
    let ready = false
    const fail = message => {
      if (signal.aborted) return
      if (ready) inputEvent?.({type:'error',message})
      else reject(Error(message))
    }
    worker.onerror = error => fail(error.message || '识别模块启动失败')
    worker.onmessage = ({data}) => {
      if (signal.aborted) return
      if (bargeProbeMessage(data)) return
      if (data.type === 'error') return fail(data.message)
      if (data.type === 'ready') {ready = true;resolve()}
      else if (data.turn == null || data.turn === asrTurn) inputEvent?.(data)
    }
    worker.postMessage({type:'boot'})
  })
  const timeout = new Promise((resolve,reject)=>{
    timer = setTimeout(()=>reject(Error('等待麦克风或语音模块超时，请检查权限后重试')),35000)
    signal.addEventListener('abort',()=>reject(abort()),{once:true})
  })
  try {
    await Promise.race([Promise.all([active,device,recognition,audio.audioWorklet.addModule(new URL('./capture.js', import.meta.url).href)]),timeout])
    signal.throwIfAborted()
    source = audio.createMediaStreamSource(mic)
    capture = new AudioWorkletNode(audio,'capture')
    captureTurn = ++captureTurn || 1
    capture.port.onmessage = ({data})=>{
      if (signal.aborted || data.turn !== captureTurn) return
      if (rawMode) {
        inputEvent?.({type:'pcm',pcm:data.pcm,rate:audio.sampleRate})
        return
      }
      const pcm = data.pcm
      preRoll.push(pcm.slice())
      if (preRoll.length > preRollLimit) preRoll.shift()
      if (bargeArmed) {
        const output = outputMetrics()
        const micRms = rms(pcm)
        const now = performance.now()
        const profile = BARGE_PROFILES[bargeSensitivity] || BARGE_PROFILES.stable
        let startedProbe = false
        const candidate = bargeCandidate(micRms, zeroCrossing(pcm), output)
        const expectedEcho = outputEnvelope >= 0.012 && outputEnvelope ? echoCoupling * outputEnvelope + 0.006 : 0
        speechWindow.push({pcm:pcm.slice(), residual:Math.max(0, micRms - expectedEcho)})
        if (speechWindow.length > speechWindowLimit) speechWindow.shift()
        if (candidate) {
          if (bargeHits === 0 || now - bargeLastHeardAt > 300) bargeFirstHeardAt = now
          bargeHits = Math.min(profile.onsetFrames,bargeHits + 1)
          bargeLastHeardAt = now
          bargeSpeechEnergy.push(Math.min(micRms, 0.2))
          if (bargeSpeechEnergy.length > profile.confirmFrames) bargeSpeechEnergy.shift()
          bargePreRoll.push(pcm.slice())
          if (bargePreRoll.length > bargePreRollLimit) bargePreRoll.shift()
        } else {
          // 音量自然起伏时允许短暂低能量帧，但不允许静音长期累计。
          bargeHits = Math.max(0,bargeHits - 0.45)
          if (bargeTurn == null && bargeHits > 0) {
            bargePreRoll.push(pcm.slice())
            if (bargePreRoll.length > bargePreRollLimit) bargePreRoll.shift()
          }
          if (bargeTurn == null && bargeHits === 0) bargePreRoll = []
        }
        if (bargeHits >= profile.onsetFrames && bargeTurn == null) {
          bargeOnsetAt = now
          bargeStage = 'onset'
          beginBargeProbe()
          startedProbe = true
        }
        if (!startedProbe && bargeTurn != null && (candidate || (now - bargeLastHeardAt < 180 && micRms > profile.minRms * 0.4))) {
          if (candidate) bargeStrongFrames++
          const copy = pcm.slice()
          asr?.postMessage({type:'pcm',pcm:copy,turn:bargeTurn},[copy.buffer])
          const lowEnergy = Math.min(...bargeSpeechEnergy), highEnergy = Math.max(...bargeSpeechEnergy)
          const modulation = highEnergy / Math.max(0.001, lowEnergy)
          const strongSpeech = bargeSpeechEnergy.length >= profile.confirmFrames &&
            highEnergy > profile.minRms * 4 && modulation > 1.15 && modulation < 9
          if (bargeStrongFrames >= profile.confirmFrames && strongSpeech) confirmBarge({text:''})
        } else if (bargeTurn != null && now - bargeLastHeardAt > 360) {
          cancelBargeProbe()
          bargePreRoll = []
          bargeHits = 0
          bargeStrongFrames = 0
          bargeSpeechEnergy = []
        }
        if (bargeStage === 'onset') bargeStage = 'watching'
        if (lastProbe) lastProbe = {...lastProbe, stage:bargeStage, strongFrames:bargeStrongFrames, onsetFrames:profile.onsetFrames}
      }
      if (!bargeArmed && !feedAsr && bargeStage === 'triggered') return
      if (feedAsr) {
        if (pcm.length) asr.postMessage({type:'pcm',pcm,turn:asrTurn},[pcm.buffer])
      }
    }
    source.connect(capture).connect(audio.destination)
    capture.port.postMessage({turn:captureTurn,raw:rawMode})
    if (rawMode) capture.port.postMessage({turn:captureTurn,raw:true})
  } catch (error) {
    if (signal.aborted) throw abort()
    release()
    const messages = {
      NotAllowedError:'麦克风权限被拒绝，请在浏览器及系统设置中允许后重试',
      NotFoundError:'找不到麦克风，请连接输入设备',
      NotReadableError:'麦克风被占用或不可用，请检查设备',
      SecurityError:'当前页面没有麦克风权限'
    }
    throw Error(messages[error.name] || error.message)
  } finally {clearTimeout(timer)}
}

export class Speaker {
  worker = null
  current = null
  nodes = new Set()
  cursor = 0
  generation = 0
  next = 0
  breezeAbort = null
  cancelBreeze() {
    const controller = this.breezeAbort
    if (!controller) return
    this.breezeAbort = null
    controller.abort()
    fetch('/api/breeze/cancel', {
      method:'POST',
      credentials:'same-origin',
      cache:'no-store',
      redirect:'error',
      keepalive:true
    }).catch(()=>{})
  }
  cancel() {
    this.generation++
    this.cancelBreeze()
    this.current?.fail(abort())
    this.worker?.terminate()
    this.worker = null
    this.cursor = 0
    lastAudioAt = 0
    for (const node of this.nodes) {
      try {node.stop()} catch {}
      node.disconnect()
    }
    this.nodes.clear()
  }
  play(pcm, rate = 1, sampleRate = 24000) {
    const buffer = context.createBuffer(1,pcm.length,sampleRate)
    buffer.copyToChannel(pcm,0)
    const node = context.createBufferSource()
    node.buffer = buffer
    node.playbackRate.value = Math.min(1.4, Math.max(0.55, Number(rate) || 1))
    node.connect(meter)
    const start = Math.max(context.currentTime + 0.016, this.cursor)
    this.cursor = start + buffer.duration / node.playbackRate.value
    this.nodes.add(node)
    lastAudioAt = performance.now()
    node.onended = () => {
      this.nodes.delete(node)
      node.disconnect()
      if (!this.nodes.size) lastAudioAt = performance.now()
    }
    node.start(start)
  }
  send(data,notify) {
    if (this.current) throw Error('请等上一段音频完成')
    const id = ++this.next
    return new Promise((resolve,reject)=>{
      const done = (callback,value) => {
        if (this.current?.id !== id) return
        clearTimeout(timer)
        this.current = null
        callback(value)
      }
      const fail = error => done(reject,error)
      const timer = setTimeout(()=>fail(Error('语音合成超时，请重试')),45000)
      this.current = {id,fail,rate:Math.min(1.4, Math.max(0.55, Number(data.rate) || 1))}
      this.worker.onerror = error => fail(Error(error.message || '合成引擎启动失败'))
      this.worker.onmessage = ({data})=>{
        if (this.current?.id !== id || data.id !== id) return
        if (data.type === 'error') fail(Error(data.message))
        else if (data.type === 'done') done(resolve,data.result)
        else {
          if (data.type === 'audio') this.play(data.pcm, this.current.rate)
          notify?.(data)
        }
      }
      this.worker.postMessage({...data,id})
    })
  }
  async ready(temperature,notify) {
    if (this.worker && this.temperature === temperature) return
    this.worker?.terminate()
    this.worker = new Worker(new URL('./tts.js', import.meta.url),{type:'module'})
    this.temperature = temperature
    await this.send({type:'boot',temperature},notify)
  }
  async encode(sample,temperature,notify) {
    const version = this.generation
    await this.ready(temperature,notify)
    if (version !== this.generation) throw abort()
    return this.send({type:'encode',...sample},notify)
  }
  async speakBreeze(text, voice, language, rate, notify, version) {
    const controller = new AbortController()
    this.cancelBreeze()
    this.breezeAbort = controller
    try {
      const response = await fetch('/api/breeze/tts', {
        method:'POST',
        body:JSON.stringify({text,voice}),
        headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        cache:'no-store',
        redirect:'error',
        signal:controller.signal
      })
      if (version !== this.generation) throw abort()
      if (!response.ok) {
        let message = `Breeze 本机服务失败（${response.status}）`
        try {message = (await response.json()).error || message} catch {}
        throw Error(message)
      }
      const data = await response.json()
      if (version !== this.generation) throw abort()
      const bytes = Uint8Array.from(atob(data.pcm16 || ''),char=>char.charCodeAt(0))
      const pcm16 = new Int16Array(bytes.buffer,bytes.byteOffset,Math.floor(bytes.byteLength / 2))
      const pcm = new Float32Array(pcm16.length)
      for (let index = 0; index < pcm16.length; index++) pcm[index] = pcm16[index] / 32768
      notify?.({type:'progress',stage:'breeze-audio',seconds:data.seconds,coldMs:data.coldMs,voice,language})
      this.play(pcm,rate,Number(data.sampleRate) || 24000)
    } finally {
      if (this.breezeAbort === controller) this.breezeAbort = null
    }
  }
  queue(temperature,notify,onFail,options = {}) {
    const version = this.generation
    const useBreeze = options.backend === 'breeze'
    const breezeVoices = options.breezeVoices || {}
    let chain = Promise.resolve(), failed = false
    const wait = async seconds => {
      const started = performance.now()
      while (version === this.generation && this.nodes.size && (seconds === 0 || this.cursor - context.currentTime > seconds)) {
        if (performance.now() - started > 50000) throw Error('音频播放超时，请检查输出设备')
        await new Promise(resolve=>setTimeout(resolve,35))
      }
      if (version !== this.generation) throw abort()
    }
    const catchError = error => {
      if (version !== this.generation || failed) return
      failed = true
      this.cancel()
      onFail(error)
    }
    return {
      push:(text,voice,language='zh',rate=1)=>{
        for (const part of segment(text,true)) {
          if (!/[\p{L}\p{N}]/u.test(part)) continue
          chain = chain.then(async()=>{
            if (version !== this.generation) return
            await wait(2.8)
            if (useBreeze) {
              const breezeVoice = breezeVoices[language]
              if (!breezeVoice) throw Error('没有为这种语言选择 Breeze 音色')
              await this.speakBreeze(part,breezeVoice,language,rate,notify,version)
            } else {
              await this.ready(temperature,notify)
              if (version !== this.generation) return
              await this.send({type:'speak',text:part,voice,language,rate},notify)
            }
            this.cursor += 0.095 / (Number(rate) || 1)
          }).catch(catchError)
        }
      },
      drain:()=>chain.then(()=>wait(0)).catch(catchError)
    }
  }
}
export const speaker = new Speaker()
