# B站课程笔记 · 浏览器侧边栏

一个 B站课程笔记扩展：根据B站视频AI字幕生成笔记。打开视频页，点扩展图标，在浏览器侧边栏里手动生成。

## 功能

- **手动生成**：只读取当前 B站视频标签页；不轮询、不读取前台窗口、不自动生成。
- **两种笔记模式**
  - 精简版：AI 先总结字幕，再压缩成约 500 字 / 5 章，只留结论；
  - 按我的设定：直接写一段自然语言要求（字数、章节、重点、受众都可以）。
- **只使用标题、简介、字幕**：不请求、不使用弹幕、评论、标签。
- **无字幕时云端 ASR**：下载 B站 音频 → 浏览器内解码为 16k 单声道 WAV → 分片上传到 SiliconFlow（或 OpenAI 兼容）转写，再生成笔记。
- **课程问答**：基于当前视频字幕提问，回答会标时间点；字幕没提到的会明确说没有；
- **原文导出**：完整字幕/ASR 文字稿，支持 Markdown、TXT、Word（字幕带时间戳）。
- **笔记导出**：Markdown、Word；可切换「纯文本（不带 Markdown）」，直接复制到聊天/文档。
- **B站登录**：直接使用浏览器里已登录的 B站 Cookie；播放/字幕接口需要登录态。

## 安装（Edge / Chrome）

1. 打开 edge://extensions 或 chrome://extensions；
2. 打开「开发人员模式」；
3. 点「加载解压缩的扩展」，选择本目录 extension；
4. 打开 B站视频页，点工具栏上的「B站课程笔记」图标，侧边栏会显示当前视频。

## 配置

侧边栏右上角 ⚙：

- **大模型**：默认 DeepSeek https://api.deepseek.com/v1，模型 deepseek-chat；
- **云端 ASR**：默认 SiliconFlow https://api.siliconflow.cn/v1，模型 FunAudioLLM/SenseVoiceSmall；
- Key 只保存在 chrome.storage.local（本机），不会上传到扩展作者的服务器。

如果 B站 没有字幕，第一次点「生成笔记/导出原文」时会提示填写 ASR Key；音频只会在你点击后上传。

## 行为说明

1. 打开 B站视频页，侧边栏读取标题/简介/字幕；
2. 点「生成笔记」或「导出原文」；
3. 有字幕：直接使用；无字幕：下载音频并云端识别；
4. 生成后可导出 Markdown/Word；原文可导出 Markdown/TXT/Word。

## 隐私与权限

- scripting：在 B站 页面内下载音频（避免扩展跨域被 CDN 拒绝）；
- host permissions：B站 API/字幕/音频、DeepSeek、SiliconFlow；
- 不上传音频到作者的服务器；只在无字幕且你点击生成时上传到你自己配置的 ASR 服务；
- 不读取弹幕/评论/标签，不自动生成。

## 已知限制

- B站接口非官方，登录态失效/风控时字幕或音频可能失败；请先在浏览器登录 B站；
- 长视频音频解码占内存；v1 建议 45 分钟以内；
- 云端 ASR 按你配置的服务商计费；扩展本身不包含 Key；
- 仅支持 Chromium 系（Edge/Chrome）的 side panel。

## 开发

- bili.js：B站 WBI 签名、字幕、音频下载（页面内）；
- llm.js：精简/自定义笔记；
- asr.js：SiliconFlow/OpenAI 兼容 ASR；
- export.js：Markdown/TXT/Word；
- sidepanel.js：侧边栏 UI。
- 第三方：docx、marked、DOMPurify、SparkMD5，许可见 vendor/。

## 打包

    powershell -NoProfile -Command "Compress-Archive -Path manifest.json,background.js,sidepanel.html,sidepanel.css,sidepanel.js,bili.js,llm.js,asr.js,export.js,vendor,icons,README.md -DestinationPath dist\bili-course-notes-0.2.0.zip -Force"

市场版请确认 manifest.json 不含本地开发 key（当前 key 用于固定开发 ID）。
