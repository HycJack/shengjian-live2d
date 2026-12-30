# 第三方来源与许可

本仓库同时发布程序代码和浏览器内模型。顶层 MIT `LICENSE` 只覆盖本项目原创代码，
不覆盖下列第三方资产、运行时或模型；不能把本仓库的 MIT 声明解释为所有捆绑文件均可用 MIT 再分发。

| 内容 | 位置 | 来源与许可 |
| --- | --- | --- |
| Hiyori、`kei_vowels_pro`、Cubism 4 浏览器运行时与绑定 | `live2d/` | 按用户明确要求直接取自 <https://github.com/kellyvv/GeminiLive2d>（2026-12-29 读取的提交 `cb0bbf3`）。上游 README 与 LICENSE 为 MIT，但该 MIT 不自动覆盖 Live2D Cubism Core、官方/示例角色模型、贴图、声音等；见 `licenses/GEMINILIVE2D_NOTICE.md` 与 `licenses/GeminiLive2d-MIT.txt`。 |
| 中英流式 Zipformer（small）与 sherpa-onnx WASM | `models/bilingual-*`、`lib/sherpa-onnx-*` | k2-fsa / sherpa-onnx 官方发布；模型为 Apache-2.0，许可摘要见 `licenses/ASR_BILINGUAL.md`，全文与运行时/ONNX 声明见 `licenses/sherpa.txt`、`licenses/onnxruntime*.txt`、`licenses/anov.txt`。 |
| NeuTTS Mini 1 WASM 运行时 | `lib/speaker.*` | Neuphonic NeuTTS Open License 1.1（允许研究及有限商业用途，大规模商业部署需另获许可），见 `licenses/NeuTTS.txt`、`licenses/THIRD_PARTY_NOTICES.md`、`licenses/NOTICES.txt` 与 `licenses/runtime/`。 |
| NeuTTS Mini 1 模型（backbone / decoder） | `models/backbone-*`、`models/decoder-*` | 来自公开 `ayushchinmay/neutts-voice-demo` 的量化权重分片，受 NeuTTS 许可及其中的 Qwen3-TTS Apache-2.0 部分约束，详见 `licenses/THIRD_PARTY_NOTICES.md`。 |
| 5 个内置声音编码 `mei/wei/hao/amelia/oscar` | `models/*.mtv` | 来源、录音 ID 与处理过程见 `licenses/VOICES.md`；FLEURS 录音 CC BY 4.0，Amelia/Oscar 来自 Mozilla Common Voice CC0。 |
| 本项目原创 UI、会话、OpenAI 兼容与静态构建脚本 | 根目录 JS/CSS/HTML、`src/`、`scripts/` | MIT，见顶层 `LICENSE`。 |

## 明确不包含

- 不包含 Breeze TTS 2 权重、Python Whisper / 本机强识别终审、DSH 配置或运行服务；
- 不包含 Ollama/DSH 调用的用户历史、私人文件、用户录音或音色克隆；
- 不包含任何 API Key、`.env`、日志或本地缓存；
- 不调用云端 Gemini/Edge TTS，也不向第三方上传音频。

静态站上的 `/api/dsh/*`、`/api/breeze/*`、`/api/asr/refine` 分支没有服务端实现且 UI 已关闭；
静态轻量模式不会启用它们。本机完整版独立保存在用户工作目录，不随本仓库发布。
