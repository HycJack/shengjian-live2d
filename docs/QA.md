# 验收记录

日期：2026-12-30；环境：macOS 本机、真实 Google Chrome（Playwright `channel: chrome` headless）、
本地 `http://127.0.0.1:4199/shengjian-live2d/` 预览与 `http://127.0.0.1:4187/` 完整版。
静态预览模拟 GitHub Pages 子路径，**不等于**公网手机实测。

## 静态版

脚本：`scripts/static-pages.test.mjs`、`scripts/static-asr.test.mjs`；样例日志与截图在
`docs/evidence/` 与 `docs/screenshots/`。

- Service Worker 首次安装后 `crossOriginIsolated=true`；自动刷新只发生一次，无循环；WASM Worker
  响应也由 SW 注入 COOP/COEP/CORP 后正常启动（这是修复的关键点）。
- Hiyori 真模型加载：`isCubism=true`、`loaded=true`、`falls back=false`、parameterCount=70、
`modelUrl=.../live2d/models/Hiyori/Hiyori.model3.json`。
- mock OpenAI：从 `/models` 拉取 `mock-gpt`/`mock-tutor`；手填和选择均可；API Key 只进入
  Authorization header，未进入 URL/localStorage（保存关闭时），日志无 Key；SSE 思考字段不出现在页面。
- 静态文字聊天回复完整显示；进入说话阶段后 `mouth.open` 最大 1.0、播放后回到 0；音色与台词
  来自真实 NeuTTS 输出和真实音频分析，不使用程序化假嘴型。
- 桌面 1440×1000、手机竖屏 390×844、横屏 844×390 截图均在 `docs/screenshots/`；竖/横 `scrollWidth`
  分别等于 390/844，画布无横向溢出。
- 合成混说（macOS `say` + 16 kHz WAV 注入 fake microphone）：
  `我想练英语，I want to improve my speaking，怎么说更自然？` → 定稿
  `我想练英语，I want to improve my speaking，怎么说更自然？`。测试夹具加入 5 s 前导静音，
  让 WASM 初始化不会吞掉开头；首稿约 5.8 s、定稿约 11.6 s（从点击开始计时，包含夹具静音、
  约 5.3 s 语音、1.5 s 尾静音与冷加载）。没有外部请求，麦克风结束后状态回到“未开启”。
  这是单条合成样本；没有宣称真人/儿童准确率。公开仓库不附带该 WAV，复测时用
  `MIXED_ASR_WAV=<16 kHz 含前导静音的混说样本> node scripts/static-asr.test.mjs`。

## 完整版回归

- 4187 根页与 `/avatar/` HTTP 200，COOP/COEP 隔离生效；
- 根页后端选项为 Ollama、DSH、OpenAI 兼容，OpenAI 面板、`/models` 拉取与流式回复实测通过；
- 数字人页保留 Breeze/NeuTTS、三档 ASR（large/small/strong）、Nova 禁用提示、Kei 与 Hiyori；
- 真实本机 Ollama `gemma4:e4b-mlx` `/api/tags` 与一次浏览器流式问答成功（关闭朗读以免影响测试）。
  修改后的 CSP 允许主文档 HTTPS/本机回环直连，但不放开 Worker 外网；
- 未改动 DSH、Breeze、强 ASR 实现；上一轮已有的 DSH 2.0.1-rc.3、Breeze 与强识别验收不因此重新宣称，
  本次只回归它们在页面/配置中仍存在；真实 DSH 多轮和 Breeze 合成未在本轮重新跑。

## 证据与限制

- `docs/evidence/static-pages.result.json`、`static-asr.result.json`、`resource-benchmark.json`、
  `memory-rss.json`、`cpu-sample.json`、`resource-audit.json`。
- 公开静态站使用用户指定的 GeminiLive2d Hiyori/Kei 与浏览器内 WASM 模型；没有复制云端 Gemini/Edge TTS。
- 真实 GitHub Pages 部署后复验（`scripts` 之外的本地 QA 脚本 `qa/pages-live.test.mjs`，原始记录
  `docs/evidence/pages-live.result.json`）：两个 HTTPS URL 均 200；Chrome 实测 Hiyori 70 参数、
  Kei 31 参数，`isCubism=true`、`fallback=false`；首屏网络传输为首页 71.4 KB / 2.31–2.71 s、
  数字人 4.88 MB / 2.70–4.48 s（两次真实 Chrome 公网实测，禁用 SW 的独立 Context，避免把缓存重载当首次下载）；无 console/page
  error、无第三方请求；390×844、844×390 无横向溢出；SW 生效后 `crossOriginIsolated=true`，
  断网重载首页与数字人页均成功。截图见 `docs/screenshots/pages-*.png`。
- GitHub Pages 上没有用户真实 OpenAI 兼容 Key/端点，因此未从公网页面发送真实对外对话；
  HTTPS 静态页还会阻止直连 `http://127.0.0.1` mock。带 Key 的 `/models`、SSE 跨块、思考字段隐藏、
  取消、错误和非流式回退已在本机静态预览的真实 Chrome 验证；页面上线后只验证了配置 UI 与不自动请求。
