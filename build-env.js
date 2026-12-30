// 静态轻量构建（GitHub Pages）通过 static-config.js 注入此对象；本机完整版没有它。
const config = (typeof globalThis !== 'undefined' && globalThis.__SHENGJIAN_STATIC__) || null

export const STATIC = Boolean(config)
export const STATIC_INFO = config || null
