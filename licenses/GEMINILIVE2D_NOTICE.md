# GeminiLive2d 引用与 Live2D 资产说明

- 参考仓库：<https://github.com/kellyvv/GeminiLive2d>（读取时提交 `cb0bbf3`）。
- 借鉴内容：Cubism 4 脚本加载顺序、`PIXI.live2d.Live2DModel.from()` 用法、音频包络/频谱驱动
  `ParamMouthOpenY` 与 `ParamA/I/U/E/O` 的思路、拖拽复位、指针视线、场景切换和状态反馈。
- 直接取用的资源：`js/live2dcubismcore.min.js`、`js/live2d.min.js`（本仓库另含该仓库所用的
  `pixi.min.js`、`cubism4.min.js`）、`models/Hiyori/`、`models/kei_vowels_pro/` 及其 moc3、
  textures、physics3、pose3、motion3、motionsync3、sounds 与本地整理的口型 model3。
- 未使用该仓库的 Gemini API / Google GenAI SDK / Edge TTS / 云端密钥或上传逻辑。

上游仓库 `LICENSE` 是 MIT（Copyright 2024 kellyzxiaowei），全文在
`GeminiLive2d-MIT.txt`。需要注意：

1. Live2D Cubism Core 是 Live2D 公司的专有运行时，适用 Live2D SDK 许可；
2. Hiyori 与 kei_vowels_pro 是 Live2D 官方/示例素材，可能另受 Live2D Free Material License
   或各自单独条款约束；
3. 上游仓库没有为每个模型给出独立 MIT 许可文件，因此不能声称本仓库 MIT 覆盖这些资产。

本项目按用户明确授权直接使用这些资源制作个人口语练习数字人，并按要求部署到个人 GitHub Pages。
这不构成法律意见，也不自动赋予第三方再分发或商业使用权；后续再发布、商用或在其产品中使用时，
应由使用方核对并取得 Live2D 与各素材权利人的相应许可。

页面是真正的 Cubism 4 模型渲染（live2dcubismcore + pixi-live2d-display）。旧 Canvas 角色只在
运行时加载失败且明确标注为 fallback 时出现，不作为静态展示的假模型。
