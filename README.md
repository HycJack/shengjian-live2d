# 声间 · 轻量静态版 Live2D 外教

在线入口（GitHub Pages）：

- 文字 / 语音对话：<https://hycjack.github.io/shengjian-live2d/>
- Live2D 数字人英语陪练：<https://hycjack.github.io/shengjian-live2d/avatar/>
- 源码仓库：<https://github.com/HycJack/shengjian-live2d>

本仓库是“声间”的轻量静态发布版。数字人使用真正由 Cubism 4 驱动的 Hiyori（日和）与 Kei
`kei_vowels_pro` Live2D 模型；识别为浏览器内 sherpa-onnx 中英流式 WASM（small），朗读为
浏览器内 NeuTTS Mini 1 WASM。文字生成支持用户自配的 OpenAI 兼容接口，也保留可选的本机 Ollama 直连。
**静态版没有 Breeze TTS 2、本机 Whisper 强识别、DSH 或用户音色克隆数据。**

## 页面预览

<p align="center">
  <img src="docs/screenshots/pages-avatar-desktop.png" alt="声间 Live2D 数字人桌面端" width="72%" />
  <img src="docs/screenshots/pages-avatar-mobile-portrait.png" alt="声间 Live2D 数字人手机竖屏" width="24%" />
</p>
<p align="center"><sub>Live2D 数字人页：桌面端与手机竖屏（真实 GitHub Pages 页面）</sub></p>

<p align="center">
  <img src="docs/screenshots/pages-home-desktop.png" alt="声间文字与语音对话首页" width="68%" />
  <img src="docs/screenshots/pages-avatar-mobile-landscape.png" alt="声间 Live2D 数字人手机横屏" width="30%" />
</p>
<p align="center"><sub>文字 / 语音对话首页与 Live2D 手机横屏</sub></p>

更多截图与验收记录见 [docs/QA.md](docs/QA.md) 和 [docs/screenshots/](docs/screenshots/)。

## 如何使用

1. 打开任一页面。静态站默认提供商为 **OpenAI 兼容**（也可选择 Ollama 直连）；配置前不会发出对话请求。
2. 在页面设置中填写 Base URL、模型名。API Key 可空；若填写，默认只放在当前页面内存，勾选“保存”后才写入当前浏览器 `localStorage`，可点“清除已保存的 Key”。Key 不写入 URL、源码、仓库或日志。
3. 点击“从 `/models` 拉取模型”可从兼容接口选择模型；失败时可直接手填模型名。
4. 点“开始对话/开始连续对话”后才申请麦克风。音频在浏览器内识别与合成；对话文字只发送到你明确选择的 Base URL（或本机 Ollama）。数字人嘴角/开口由实际播放的 TTS 音频包络与频谱驱动，不是模拟嘴动。
5. 手机竖屏或横屏均可使用；第一屏只加载 UI 与当前角色，Hiyori 默认加载，Kei 按选角懒加载。可选语音 WAV、ASR 和 NeuTTS 权重均按首次使用下载并缓存。

### OpenAI 兼容接口示例

Base URL 可写 `https://your-endpoint.example/v1`，也可直接粘贴完整的 `/chat/completions` 或 `/models` 地址（保留路径和 query）。静态站由浏览器直连，因此必须允许：

```text
Access-Control-Allow-Origin: https://hycjack.github.io
Access-Control-Allow-Headers: Authorization, Content-Type
Access-Control-Allow-Methods: GET, POST, OPTIONS
```

不支持经本仓库服务器转发，也不会静默回退到外部服务。请求使用 `GET /models` 与
`POST /chat/completions`（`stream: true`）。流式解析逐块 UTF-8 解码，只显示 `delta.content`，
忽略 `reasoning_content` 等思考字段，支持 `[DONE]`、非流式 JSON 回退、错误、超时与取消。
本地联调可运行：

```sh
node scripts/mock-openai.mjs            # http://127.0.0.1:4198/v1
```

需要自建反向代理时，可让代理给上游转发请求并补 CORS，但本仓库不部署密钥：

