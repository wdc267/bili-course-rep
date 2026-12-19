# B站课程笔记 · 浏览器侧边栏扩展

> 根据 B站 视频 AI 字幕生成笔记。非官方项目，与哔哩哔哩无关联。

![B站课程笔记](extension/store-assets/screenshot-1280x800.png)

打开 B站 视频，点扩展图标，在侧边栏里手动生成课程笔记。不需要 Node、Python、ffmpeg 或本地模型。

## 功能

- **手动生成**：只读取当前 B站 视频标签页，不轮询、不读前台窗口、不自动生成；
- **精简版**：AI 先总结，再压缩到约 500 字 / 5 章，只留结论；
- **按我的设定**：直接写一段自然语言要求（字数、章节、重点、受众）；
- **只使用标题、简介、字幕**：不读取弹幕、评论、标签；
- **无字幕时云端 ASR**：在 B站页面内下载音频，解码为 16k WAV，调用你配置的 SiliconFlow；
- **笔记格式**：Markdown / 纯文本（可直接复制），可导出 Markdown / Word；
- **课程问答**：基于当前视频字幕提问，回答会标时间点；字幕没提到的会明确说没有；
- **原文导出**：完整字幕/ASR 文字稿，Markdown / TXT / Word。

## 安装

1. 打开 Edge/Chrome 的扩展页，开启开发人员模式；
2. 「加载解压缩的扩展」→ 选择本仓库的 `extension/`；
3. 打开 B站 视频，点工具栏的「B站课程笔记」图标。

也可以下载 [打包 zip](extension/dist/bili-course-notes-0.2.0.zip) 解压后加载。

## 配置

侧边栏右上角 ⚙：

- **大模型**：默认 DeepSeek `https://api.deepseek.com/v1`，模型 `deepseek-chat`；
- **云端 ASR**：默认 SiliconFlow `https://api.siliconflow.cn/v1`，模型 `FunAudioLLM/SenseVoiceSmall`；
- 使用前需要在浏览器登录 B站；Key 只保存在本机 `chrome.storage.local`。

没有字幕的视频第一次生成时会提示填写 ASR Key。音频只在你点击后上传到你配置的 ASR 服务。

## 项目结构

- `extension/`：浏览器扩展源码、图标、vendor 依赖、zip、商店素材；
- `legacy/desktop/`：旧桌面端（v1.3.0），仅历史归档，**不再维护**；
- `LICENSE`：MIT。

> 旧桌面端仍会自动轮询前台窗口；如果你只用扩展，不需要启动它。桌面端的运行说明见 [legacy/desktop/README.md](legacy/desktop/README.md)。

## 隐私

扩展不上传数据到作者服务器，不包含广告/统计/遥测。详见 [隐私政策](extension/PRIVACY.md)。

商店上架材料与权限说明见 [extension/STORE-LISTING.md](extension/STORE-LISTING.md)。

## 开发

扩展使用本地 vendor 依赖，无构建步骤：

- `extension/bili.js`：B站 WBI 字幕、页面内音频下载；
- `extension/llm.js`：精简/自定义笔记；
- `extension/asr.js`：SiliconFlow 兼容 ASR；
- `extension/export.js`：Markdown/TXT/Word；
- `extension/sidepanel.js`：侧边栏 UI。

## 许可证

[MIT](LICENSE)。第三方许可见 [THIRD_PARTY_NOTICES.md](extension/THIRD_PARTY_NOTICES.md)。
