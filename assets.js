import {STATIC} from './build-env.js'

export const CACHE = 'shengjian-models-1'
export const asrLarge = ['largeEncoder','largeDecoder','largeJoiner','largeTokens']
export const asrSmall = ['bilingualEncoder','bilingualDecoder','bilingualJoiner','bilingualTokens']
export const speechFiles = STATIC ? asrSmall : asrLarge
export const voiceFiles = ['backbone','decoder','mei','wei','hao','amelia','oscar']
export const manifestUrl = new URL('./manifest.json', import.meta.url)

export function assetUrl(part) {
  const relative = String(part.url || '').replace(/^\/+/, '')
  return new URL('./' + relative, manifestUrl).href
}

export async function loadFiles(names, progress, signal) {
  const response = await fetch(manifestUrl, {signal})
  if (!response.ok) throw Error('缺少语音清单，请检查本机预览服务')
  const manifest = await response.json()
  const store = await caches.open(CACHE).catch(() => null)
  const sizes = names.flatMap(name => manifest[name]).reduce((sum, part) => sum + part.size, 0)
  const output = {}
  let completed = 0
  let stored = Boolean(store)
  progress?.(0, sizes, stored)
  for (const name of names) {
    const parts = manifest[name]
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.size, 0))
    let offset = 0
    for (const part of parts) {
      const url = assetUrl(part) + '?v=' + part.hash.slice(0,12)
      for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted()
        try {
          const cached = await store?.match(url).catch(() => null)
          const item = cached || await fetch(url, {signal, cache:'no-store'})
          if (!item.ok) throw Error(`HTTP ${item.status}`)
          const chunk = new Uint8Array(await item.arrayBuffer())
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', chunk))
          if (chunk.length !== part.size || Array.from(digest, value => value.toString(16).padStart(2,'0')).join('') !== part.hash) {
            await store?.delete(url)
            throw Error('分片校验失败')
          }
          bytes.set(chunk, offset)
          if (!cached && store) await store.put(url, new Response(chunk)).catch(() => { stored = false })
          break
        } catch (error) {
          if (signal?.aborted) throw signal.reason
          if (attempt === 2) throw Error(`加载 ${name} 失败：${error.message}。请检查本机文件后重试`)
          await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)))
        }
      }
      offset += part.size
      completed += part.size
      progress?.(completed, sizes, stored)
    }
    output[name] = bytes
  }
  return output
}
