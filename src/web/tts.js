import createSpeaker from './lib/speaker.js'
import {loadFiles, voiceFiles} from './assets.js'

let engine, stock, selected, request
function progress(loaded,total,stored) {
  postMessage({type:'progress',id:request,loaded,total,stored})
}
function failure() {
  return Error(engine.UTF8ToString(engine._neutts_last_error()) || '音色或模型不匹配')
}
async function boot(temperature) {
  if (!self.crossOriginIsolated) throw Error('请通过本机预览地址打开，合成需要跨源隔离')
  const [runtime, files] = await Promise.all([createSpeaker({
    output(pcm) {
      let peak = 0
      for (let index = 0; index < pcm.length; index++) {
        const value = pcm[index] < 0 ? -pcm[index] : pcm[index]
        if (value > peak) peak = value
      }
      if (peak > 0.002) {
        const gain = peak < 0.86 ? Math.min(3,0.86/peak) : peak > 0.98 ? 0.96/peak : 1
        if (gain !== 1) for (let index = 0; index < pcm.length; index++) pcm[index] *= gain
      }
      postMessage({type:'audio', id:request, pcm}, [pcm.buffer])
    }
  }), loadFiles(voiceFiles, progress)])
  engine = runtime
  const key = new TextDecoder('latin1').decode(files.backbone.subarray(0,4096)).indexOf('settings.temp')
  const header = new DataView(files.backbone.buffer)
  if (key < 0 || header.getUint32(key+13,true) !== 12) throw Error('不支持此版音色参数')
  header.setFloat64(key + 17, Math.min(0.7,Math.max(0.1,Number(temperature) || 0.3)),true)
  for (const name of ['backbone','decoder']) engine.FS.writeFile('/'+name,files[name])
  if (engine._load_model(Math.min(4, Math.max(1,navigator.hardwareConcurrency - 2)))) throw failure()
  for (const name of ['backbone','decoder']) {
    engine.FS.unlink('/'+name)
    delete files[name]
  }
  stock = files
}
async function encode({pcm,rate,text}) {
  const {encoder} = await loadFiles(['encoder'],progress)
  engine.FS.writeFile('/encoder',encoder)
  const address = engine._malloc(pcm.byteLength)
  try {
    if (!address) throw Error('内存不足，请关闭其他页面再试')
    engine.HEAPF32.set(pcm,address/4)
    const warnings = engine.ccall('encode','number',['number','number','number','string'],[address,pcm.length,rate,text])
    if (warnings < 0) throw failure()
    const bytes = engine.FS.readFile('/encoded')
    engine.FS.unlink('/encoded')
    return {bytes,warnings}
  } finally {
    if (address) {
      engine.HEAPF32.fill(0,address/4,address/4+pcm.length)
      engine._free(address)
    }
    engine.FS.unlink('/encoder')
  }
}
function speak({voice,text,language}) {
  if (selected !== voice.id) {
    engine.FS.writeFile('/stock',voice.bytes || stock[voice.id])
    selected = null
    if (engine.ccall('set_voice','number',['string'],[voice.transcript])) throw failure()
    engine.FS.unlink('/stock')
    selected = voice.id
  }
  const result = engine.ccall('speak','number',['string','string'],[text,language])
  if (result === -1) throw Error('单句过长，请分句重试')
  if (result) throw failure()
}
onmessage = async ({data}) => {
  request = data.id
  try {
    let result
    if (data.type === 'boot') await boot(data.temperature)
    if (data.type === 'encode') result = await encode(data)
    if (data.type === 'speak') speak(data)
    postMessage({type:'done', id:request, result})
  } catch (error) {postMessage({type:'error',id:request,message:error.message})}
}
