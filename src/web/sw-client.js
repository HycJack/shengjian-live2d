import {STATIC} from './build-env.js'

export function registerAppWorker() {
  if (!('serviceWorker' in navigator)) return
  const url = new URL('./sw.js', import.meta.url).href
  const scope = new URL('./', import.meta.url).pathname
  navigator.serviceWorker.register(url, {scope}).then(async () => {
    if (!STATIC) return
    // GitHub Pages 无自定义响应头：由同源 Service Worker 给文档注入 COOP/COEP，
    // 首次加载后再刷新一次，让 NeuTTS 的 WASM 拿到 crossOriginIsolated。只重载一次，失败不循环。
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 1200)
        navigator.serviceWorker.addEventListener('controllerchange', () => {clearTimeout(timer);resolve()}, {once:true})
      })
    }
    if (!crossOriginIsolated && !sessionStorage.getItem('shengjian-coi-reload')) {
      sessionStorage.setItem('shengjian-coi-reload','1')
      location.reload()
    } else if (crossOriginIsolated) {
      sessionStorage.removeItem('shengjian-coi-reload')
    }
  }).catch(() => {})
}
