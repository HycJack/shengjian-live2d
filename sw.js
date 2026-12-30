const BASE = "/shengjian-live2d/"
const VERSION = "6e1ab8b2e0a9"
const CACHE = 'shengjian-static-' + VERSION
const SHELL = ["","avatar/",".nojekyll","app.js","asr-format.js","asr.js","assets.js","audio.js","avatar/index.html","avatar-stage.js","avatar.css","avatar.js","build-env.js","capture.js","chat.js","dialogue.js","history.js","index.html","language.js","live2d-stage.js","manifest.json","mark.svg","openai-ui.js","openai.js","room.css","session.js","speech.js","studio.js","sw-client.js","tts.js","tutor.js","visual.js","voices.js"]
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
