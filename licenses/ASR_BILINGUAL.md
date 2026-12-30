# 中英双语流式 ASR 模型来源与许可

「声间」使用以下两个 sherpa-onnx Zipformer 中英双语流式模型。二者均来自 k2-fsa / sherpa-onnx 的公开发布，许可为 **Apache License 2.0**（许可全文见 `sherpa.txt`；WASM/JS 运行时见 `anov.txt`、`onnxruntime.txt`）。本机完整版默认使用 large，公开轻量静态版只用 small；本仓库不包含 large。原中文单语 zh-14M 模型仅留在本机工作版，不随公开轻量版发布，也不再用于中英混合识别。

## 1. 本机完整版默认：双语大模型（`large`，不在公开轻量版中）

- 上游：<https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20>
- 本地文件与上游文件的 SHA-256 已逐项核对一致：
  - `web/models/large-encoder.onnx`（181,895,032 字节）← 上游 `encoder-epoch-99-avg-1.int8.onnx`（SHA-256 `8fa764187a261844f859d7143ebaa563af5d10adfece4c18a8f414c88cba2a9b`）
  - `web/models/large-decoder.onnx`（13,091,040 字节）← 上游 `decoder-epoch-99-avg-1.int8.onnx`（SHA-256 `1a70c593d71e53f023f5f55b0b4cfff5055abb786ee3992e5f63dc2e273cc4fa`）
  - `web/models/large-joiner.onnx`（3,228,404 字节）← 上游 `joiner-epoch-99-avg-1.int8.onnx`（SHA-256 `1ed689c5ed19dbaa725d9d191bb4822b5f4855a39e1ffd28cbc1f340d25b2ee0`）
  - `web/models/large-tokens.txt`（56,317 字节）← 上游 `tokens.txt`（SHA-256 `a8e0e4ec53810e433789b54a5c0134a7eaa2ffca595a6334d54c00da858841d3`）

## 2. 公开轻量版：双语小模型（`small`，本机完整版也可选）

- 上游发布包：<https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-streaming-zipformer-small-bilingual-zh-en-2023-02-16.tar.bz2>
- 本地文件：
  - `web/models/bilingual-encoder.onnx`（42,980,793 字节；SHA-256 见 `web/manifest.json`）
  - `web/models/bilingual-decoder.onnx`（13,877,276 字节）
  - `web/models/bilingual-joiner.onnx`（3,228,485 字节）
  - `web/models/bilingual-tokens.txt`（56,317 字节）
- 本地 `web/manifest.json` 记录每个文件的尺寸与 SHA-256；浏览器分片校验下载并缓存。未核对本机文件与上游 `.tar.bz2` 归档内文件的逐字节哈希（未下载完整 458 MB 归档）；来源名称与文件组合来自官方发布包。

## 说明

- 两个模型使用同一份 tokens 词表，词表包含拉丁字母子词，因此可以输出英文词而不是强行转成同音汉字。
- 识别为浏览器内 sherpa-onnx WASM 流式解码（40 ms 帧、持续低能量约 0.92 秒自动定稿、最长约 28 秒切轮）；模型与音频都不上传。
- 识别效果受合成语音、口音、语速和混合位置影响，实测局限见项目 `README.md`。
