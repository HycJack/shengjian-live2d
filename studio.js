import {icon} from './visual.js'
import * as audio from './audio.js'
import {CACHE,loadFiles,manifestUrl,speechFiles,voiceFiles} from './assets.js'
import {builtinVoices} from './voices.js'
import {STATIC} from './build-env.js'

const get = id=>document.getElementById(id)
const builtin = builtinVoices
const megabytes = bytes=>(bytes / 1e6).toFixed(1)+' MB'
export function confirmAction(title,detail) {
  const dialog = get('confirm')
  get('question').textContent = title
  get('explain').textContent = detail
  dialog.returnValue = 'no'
  return new Promise(resolve=>{
    dialog.onclose = ()=>resolve(dialog.returnValue === 'yes')
    dialog.showModal()
  })
}

if (STATIC) {
  const create = document.getElementById('create')
  if (create) create.hidden = true
  for (const button of document.querySelectorAll('[data-pack="clone"], [data-pack="strong"]')) button.hidden = true
}
function database(method,argument) {
  return new Promise((resolve,reject)=>{
    const opening = indexedDB.open('shengjian-voices',1)
    opening.onupgradeneeded = ()=>opening.result.createObjectStore('voices',{keyPath:'id'})
    opening.onerror = ()=>reject(opening.error)
    opening.onsuccess = ()=>{
      const storage = opening.result
      const transaction = storage.transaction('voices',method === 'getAll'?'readonly':'readwrite')
      const request = transaction.objectStore('voices')[method](argument)
      transaction.oncomplete = ()=>{storage.close();resolve(request.result)}
      transaction.onabort = ()=>{storage.close();reject(transaction.error)}
    }
  })
}
function validate(pcm,rate) {
  if (pcm.length < rate*5 || pcm.length > rate*8) throw Error('录音需在 5–8 秒之间，请重录')
  let clipped = 0, voiced = 0, total = 0
  const width = Math.round(rate*0.04)
  for (let offset = 0; offset < pcm.length; offset+=width) {
    let energy = 0
    for (const sample of pcm.subarray(offset,offset+width)) {
      if (Math.abs(sample) >= 0.99) clipped++
      energy += sample*sample
    }
    if (Math.sqrt(energy/width)>0.009) voiced+=width/rate
    total += energy
  }
  if (clipped / pcm.length > 0.001) throw Error('音量过大，有削波。请离麦克风远一些再录')
  if (voiced < 2.6 || Math.sqrt(total/pcm.length)<0.012) throw Error('有效语音过短或音量太低，请靠近麦克风重录')
}

