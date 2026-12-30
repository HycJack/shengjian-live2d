import {createHash} from 'node:crypto'
import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const option = name => {
  const index = argv.indexOf('--' + name)
  return index >= 0 ? argv[index + 1] : null
}
const base = '/shengjian-live2d/'
const project = path.resolve(here, '..')
const out = path.resolve(option('out') || (existsSync(path.join(project, 'src', 'web')) ? project : path.join(project, 'release-site')))
const source = path.resolve(option('source') || (existsSync(path.join(out, 'src', 'web')) ? path.join(out, 'src', 'web') : path.join(project, 'web')))
const assets = path.resolve(option('assets') || (existsSync(path.join(out, 'models')) ? out : source))
const clean = argv.includes('--clean')
const staticManifestKeys = ['bilingualEncoder','bilingualDecoder','bilingualJoiner','bilingualTokens','backbone','decoder','mei','wei','hao','amelia','oscar']
const codeFiles = [
  'app.js','asr-format.js','asr.js','assets.js','audio.js','avatar-stage.js','avatar.js','build-env.js',
  'capture.js','chat.js','dialogue.js','history.js','language.js','live2d-stage.js','openai-ui.js','openai.js',
  'session.js','speech.js','studio.js','sw-client.js','tts.js','tutor.js','visual.js','voices.js'
]
const styleFiles = ['room.css','avatar.css','mark.svg']
const licenseFiles = [
  'ASR_BILINGUAL.md','GeminiLive2d-MIT.txt','NeuTTS.txt','THIRD_PARTY_NOTICES.md','VOICES.md','runtime.md',
  'sherpa.txt','onnxruntime.txt','onnxruntime-notices.txt','anov.txt','NOTICES.txt'
]

if (clean) {
  if (out === project) throw Error('拒绝清理项目根目录；请在独立输出目录使用 --clean')
  await rm(out, {recursive:true, force:true})
}
await mkdir(out, {recursive:true})

function rewriteHtml(html) {
  if (html.includes('__SHENGJIAN_STATIC__')) return html
  let output = html.replace('<head>', '<head>\n  <script>globalThis.__SHENGJIAN_STATIC__=true</script>')
  output = output.replace(/\b(href|src)="(\/(?!\/)[^"]*)"/g, (_, attr, value) => `${attr}="${base}${value.slice(1)}"`)
  output = output.replace(/<option value="dsh">[\s\S]*?<\/option>/g, '')
  output = output.replace(/<label id="dshModeLabel"[^>]*>[\s\S]*?<\/label>/g, '')
  output = output.replace(/<small id="dshNote"[\s\S]*?<\/small>/g, '')
  output = output.replace('<details id="create">', '<details id="create" hidden>')
  output = output.replace(/<div class="line">NeuTTS · 音色编码器[\s\S]*?<\/div>/g, '')
  output = output.replace(/<option value="breeze">[\s\S]*?<\/option>/g, '')
  output = output.replace(/<label>Breeze 英语音色[\s\S]*?<\/label>/g, '<select id="breezeEnVoice" hidden></select>')
  output = output.replace(/<label>Breeze 中文音色[\s\S]*?<\/label>/g, '<select id="breezeZhVoice" hidden></select>')
  output = output.replace(/<select id="asrModel">[\s\S]*?<\/select>/, '<select id="asrModel"><option value="small">中英流式轻量 · 浏览器内 WASM</option></select>')
  output = output.replace(/\s*<option value="nova"[^>]*>[\s\S]*?<\/option>/g, '')
  output = output.replace(/<p class="local-note">[\s\S]*?<\/p>/,
    '<p class="local-note">公开轻量版：中英流式识别与 NeuTTS Mini 1 均在浏览器内按需加载 WASM；模型由当前静态站提供，不上传录音、不调用云端语音。本机完整版另可选更强的本机识别、Breeze 与本机 Agent。</p>')
  output = output.replace(
    '资源已随应用放在本机，首次使用时按需读入浏览器。预缓存后无需外网；文字生成仍需要本机 Ollama 运行。',
    '资源随静态站按需下载并在浏览器内使用；预缓存后可离线。文字生成需配置浏览器可直连的 OpenAI 兼容接口，或可访问的本机 Ollama。'
  )
  output = output.replace(
    '识别、合成与对话都在这台 Mac 本地完成，不上传音频。',
    '识别与合成在浏览器内完成，不上传录音；对话文字会发送到你明确选择的 OpenAI 兼容接口或本机 Ollama。'
  )
  output = output.replace(/Live2D Cubism 4 · 实际播放音频驱动口型 · 本地 NeuTTS \/ Breeze 可选/,
    'Live2D Cubism 4 · 实际播放音频驱动口型 · 浏览器内 NeuTTS Mini 1')
  output = output.replace('Zipformer · 中英双语识别（大模型）', 'Zipformer · 中英双语流式（轻量 WASM）')
  output = output.replace('NeuTTS · 中英合成（含 Amelia / Oscar）', 'NeuTTS Mini 1 · 中英合成（含 Amelia / Oscar）')
  output = output.replace(/<p>Ollama 直连与 DSH 是两条独立路径[\s\S]*?<\/p>/,
    '<p>Ollama 直连与 OpenAI 兼容是两条独立路径，不会静默降级。每次发送当前文字与最近四轮完整问答；静态页直连接口时需由服务端允许跨域 CORS。</p>')
  output = output.replace('本机 Ollama 或 DSH 回环代理', '本机 Ollama，或你明确配置的 OpenAI 兼容接口')
  return output
}

