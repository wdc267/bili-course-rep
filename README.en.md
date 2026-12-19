# Bilibili Course Notes · Browser Side Panel

> Generates notes from Bilibili video AI subtitles. Unofficial project, not affiliated with Bilibili.

![Bilibili Course Notes](extension/store-assets/screenshot-1280x800.png)

Open a Bilibili video, click the extension icon, and generate a course note manually in the side panel. No Node, Python, ffmpeg or local model needed.

## Features

- **Manual only**: reads the current Bilibili video tab; no polling, foreground watching or automatic generation;
- **Concise**: AI summary condensed to about 500 CJK characters / 5 sections;
- **Custom**: describe requirements in one natural-language box (length, sections, focus, audience);
- **Title, description and subtitles only**: never reads danmaku, comments or tags;
- **Cloud ASR when no subtitles**: downloads audio in the Bilibili page, decodes to 16k WAV, calls your SiliconFlow;
- **Markdown or plain text**, with one-click copy; export Markdown / Word;
- **Course Q&A**: ask questions about the current video subtitles; answers include timestamps and say so when the subtitles do not cover it;
- **Raw transcript export**: Markdown / TXT / Word.

## Install

1. Open Edge/Chrome extensions and enable Developer mode;
2. Choose "Load unpacked" and select `extension/`;
3. Open a Bilibili video and click the "B站课程笔记" icon.

You can also download the [packaged zip](extension/dist/bili-course-notes-0.2.0.zip).

## Configuration

Settings (⚙) in the side panel:

- **LLM**: DeepSeek `https://api.deepseek.com/v1`, model `deepseek-chat`;
- **Cloud ASR**: SiliconFlow `https://api.siliconflow.cn/v1`, model `FunAudioLLM/SenseVoiceSmall`;
- Log in to Bilibili in the browser first; keys stay in local `chrome.storage.local`.

A SiliconFlow key is only needed when the video has no subtitles. Audio is uploaded only after you click generate, to the ASR service you configured.

## Repository layout

- `extension/`: extension source, icons, vendored dependencies, zip, store assets;
- `legacy/desktop/`: archived desktop app (v1.3.0), no longer maintained;
- `LICENSE`: MIT.

> The legacy desktop app still watches the foreground window automatically; do not start it if you only use the extension. See [legacy/desktop/README.en.md](legacy/desktop/README.en.md).

## Privacy

No author server, no ads, analytics or telemetry. See [Privacy Policy](extension/PRIVACY.md).

Store listing and permission rationale: [extension/STORE-LISTING.md](extension/STORE-LISTING.md).

## License

[MIT](LICENSE). Third-party notices: [THIRD_PARTY_NOTICES.md](extension/THIRD_PARTY_NOTICES.md).
