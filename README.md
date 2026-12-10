# 0xAI 每日 AI 新闻
独立 HTML 编辑器 + DSH 工具插件。浏览器打开 index.html，支持 1920×1080 / 1080×1920、Logo 打字动画、60fps 目标 WebM（实时录制不保证实际帧数）。

## 真正 60fps MP4
Node.js >=20，系统 PATH 中安装 FFmpeg（含 libx264），并安装支持中文的系统字体。
```bash
npm install
npx playwright install chromium
node render.mjs project.json daily-news.mp4
# 可选已对齐整条节目时间轴的口播音轨
node render.mjs project.json daily-news.mp4 narration.wav
```
每帧以 n/60 秒的绝对时间绘制原始分辨率 Canvas，PNG 管道输入 FFmpeg；输出 H.264/yuv420p CFR 60fps，音频可选 AAC，附带 SRT。环境变量 CHROMIUM_PATH / FFMPEG_PATH 可指定已安装程序。无需显示器刷新或保持预览前台。

## DSH 插件（实验）
根目录是 dsh-ai-daily-news 插件包。按宿主的本地插件安装流程安装此 npm 包，Cordis patch 注入工具；宿主环境需提供 Node、Playwright Chromium 和 FFmpeg。依据已有 Data Agent 的 ctx.tools.register 和 ctx.workingDirectory.ensure 接口实现，尚需实际 DSH 版本验收。
- ai_daily_news_create：Agent 先用宿主可用的联网工具调查、核实新闻，再调用本工具生成包含新闻的独立 HTML 与 JSON。
- ai_daily_news_render：以工作区内 project.json 和可选音频导出 MP4/SRT。
不包含独立联网爬虫、自动定时发布或侧栏 UI。若宿主未配置搜索能力，不得编造新闻。

## 口播与字幕
大模型负责事实核对、摘要与口播文本；TTS/人工录音负责声音。每条 news.narration 是口播稿，news.duration 是场景时长。未提供 news.cues 时字幕按字符比例估算时间；可导入相对该条新闻起点的 cues（start/end 秒、text 最多24字，非重叠），由真实 TTS 时间戳或音频对齐工具生成。片头片尾各3.5秒。音频需要包含片头/片尾与场景间的对应静音；FFmpeg 只负责封装，不自动对齐或合成语音。编辑稿件或时长会清除旧 cues。自动 TTS 和 DSH 原生侧栏尚未接入。