```nginx
location /v1/ {
  proxy_pass https://your-upstream.example/v1/;
  add_header Access-Control-Allow-Origin "https://hycjack.github.io" always;
  add_header Vary Origin always;
  if ($request_method = OPTIONS) {
    add_header Access-Control-Allow-Origin "https://hycjack.github.io";
    add_header Access-Control-Allow-Headers "Authorization, Content-Type";
    add_header Access-Control-Allow-Methods "GET, POST, OPTIONS";
    return 204;
  }
  proxy_pass_request_headers on;
  proxy_set_header Accept-Encoding "";
}
```

不要把真实 API Key 写进仓库、URL 或 Nginx 配置。具体说明见 [docs/OPENAI.md](docs/OPENAI.md)。

## 本机完整版对照

| 能力 | 轻量静态版（公开 Pages） | 本机完整版（未发布） |
| --- | --- | --- |
| 对话 | OpenAI 兼容直连；可选本机 Ollama 直连 | Ollama 直连、隔离 DSH、OpenAI 兼容 |
| ASR | 浏览器内 sherpa-onnx 中英双语流式 small WASM | 可选 large、strong（本机两阶段终审） |
| TTS | 浏览器内 NeuTTS Mini 1 WASM，5 个内置音色 | NeuTTS + 本机 Breeze TTS 2 + 音色克隆实验室 |
| Live2D | 真 Cubism 4：Hiyori（默认）、Kei | 同一套资产与驱动，含 70 个参数、物理与动作 |
| 中断 / 不朗读决策 | 保留同一套协议并限制在可用后端 | 保留完整规则 + 模型决策 + 本机复核 |
| 历史 | 默认关闭，可选 localStorage | 同一套隔离文字历史，仅存终稿与元数据 |
| 离线 | 首次使用后按 Cache API/SW 缓存；静态页无后端 | 本机 Node 回环服务与本地模型缓存 |

## 最小资源方案（实测）

资源包采用“首屏不加载语音模型、当前角色按需、可选引擎按需”的布局。完整数据在
[docs/RESOURCES.md](docs/RESOURCES.md)，原始 JSON 在 [docs/evidence/](docs/evidence/)。

| 项目 | 数值 |
| --- | --- |
| 完整工作版 `web/{models,lib,live2d}` | 417.6 MB 模型 + 35.2 MB WASM/JS + 35.9 MB Live2D ≈ 488.7 MB |
| 静态发布运行文件（含许可） | 185.1 MB（模型 139.1 MB、运行时 35.2 MB、Live2D 9.9 MB、许可 0.5 MB） |
| 静态 SW 首屏壳（代码 + 两页 UI） | 351 KB |
| **GitHub Pages 首屏（Chrome 实际传输，含压缩/头部）** | **文字首页 71.4 KB；数字人 4.88 MB；两次实测 2.31–2.71 s / 2.70–4.48 s** |
| 本机实测首屏（Chrome，未压缩 HTTP） | 主页页面请求约 0.20 MB；数字人页 Hiyori + 运行时约 6.1 MB；首次安装 SW 再缓存约 0.35 MB |
| 首次 ASR | 约 75.2 MB（small 权重 60.1 MB + sherpa WASM 14.9 MB + JS） |
| 首次 NeuTTS | 约 99.2 MB（backbone/decoder/5 个音色 79.0 MB + speaker WASM 20.2 MB） |
| 首屏内存（Chrome UA Memory API） | 主页约 2.8 MB；数字人加载 Hiyori 后约 56.2 MB；NeuTTS 说话中约 57.0 MB |
| Chrome 进程 RSS（包含共享页重复计数，作为上界） | blank 649 MB → Hiyori 1,120 MB → 首次 NeuTTS 说话 2,105 MB → 说话结束 1,999 MB |
| CPU（`ps` 瞬时百分比，仅本机 headless 预览） | Hiyori 待机 35.2%；首次 NeuTTS 合成峰值合计约 485%，最高单进程 451% |
| 启动 | 本机首次访问包含一次 SW 自动刷新；数字人加载完成约 3.2 s；mock OpenAI 发送到嘴型开始约 2.3 s |

说明：RSS 会把同一物理页在多个 Chrome Helper 中重复累计，不能当成系统唯一内存；CPU 为多核归一化的瞬时采样，
不是精确 core-second；本地 HTTP 没有公网延迟，不能替代真实 Pages/手机网络时延。静态站自身不含用户历史、
录音、缓存、私钥或本机服务权重。