function rewriteCss(css) {
  return css.replaceAll('.nav-link[href="/"]', '.nav-link[href="/shengjian-live2d/"]')
}

async function writeText(file, text) {
  await mkdir(path.dirname(file), {recursive:true})
  await writeFile(file, text)
}

for (const name of [...codeFiles, ...styleFiles]) {
  const original = await readFile(path.join(source, name), 'utf8')
  const transformed = name.endsWith('.css') ? rewriteCss(original) : original
  await writeText(path.join(out, name), transformed)
  await writeText(path.join(out, 'src', 'web', name), transformed)
}
for (const page of ['index.html', 'avatar/index.html']) {
  const original = await readFile(path.join(source, page), 'utf8')
  const transformed = rewriteHtml(original)
  await writeText(path.join(out, page), transformed)
  await writeText(path.join(out, 'src', 'web', page), transformed)
}

const manifest = JSON.parse(await readFile(path.join(assets, 'manifest.json'), 'utf8'))
const staticManifest = {}
for (const key of staticManifestKeys) {
  if (!manifest[key]) throw Error(`manifest 缺少 ${key}`)
  staticManifest[key] = manifest[key].map(part => ({...part, url:part.url.replace(/^\/+/, '')}))
}
await writeText(path.join(out, 'manifest.json'), JSON.stringify(staticManifest, null, 2) + '\n')

