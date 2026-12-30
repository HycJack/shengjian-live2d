# OpenAI 兼容接口配置

## 字段

- **Base URL**：必须为 `https://`，或 `http://localhost` / `http://127.0.0.1` / `[::1]` 本地联调。
  地址不能带用户名/密码；路径与 query 会保留。可直接填 `.../v1`、`.../chat/completions` 或 `.../models`。
- **API Key**：可留空。默认只保留在当前页面内存；勾选“在当前浏览器保存”后才写入同源
  `localStorage`（`shengjian-openai-config`），可随时点清除。Key 不写入 URL、页面源码、仓库、
  服务端缓存或本仓库任何日志。
- **模型名**：可手填，或调用 `GET /models` 拉取后从下拉框选择；列表失败不会阻止手填。

## 请求行为

- 模型列表：`GET <models>`，带 `Accept: application/json`；仅当用户提供了 Key 才带
  `Authorization: Bearer <key>`，不被写入 URL。
- 对话：`POST <chat>`，`stream:true`，正文发送到用户填写的 Base URL。流式读取器用
  `TextDecoder({stream:true})` 处理跨块 UTF-8，解析 `data:`、`[DONE]`、`delta.content`；
  忽略 `reasoning_content` / `reasoning` / `thinking` 之类的思考字段。
- 非流式回退：若返回 `application/json`，按 `choices[0].message.content` 提取；空响应、
  非法 JSON、超时（首包 20 s、增量 45 s、整体上限 120 s）、HTTP 401/403/404/429/500、
  流内错误均明确提示并保留已有文字/取消能力。
- 朗读决策：每个普通问答前发一次短的非流式请求，要求模型返回严格的 `SPEAK` 或 `NO_REPLY`；
  `no_reply` 时不生成回答、不调用 TTS。规则只在“别说了/别回复我”等明确高置信命令时介入，
  模糊语句交回模型，不静默降级。
- 三通道隔离：Ollama 直连、OpenAI 兼容与 DSH（只在完整版）互不静默回退。静态版没有 DSH
  服务，也没有把对话发送到本仓库服务器的代理端点。

## CORS 与隐私

浏览器从 `https://hycjack.github.io` 直连远端接口，远端必须对 `OPTIONS` 预检和实际请求返回
正确的 CORS 头。推荐用 HTTPS；若用户自建反向代理，只暴露正常的 `/v1/` 路径，禁止任意 URL
转发的开放 SSRF 代理。可在出口侧限制上游域名/路径和请求体大小，并避免日志记录 `Authorization`。

页面的“音频只在浏览器处理”承诺保持不变：不会向 OpenAI 接口发送麦克风音频，只会按用户配置发送
对话文字；识别与 NeuTTS 合成均在浏览器内完成。需要把语音也上传的接口不属于本静态版承诺范围。

## 本地联调

```sh
node scripts/mock-openai.mjs
# Base URL: http://127.0.0.1:4198/v1
# 模型名: mock-gpt（或点击 /models 拉取）
```

Mock 服务仅绑定 `127.0.0.1:4198`，支持模型列表、SSE 跨字节 UTF-8、思考字段忽略、
非流式回退（Base URL 加 `?mode=json`）、取消和故障测试，不记录 Key 明文到日志。