2026-12-30 的真实 Chrome 公网验收另外确认：`https://hycjack.github.io/shengjian-live2d/` 与
`/avatar/` 均返回 200；部署后无 console/page error、无第三方请求；Hiyori 70 参数与 Kei 31 参数均为
真 Cubism、无 fallback；SW 隔离与断网刷新首页/数字人页通过。公网首屏传输测量禁用了 SW 以免把已缓存
重载误当首次下载；实际每次首次访问还会安装约 351 KB 离线壳。数值含 GitHub Pages 网络/CDN 影响，
仍不代表手机蜂窝网络。

## 语音与 Live2D 实测

- mock OpenAI SSE：`/models` 成功拉取；流式只显示正文、不泄漏思考字段；首包约 8 ms（本机 Node 测试），
  跨块 UTF-8、非流式 JSON 回退、取消、HTTP 500 错误均通过。
- 真实 Chrome（headless，启用真实 Chrome channel）静态页：DOI 隔离成功；Hiyori `loaded=true`、
  70 个 Cubism 参数、无 fallback；说话阶段 `mouth.open` 最大 1.0，播放结束回到 0。
- 浏览器内合成混合输入 `我想练英语，I want to improve my speaking，怎么说更自然？` 经真实
  AudioWorklet + 浏览器中英流式 WASM ASR 定稿为
  `我想练英语，I want to improve my speaking，怎么说更自然？`；在测试夹具加入 5 s 前导静音，
  避免页面尚在初始化 WASM 时开始播音，实测首稿约 5.8 s、定稿约 11.6 s（从点击开始计时，
  包含夹具静音、约 5.3 s 语音、尾部 1.5 s 静音与冷加载）。这是合成音测试，不是真人儿童/口音测试。
- 麦克风只在用户点击开始后申请，结束、切页与可见性变化释放音轨；没有配置 Key 不会自动发外部请求。

详细验收、截图、限制和未验证项见 [docs/QA.md](docs/QA.md)。

## 本地构建 / 许可

公开仓库根目录是可直接部署的 dist；`src/web/` 为静态源码，资源位于根目录。修改源码后在本仓库运行：

```sh
node scripts/build-static.mjs
```

本地预览需按仓库名放在 `/shengjian-live2d/` 子路径下（例如用临时 HTTP 服务映射该路径）；
`/` 与 `/avatar/` 均可直接刷新。构建脚本只允许已选中的 Hiyori/Kei 与双语 small/NeuTTS 资源。

顶层 MIT 仅覆盖原创代码，第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和
[licenses/](licenses/)。Live2D 模型/运行时、NeuTTS 权重与音色均有各自许可提醒，详见
[licenses/GEMINILIVE2D_NOTICE.md](licenses/GEMINILIVE2D_NOTICE.md)。

## 致谢与参考项目

特别感谢 [kellyvv/GeminiLive2d](https://github.com/kellyvv/GeminiLive2d)。本项目从其 README 与
前端实现中参考了 Cubism 4 脚本加载、Live2D 模型接入、音频包络/频谱口型、指针视线、拖拽复位与
场景切换的思路，并按用户要求直接使用了其 `models/` 中的 Hiyori、`kei_vowels_pro` 及相关模型资源。
本项目没有复制其 Gemini API、Google GenAI SDK、云端 TTS、密钥或上传逻辑；相关来源与许可边界见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和
[licenses/GEMINILIVE2D_NOTICE.md](licenses/GEMINILIVE2D_NOTICE.md)。

也感谢以下开源项目与社区，没有它们就没有浏览器内的真实语音与数字人体验：

- [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)：中英双语 Zipformer 流式模型、
  WASM 识别运行时与导出工具。
- [Neuphonic NeuTTS](https://github.com/neuphonic/neutts)：NeuTTS Mini 1 模型、声音编码与 WASM
  运行思路；模型与音色另有独立许可说明。
- [ONNX Runtime](https://github.com/microsoft/onnxruntime)、
  [pixi-live2d-display](https://github.com/guansss/pixi-live2d-display)、
  [PixiJS](https://github.com/pixijs/pixijs) 与
  [Live2D Cubism SDK](https://www.live2d.com/en/cubism-sdk/)：本项目依赖的推理、渲染与 Live2D
  运行时。

谢谢所有上游作者、模型拥有人、测试者与开源贡献者。若你是上游项目的作者并希望调整署名或链接，
欢迎通过仓库 Issue 联系。