const copyIfNeeded = async (from, to) => {
  if (path.resolve(from) === path.resolve(to)) return
  await cp(from, to, {recursive:true})
}
for (const part of Object.values(staticManifest).flat()) {
  const relative = part.url.replace(/^models\//, '')
  await mkdir(path.join(out, 'models'), {recursive:true})
  await copyIfNeeded(path.join(assets, 'models', relative), path.join(out, 'models', relative))
}
await copyIfNeeded(path.join(assets, 'lib'), path.join(out, 'lib'))
await mkdir(path.join(out, 'live2d', 'models'), {recursive:true})
await copyIfNeeded(path.join(assets, 'live2d', 'vendor'), path.join(out, 'live2d', 'vendor'))
await copyIfNeeded(path.join(assets, 'live2d', 'models', 'Hiyori'), path.join(out, 'live2d', 'models', 'Hiyori'))
await copyIfNeeded(path.join(assets, 'live2d', 'models', 'kei_vowels_pro'), path.join(out, 'live2d', 'models', 'kei_vowels_pro'))
await mkdir(path.join(out, 'licenses'), {recursive:true})
for (const name of licenseFiles) {
  await copyIfNeeded(path.join(assets, 'licenses', name), path.join(out, 'licenses', name))
}
await copyIfNeeded(path.join(assets, 'licenses', 'runtime'), path.join(out, 'licenses', 'runtime'))
await writeText(path.join(out, '.nojekyll'), '')

async function listFiles(dir, prefix = '') {
  const {readdir} = await import('node:fs/promises')
  const entries = await readdir(dir, {withFileTypes:true})
  const files = []
  const excludedTopLevelDirs = new Set(['src', 'docs', 'scripts', 'node_modules', '.git'])
  const excludedTopLevelFiles = new Set(['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', '.gitignore', '.DS_Store'])
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue
    if (!prefix && entry.isDirectory() && excludedTopLevelDirs.has(entry.name)) continue
    if (!prefix && excludedTopLevelFiles.has(entry.name)) continue
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...await listFiles(path.join(dir, entry.name), relative))
    else files.push(relative)
  }
  return files
}
const runtimeFiles = await listFiles(out)
const shellFiles = [
  '', 'avatar/',
  ...runtimeFiles.filter(file => {
    if (file.startsWith('models/') || file.startsWith('licenses/')) return false
    // Live2D 角色与 WASM 语音引擎按页面/语音首次使用再按需缓存，不在首页预热。
    if (file.startsWith('live2d/') || file.startsWith('lib/')) return false
    if (file === 'sw.js' || file.startsWith('src/')) return false
    if (file.endsWith('.wasm')) return false
    return true
  })
]
const versionHash = createHash('sha256')
for (const file of shellFiles) {
  versionHash.update(file)
  if (file && !file.endsWith('/')) {
    try {versionHash.update(await readFile(path.join(out, file)))} catch {}
  }
}
const version = versionHash.digest('hex').slice(0,12)
const shell = JSON.stringify(shellFiles)
const serviceWorker = `const BASE = ${JSON.stringify(base)}
const VERSION = ${JSON.stringify(version)}
const CACHE = 'shengjian-static-' + VERSION
const SHELL = ${shell}
const SHELL_SET = new Set(SHELL)
const RUNTIME_WASM = new Set(['lib/sherpa-onnx-wasm-web.wasm', 'lib/speaker.wasm'])

function scopedUrl(relative) {
  return new URL(BASE + relative, self.location.origin)
}

async function withHeaders(response, navigation) {
  const headers = new Headers(response.headers)
  headers.delete('content-encoding')
  headers.delete('content-length')
  headers.delete('transfer-encoding')
  headers.set('Cross-Origin-Resource-Policy', 'same-origin')
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  return new Response(response.body, {status:response.status, statusText:response.statusText, headers})
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await Promise.allSettled(SHELL.map(async relative => {
      const url = scopedUrl(relative)
      const response = await fetch(url, {cache:'reload'})
      if (!response.ok) throw Error(response.status + ' ' + url.pathname)
      await cache.put(url, response)
    }))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('shengjian-static-') && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return
  const relative = url.pathname.slice(BASE.length)
  const navigation = request.mode === 'navigate' || request.destination === 'document'
  if (!SHELL_SET.has(relative) && !RUNTIME_WASM.has(relative)) {
    event.respondWith((async () => {
      const cacheOnDemand = relative.startsWith('live2d/') || (relative.startsWith('lib/') && !relative.endsWith('.wasm'))
      try {
        const response = await fetch(request)
        if (cacheOnDemand && response.ok) {
          const cache = await caches.open(CACHE)
          await cache.put(scopedUrl(relative), response.clone())
        }
        return withHeaders(response, navigation)
      } catch (error) {
        const cached = await caches.match(request, {ignoreSearch:true})
        if (cached) return withHeaders(cached, navigation)
        throw error
      }
    })())
    return
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const cleanRequest = scopedUrl(relative)
    if (navigation || RUNTIME_WASM.has(relative)) {
      try {
        const response = await fetch(request)
        if (response.ok) await cache.put(cleanRequest, response.clone())
        return withHeaders(response, navigation)
      } catch (error) {
        const cached = await cache.match(cleanRequest, {ignoreSearch:true}) || await caches.match(request, {ignoreSearch:true})
        if (cached) return withHeaders(cached, navigation)
        throw error
      }
    }
    const cached = await cache.match(cleanRequest, {ignoreSearch:true})
    if (cached) return withHeaders(cached, false)
    const response = await fetch(request)
    if (response.ok) await cache.put(cleanRequest, response.clone())
    return withHeaders(response, false)
  })())
})
`
await writeText(path.join(out, 'sw.js'), serviceWorker)

const sizes = {}
for (const group of ['models','lib','live2d','licenses']) {
  const files = await listFiles(path.join(out, group))
  let bytes = 0
  for (const file of files) bytes += (await readFile(path.join(out, group, file))).length
  sizes[group] = bytes
}
sizes.shellApprox = 0
for (const file of shellFiles) {
  if (file && !file.endsWith('/')) {
    try {sizes.shellApprox += (await readFile(path.join(out, file))).length} catch {}
  }
}
console.log(JSON.stringify({out, version, shellFiles:shellFiles.length, runtimeFiles:runtimeFiles.length, sizes}, null, 2))