export function studio({onVoice}) {
  const panel = get('panel'), select = get('voice'), parts = get('segments'), temp = get('temp')
  const record = get('record'), review = get('review'), rights = get('rights'), verified = get('verified')
  const name = get('nickname'), transcript = get('transcript'), save = get('save'), preview = get('preview')
  let list = [...builtin], mode = '', raw, recording, version=0, samplePlayer, downloading, dbError = ''
  const byId = id=>list.find(item=>item.id === id) || list[0]
  const selected = ()=>byId(select.value)
  const status = message=>get('feedback').textContent = message
  const progress = ({loaded,total,stored})=>status(`载入语音资源 · ${Math.round(loaded/total*100)}%${stored?'':' · 存储不足，仅本次使用'}`)
  function update() {
    const busy = Boolean(mode)
    record.disabled = !rights.checked || (busy && !['record','permission'].includes(mode))
    record.textContent = mode==='record'?'完成录音':mode==='permission'?'取消':'开始录音'
    rights.disabled = busy
    verified.disabled = busy || !raw
    review.disabled = !raw || (busy && mode!=='review')
    review.textContent = mode==='review'?'停止回听':'回听'
    name.disabled = transcript.disabled = busy
    save.disabled = busy || !raw || !rights.checked || !verified.checked || !name.value.trim() || !transcript.value.trim() || Boolean(dbError)
    preview.disabled = busy && mode!=='preview'
    preview.textContent = mode==='preview'?'停止试听':'开始试听'
    get('removeVoice').hidden = !selected().bytes
    get('addPart').disabled = busy || parts.childElementCount >= 5
    for (const target of panel.querySelectorAll('.part button,.part select,.part textarea,#removeVoice,#voice,#temp,#voiceTab,#localTab,[data-pack],#purge')) target.disabled = busy
    if (mode === 'download') get('purge').disabled = false
    get('purge').textContent = mode==='download'?'取消加载':'清理语音缓存'
  }
  function options(field,id) {
    field.replaceChildren(...list.map(item=>new Option(item.name,item.id)))
    field.value = byId(id).id
  }
  function choose() {
    onVoice(selected())
    const first = parts.querySelector('select')
    if (first) first.value = select.value
    try {localStorage.setItem('shengjian-voice',select.value)} catch {}
    update()
  }
  function refresh(id) {
    options(select,id)
    for (const field of parts.querySelectorAll('.timbre')) options(field,field.value)
    choose()
  }
  try {
    const savedTemperature = Number(localStorage.getItem('shengjian-temperature'))
    if (savedTemperature >= .1 && savedTemperature <= .7) {
      temp.value = String(savedTemperature)
      get('temperature').value = savedTemperature.toFixed(2)
    }
  } catch {}
  options(select,'mei')
  database('getAll').then(rows=>{
    list.push(...rows)
    let id
    try {id = localStorage.getItem('shengjian-voice')} catch {}
    refresh(id)
  }).catch(()=>{dbError='无法访问此浏览器的音色库，只能使用内置音色';update()})
  select.onchange = choose
  temp.oninput = ()=>{
    get('temperature').value = Number(temp.value).toFixed(2)
    try {localStorage.setItem('shengjian-temperature',temp.value)} catch {}
  }
  function addPart() {
    const part = document.createElement('div')
    part.className = 'part'
    part.innerHTML = `<div class="line"><select class="timbre" aria-label="段落音色"></select><select aria-label="段落语言"><option value="zh">中文</option><option value="en">英语</option></select><button class="icon" aria-label="移除段落">${icon('x')}</button></div><textarea rows="2" aria-label="试读文字" placeholder="输入一段想听的文字" maxlength="220"></textarea>`
    options(part.querySelector('select'),selected().id)
    if (!parts.children.length) {
      part.querySelector('textarea').value = '你好，很高兴听到你的声音。今天想聊点什么？'
      part.querySelector('button').hidden = true
    }
    part.querySelector('button').onclick = ()=>{part.remove();update()}
    parts.append(part)
    update()
  }
  addPart()
  get('addPart').onclick = addPart
  function stop() {
    const active = mode === 'preview' || mode === 'record' || mode === 'permission' || mode === 'review' || Boolean(samplePlayer) || Boolean(recording)
    version++
    mode = ''
    samplePlayer?.stop()
    samplePlayer = null
    clearTimeout(recording?.timer)
    recording = null
    downloading?.abort()
    downloading = null
    if (active) audio.close()
    update()
  }
  function forget() {
    raw?.pcm.fill(0)
    raw = null
    verified.checked = false
    get('duration').value = '0.0 / 8 秒'
    update()
  }
  function fail(error) {stop();status(error.message)}
  preview.onclick = async()=>{
    if (mode) {stop();status('已停止试听');return}
    const lines = Array.from(parts.children,part=>({text:part.querySelector('textarea').value.trim(),voice:byId(part.querySelector('select').value),language:part.querySelectorAll('select')[1].value}))
    if (!lines.every(line=>/[\p{L}\p{N}]/u.test(line.text))) return status('请为每一段输入试读文字')
    const id=++version
    mode = 'preview'
    update()
    status('正在准备音色…')
    try {
      await audio.unlock()
      if (version !== id) return
      const queue = audio.speaker.queue(+temp.value,data=>data.type==='audio'?status('正在播放合成语音…'):progress(data),fail)
      for (const line of lines) queue.push(line.text,line.voice,line.language)
      await queue.drain()
      if (version === id) {stop();status('试听结束')}
    } catch (error) {if (version===id) fail(error)}
  }
  function finishRecording() {
    const {chunks,length,rate}=recording
    stop()
    const pcm = new Float32Array(Math.min(length, rate*8))
    let offset = 0
    for (const chunk of chunks) {
      pcm.set(chunk.subarray(0,pcm.length-offset),offset)
      offset+=chunk.length
    }
    try {
      validate(pcm,rate)
      raw = {pcm,rate}
      status('录音已通过音量检查。请回听，按实际发音核对原文。')
      update()
    } catch (error) {pcm.fill(0);status(error.message)}
  }
  record.onclick = async()=>{
    if (mode === 'record') return finishRecording()
    if (mode === 'permission') {stop();status('已取消');return}
    if (!rights.checked || mode) return
    forget()
    recording = {chunks:[],length:0,rate:48000}
    const id = ++version
    mode = 'permission'
    status('等待麦克风授权…')
    update()
    try {
      await audio.openInput(data=>{
        if (version!==id) return
        if (data.type === 'error') return fail(Error(data.message))
        if (data.type !== 'pcm') return
        recording.chunks.push(data.pcm)
        recording.rate = data.rate
        recording.length += data.pcm.length
        const duration = recording.length / data.rate
        get('duration').value = `${duration.toFixed(1)} / 8 秒`
        if (duration >= 8) finishRecording()
      },true)
      if (version!==id) return
      mode = 'record'
      recording.timer = setTimeout(()=>fail(Error('没有收到足够的音频，请检查麦克风')),10500)
      status('录音中，请朗读原文，8 秒自动停止')
      update()
    } catch (error) {if (id===version) fail(error)}
  }
  review.onclick = async()=>{
    if (mode) {stop();status('已停止回听');return}
    const id = ++version
    mode = 'review'
    update()
    try {
      const context = new AudioContext()
      const node = context.createBufferSource()
      samplePlayer = {stop(){node.onended=null;node.disconnect();context.close()}}
      node.buffer = context.createBuffer(1,raw.pcm.length,raw.rate)
      node.buffer.copyToChannel(raw.pcm,0)
      node.connect(context.destination)
      node.onended = ()=>{if (id===version) {stop();status('请核对录音原文')}}
      node.start()
      status('正在回听录音…')
    } catch (error) {fail(error)}
  }
  rights.onchange = ()=>{if (!rights.checked) forget();update()}
  get('create').ontoggle = event=>{
    if (event.target.open) return
    if (['permission','record','review'].includes(mode)) {stop();status('已停止录制或回听')}
    if (mode!=='encoding') {forget();rights.checked=false;update()}
  }
  verified.onchange = name.oninput = update
  transcript.oninput = ()=>{verified.checked=false;update()}
  save.onclick = async()=>{
    if (save.disabled) return
    const id=++version, text=transcript.value.trim()
    mode='encoding'
    update()
    status('正在编码音色…')
    try {
      const {bytes,warnings}=await audio.speaker.encode({...raw,text},+temp.value,progress)
      if (id!==version) return
      if (warnings & 1) throw Error('有效语音不足 3 秒，请放慢语速重录')
      const entry = {id:crypto.randomUUID(),name:name.value.trim()+' · 自定义',transcript:text,bytes}
      await database('put',entry)
      list.push(entry)
      refresh(entry.id)
      if (id!==version) return
      stop();forget()
      name.value=''
      rights.checked=false
      get('create').open=false
      status(warnings?'音色已保存，存在边缘噪声或对齐警告，请试听确认':'音色已保存并选用，原始录音已清除')
    } catch (error) {if (id===version) fail(error)}
  }
  get('removeVoice').onclick = async()=>{
    const target = selected()
    if (!target.bytes || !await confirmAction('删除此音色？','本机保存的音色特征和原文将被永久删除。')) return
    try {
      await database('delete',target.id)
      list = list.filter(item=>item!==target)
      refresh('mei');status('已删除此音色')
    } catch (error) {status(error.message)}
  }
  async function capacity() {
    try {
      const [store,space,manifest] = await Promise.all([caches.open(CACHE),navigator.storage.estimate(),fetch(manifestUrl).then(response=>response.json())])
      const keys = new Set((await store.keys()).map(request=>new URL(request.url).pathname))
      const size = Object.values(manifest).flat().filter(item=>keys.has(item.url)).reduce((sum,item)=>sum+item.size,0)
      get('capacity').textContent = `已缓存模型 ${megabytes(size)} · 可用约 ${((space.quota-space.usage)/1e9).toFixed(1)} GB`
    } catch {get('capacity').textContent = '无法读取缓存容量'}
  }
  for (const button of panel.querySelectorAll('[data-pack]')) button.onclick = async()=>{
    const id=++version
    mode='download';update()
    downloading = new AbortController()
    const pack=button.dataset.pack
    const names={asr:speechFiles,tts:voiceFiles,clone:['encoder']}[pack]
    try {
      let stored = false
      if (pack !== 'clone') {
        status('正在载入语音运行时…')
        const wasm = await fetch(new URL(pack==='asr'?'./lib/sherpa-onnx-wasm-web.wasm':'./lib/speaker.wasm', import.meta.url),{signal:downloading.signal})
        if (!wasm.ok) throw Error('本机运行时不可用，请检查文件')
        await wasm.arrayBuffer()
        if (id !== version) return
      }
      await loadFiles(names,(loaded,total,ok)=>{stored=ok;if (id===version) progress({loaded,total,stored})},downloading.signal)
      if (id!==version) return
      stop();status(stored?'模型分片已校验并缓存':'缓存不可用，请检查浏览器存储空间')
    } catch (error) {if (id===version) fail(error)}
    capacity()
  }
  get('purge').onclick = async()=>{
    if (mode==='download') {stop();status('已取消，已完成的分片可复用');return}
    if (!await confirmAction('清理语音缓存？','已保存的自定义音色不受影响。下次将从本机重新载入模型。')) return
    try {
      await caches.delete(CACHE)
      await capacity()
      status('已清理浏览器中的语音模型分片')
    } catch (error) {status(error.message)}
  }
  function show(tab) {
    const voice = tab==='voice'
    get('voicePane').hidden=!voice
    get('localPane').hidden=voice
    get('voiceTab').setAttribute('aria-pressed',String(voice))
    get('localTab').setAttribute('aria-pressed',String(!voice))
    status(voice?dbError:'')
    if (!voice) capacity()
    update()
  }
  get('voiceTab').onclick=()=>show('voice')
  get('localTab').onclick=()=>show('local')
  get('exit').onclick=()=>panel.close()
  panel.onclose=()=>{
    stop();forget()
    rights.checked=false
    name.value=''
    transcript.value=transcript.defaultValue
    get('create').open=false
  }
  return {get selected(){return selected()},get temperature(){return +temp.value},open(tab){show(tab);panel.showModal()}}
}
