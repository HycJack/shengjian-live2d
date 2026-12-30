# 资源审计与最小占用方案

## 方法与结论

审计脚本统计磁盘文件真实字节（不使用 `du` 的分配块大小）；浏览器基准用真实 Chrome
（Playwright `channel: chrome`）在 `127.0.0.1` 本机预览，分别统计页面 CDP 传输、
`performance.measureUserAgentSpecificMemory()`、`ps` RSS/CPU。完整 JSON 见 `docs/evidence/`。

最小资源路由：

1. 首页只加载 UI 代码；Live2D 模型不在首页下载。
2. 数字人页默认只加载当前 Hiyori；Kei 选中时才下载；Nova 不包含。
3. Service Worker 首屏壳只预缓存 33 个 UI/代码文件（351,527 字节）；Live2D、ASR、NeuTTS
   全部按首次使用缓存，不把 185 MB 资源放在首次页面加载。
4. 语音资源采用分片 SHA-256 校验 + Cache API，同一浏览器二次使用直接命中。
5. 静态站不发布 Breeze 2、Whisper/强识别、DSH、本地模型缓存、用户克隆音色或历史。

## 磁盘审计（2026-12-30，单位 MB，1 MB = 1,000,000 bytes）

| 分组 | 完整工作版 `web/` | 静态发布根目录 | 说明 |
| --- | ---: | ---: | --- |
| 模型权重 | 417.59 | 139.14 | 全量含 large、strong/终审、旧 zh14m、NeuTTS encoder；静态仅 bilingual small + backbone/decoder/5 voices |
| WASM/JS 运行时 | 35.25 | 35.25 | sherpa 14.87 MB + speaker 20.15 MB + JS 0.23 MB；本身是必要的浏览器内最小运行时 |
| Live2D | 35.92 | 9.91 | 全量含 Nova（上游缺贴图）与额外声音；静态仅 Hiyori + Kei 及 vendor |
| 许可/通知 | 0.49 | 0.48 | 静态去掉 Breeze/强识别研究声明，保留实际随包模型与运行时声明 |
| 原创代码（HTML/JS/CSS/JSON/SVG） | 0.35 | 约 0.35 | 两页共享会话/历史/音频/OpenAI 模块 |
| 合计 | **489.59** | **185.14** | 静态减少约 62.2% 磁盘字节 |

`docs/evidence/resource-audit.json` 保存原始逐组统计。静态首屏壳：33 个文件，总计 351,527 bytes。

## 本机 Chrome 实测

| 场景 | 页面/CDP 字节（未压缩） | 说明 |
| --- | ---: | --- |
| 完整版首页 | 212,547 | 仅 UI/JS/CSS；未请求语音或 Live2D |
| 完整版数字人页 | 6,144,166 | 含 Hiyori、Live2D 运行时、UI；未请求语音权重 |
| 静态首页 | 196,465 | UI/JS/CSS；首次安装 SW 会再缓存 351 KB 壳，不含 Live2D/语音 |
| 静态数字人页 | 6,116,338 | 含 Hiyori、vendor、UI；未请求语音权重 |
| 静态首次 ASR 增量 | 约 75,159,000 | 60.14 MB small 权重 + 14.87 MB sherpa WASM + JS；可仅点击开始语音时加载 |
| 静态首次 TTS 增量 | 约 99,207,000 | 79.0 MB NeuTTS 模型/5 音色 + 20.15 MB speaker WASM + JS；按需加载 |

CDP 的页面 Session 不会把独立 Service Worker 安装请求计入，因此静态首次访问总传输还要加上
351 KB 壳；首次语音再加对应 WASM/模型。GitHub Pages 会对文本做 HTTP 压缩，文件名/延迟也会随网络变化；
未在本文中用本地 HTTP 数字冒充公网实测。

### GitHub Pages 公网实测（真实 Chrome）

2026-12-30 在 `https://hycjack.github.io/shengjian-live2d/` 测得；另开禁用 SW 的 Context 捕获首次
网络资源，避免把浏览器缓存重载算成下载。数值来自 `PerformanceNavigationTiming` 与
`PerformanceResourceTiming.transferSize`（含 Pages 压缩后的响应体与头部，受 CDN 与本机网络影响）：

| 公网页面 | 首次网络传输 | 请求数 | DOMContentLoaded / load |
| --- | ---: | ---: | --- |
| 文字首页 | 71,397 bytes（两次 71,395–71,397） | 19 | 2.71 s / 2.71 s（两次 2.31–2.71 s） |
| 数字人页（含 Hiyori、vendor、UI） | 4,880,144 bytes（两次差 11 bytes） | 39 | 4.48 s / 4.48 s（两次 2.70–4.48 s） |

SW 启用并已缓存后的重载，本机测试 Context 中首页约 0.14 s、数字人约 0.89 s；页面
`measureUserAgentSpecificMemory()` 分别为 2.80 MB 与 56.43 MB。公网页面无 console/page error、
无第三方请求；390×844 与 844×390 无横向溢出；断网重载后两个页面仍可进入，数字人 Hiyori 保持
真 Cubism 加载。`docs/evidence/pages-live.result.json` 保存原始结果。

## 内存 / CPU / 启动

- 静态主页 `measureUserAgentSpecificMemory`：约 2.77 MB；Hiyori 加载后约 56.16 MB；
  NeuTTS 开始说话时约 57.01 MB。该 API 覆盖页面与同源资源归属，但不是操作系统完整进程 RSS。
- Chrome 全部同 profile Helper 的 RSS 合计（会重复计算共享页，只作上界）：blank 649 MB、
  Hiyori 后 1,120 MB、首次 NeuTTS 合成中 2,105 MB、播放结束约 1,999 MB。
  首次 NeuTTS 的 WASM 权重载入与推理是主要额外内存来源，AudioContext/Live2D 为次。
- `ps %cpu` 瞬时采样（多核归一化百分比，不是 CPU 秒）：Hiyori 待机约 35%；首次 NeuTTS 合成
  峰值合计约 485%，最高单进程 451%；这不是长期均值。
- 首屏启动（本地 Chrome，包含等待最终状态）：完整版首页约 1.4 s、数字人约 2.0 s；
  静态首页/数字人约 3.2 s（首次访问有 Service Worker 安装与一次自动刷新）。
- 首次 mock OpenAI 发出到嘴型开始：本地静态约 2.3 s，前提是 NeuTTS 资源已缓存或本机命中；
  首次冷下载 99 MB 在公网设备上会更慢。
- 静态混合 ASR 冷加载：测试夹具含 5 s 前导静音、约 5.3 s 混说语音和 1.5 s 尾静音；
  从点击开始到首稿约 5.8 s、到定稿约 11.6 s（其中仍含首屏/WASM 初始化）。
  只代表本机合成音与 Chrome，不代表手机/儿童真实语料。

## 未测量 / 限制

- 未在真实 iPhone/Android 蜂窝网络测量首字、功耗、发热与内存；RSS/CPU 为桌面本机 headless 样本。
- GitHub Pages 压缩后的真实 Transfer Size、HTTP/2 连接数与 CDN 缓存需上线后用 Chrome DevTools 复核。
- 语音仍需要下载约 174 MB（ASR + NeuTTS）在首次完整使用前完成；运行 NeuTTS 的 WASM 内存/CPU 是
  轻量静态版的主要成本，当前没有更小的浏览器内中英文替代模型可保持同样真实能力。
