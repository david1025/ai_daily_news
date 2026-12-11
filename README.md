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

## 0.2.0 自动口播和原生侧栏
- macOS 本地 TTS 默认使用 Tingting（先用 `say -v '?'` 检查可用音色）；无需在线服务。
- 在线 Edge TTS 可通过 `pipx install edge-tts` 安装（或设置 EDGE_TTS_PATH），须明确同意向该在线服务发送口播文本。未验证服务可用性，不能保证免费或长期稳定。
- Agent 调用 ai_daily_news_voice，提供审核后的 projectPath 和 provider，生成 narration.wav、调整过时长的 project.json 及嵌入音频的预览 HTML。字幕按各个语音分段真实采样时长生成，非逐字强制对齐。
- 调用 ai_daily_news_render 并传入上述返回的新项目和 audio，生成有声 MP4。
- DSH 新增 AI 每日新闻侧栏。复用完整 HTML 编辑器，支持从聊天生成的项目导入、修改、保存 JSON。当前侧栏是沙箱编辑器，未直接打通聊天 Agent 调度、文件同步或原生 MP4 按钮；导出仍通过聊天工具。沙箱关闭后请使用 JSON 保存编辑结果。
- HTML 口播预览支持本地 WAV/MP3 载入。编辑项目会解除旧口播绑定，避免预览与导出错配。浏览器 WebM 仍是静音；有声视频使用 MP4 工具。

## 0.3.0 侧栏直连
侧栏「采集当日新闻」启动 DSH 新会话并预填提示词（用户发送后 Agent 才执行）；使用本期随机项目标识让 ai_daily_news_create 自动回填。返回侧栏后轮询更新。每期历史索引保存在客户端 localStorage，服务器项目数据默认保存在 ~/.0xai-daily-news/projects，可通过插件配置 studioRoot 修改。标识是项目访问凭据，不要公开分享或复用；不提供全局项目列表。侧栏可保存、生成口播、一键有声 MP4、取消任务、下载 MP4/SRT/WAV。任务在插件进程执行，离开侧栏不取消；关闭 DSH 或停用插件会中断任务，尚未实现跨进程恢复。编辑后旧音频/视频失效；服务端同一时间只允许一个语音/视频任务。CI 构建 npm tgz 安装包（依赖仍需安装 Chromium、FFmpeg 与 TTS）。当前使用已有 DSH 插件的 connection.fetch 与 uiWorkspace.startSession 接口，需真机验收。

## 0.4.0 新闻场景与素材
每条新闻支持至多4张图片、素材描述与来源。Agent 可通过宿主下载工具把有权使用的图片保存到工作区后提交 assets.path；插件不自行联网下载。支持自动、重点新闻、图集、数据对比和文字快讯，比较数据必须使用同指标同单位的真实数值。新增插件实际导入、注册、回填和素材读取测试。背景音乐及片头音效尚未接入。

## 0.5.0 声音包装与发布
编辑器支持原创打字/转场音效及用户上传的背景音乐（12MB，须有使用权）。FFmpeg 原生 MP4 自动混音，口播触发侧链压低音乐；静音 MP4 忽略所有声音。浏览器预览仍仅播放口播。每次原生导出附横竖屏PNG封面，侧栏可下载基于已保存新闻生成的微博、公众号、B站及视频号发布草稿，不自动发布。环境检测检查 Node、FFmpeg 编码器、Chromium 启动和 TTS 命令，不验证在线服务或音色。

## 0.6.0 真机反馈修复
- DSH 工具栏与工作台统一暗色风格，错误详情折叠，编辑器独立滚动；字幕独立浮层，口播与画面要点分开。
- 千问 Token Plan 原生 TTS：qwen-audio-3.0-tts-plus，默认 longanhuan_v3.6。工作台的 Key 仅存在当前页面内存及当前请求，不保存项目或传给 Agent；也可由 Host 环境变量 QWEN_TTS_API_KEY 提供。明确同意后才调用，按平台额度计费。当前仍按朗读分段测时，不宣称逐字对齐。
- 视频素材 MP4/WebM，每项最多30MB，最多4项；支持入点/出点，默认静音，片段结束保持最后一帧。Agent 通过本地 assets.path 提交有权使用的素材；离线导出先转 VP8 WebM，再逐帧定位视频。浏览器预览依赖宿主解码器，原生 MP4 导出有转码路径。
- Chromium 优先使用匹配的 Playwright 浏览器，回退已安装的 Chrome/Edge；环境设置可安装当前插件匹配版本。完整有声任务预检浏览器后再生成口播。旧项目可继续读取。实际千问 API、DSH 运行效果待真机验收。

完整有声任务在生成口播前检查 FFmpeg 编码器和浏览器；语音生成成功后先保存口播，视频渲染失败或取消时仍可直接重试已配音导出，避免重复消耗 TTS 额度。

## 0.6.1 千问鉴权修复
区分未输入、掩码、Key 类型错误和服务端鉴权失败；去除无依据的长度限制，兼容粘贴前后空白、Bearer 前缀及零宽字符。Token Plan 与按量模式分开选择，禁止自动付费回退。按量 Key 用 QWEN_PAY_API_KEY（或页面输入），仅在明确同意后调用。设置中增加一句话试听（会消耗相应额度或产生费用），不必生成整期新闻。Key 不落盘、不进入新闻数据，试听下载不携带 Bearer。真实服务需用户本地验收。

## 0.6.2 字幕与千问 TTS 修复
千问 Token Plan TTS 按官方 Token Plan 示例发送 `qwen-audio-3.0-tts-plus`、`mp3`、22050 Hz，不再传入通用 TTS 未声明的 instruction 字段；MP3 下载后交由 FFmpeg 解码为内部 PCM。HTTP 错误现在保留供应商 message/code/request_id，便于定位 400。片头/片尾信息胶囊文字改为水平和垂直居中。新闻场景字幕上移避开底栏；缺少 narration/cues 时，以 impact、summary、headline 作为字幕兜底。新增字幕实际画布可见性回归测试。

## 0.7.0 节目库、字幕安全区与自适应口播
- DSH 进入插件先展示节目库；新建节目/采集今日新闻进入编辑器，历史卡片从本机项目目录读取，按更新时间倒序，最多200条。浏览器 localStorage 仅保留未落盘草稿索引作为补充；服务器项目目录为数据源。
- 历史卡片展示日期、首条新闻标题、新闻数量、配音/成片状态；点击恢复原项目。任务仍在插件进程执行，回到节目库不取消任务。
- 字幕只依据独立 narration 或真实 TTS cues，不再将 headline、summary、impact 当字幕；过滤“我是字幕”等占位文案。字幕置于底部品牌线以上的安全区，半透明底、最多两行；片头片尾无新闻字幕。
- 新闻字段明确分为 headline（画面标题）、summary（画面事实）、impact（画面观点）、narration（独立完整口播）。Agent 必须填真实内容，不允许占位；duration 可省略，由系统根据口播字数估算，TTS 后按实际 PCM 时长自动校准。手动编辑口播时更新预估时长并清除旧字幕时间轴。

## 0.8.0 设置页与环境诊断
- 独立设置页列出 Node.js、npm、Playwright、Chromium、FFmpeg/H.264/AAC、中文字体、Python、Edge TTS、macOS say、千问 Token Plan/按量配置状态及项目目录读写权限；显示检测结果、版本、必需/可选属性和检测命令。
- 缺少 Chromium 可在页面内一键安装与当前 Playwright 版本匹配的浏览器；FFmpeg、Python、Edge TTS、Linux 中文字体等提供当前操作系统对应的安装命令和复制按钮。不会自动安装系统级软件或擅自提权。
- 设置页同时承载 TTS 服务选择、音色、临时 Key 和在线服务授权；Key 仅留在页面内存，不写入项目文件或历史记录。检测不会调用在线 TTS，不消耗额度。
- 环境诊断 API 返回完整清单；Chromium 安装期间禁止与语音/视频任务并行，安装完成后自动重新检测。

## 0.8.1 安装操作补充
- Chromium 同时提供一键安装和手动命令复制；安装结果明确显示对应 Playwright 版本。系统依赖安装后提示重启 DSH 并重新检测。


## 0.8.2 画面安全区与柔和转场
- 16:9 新闻场景统一左右 90px 安全边距；分类标签与顶部横线间距增加到 36px，主标题与标签保留 82px 的纵向节奏。
- 右侧信息卡保持 90px 右边距；来源文字与卡片底边留出 28px，来源区域限制在底部品牌线安全区以上。
- 9:16 继续使用独立的竖屏版心与 66px 侧边安全区，避免横屏调整挤压竖屏排版。
- 新闻、片头、片尾之间使用 0.82 秒缓动交叉溶解，并配合轻微水平位移；场景内容自身以 0.86 秒完成轻柔入场。无硬切、无突兀斜向遮罩。
- 增加横竖屏安全区、来源间距和转场时长的浏览器回归测试。


## 0.8.3 语音服务配置持久化
- 设置页增加「保存配置」和「删除已保存 Key」，语音服务与各服务音色偏好跨页面/重启保留。
- 千问 Token Plan 与按量 Key 分开保存到 DSH ctx.credentials 本机凭据存储（QWEN_TTS_API_KEY / QWEN_PAY_API_KEY）；页面只读取已配置状态和脱敏预览，不回读密钥明文。
- 生成口播和试听在输入框留空时自动解析已保存凭据；临时输入仍可直接试听/生成，但不会自动落盘。
- 删除操作只移除所选服务商的本机保存值；环境变量后备不受影响。在线 TTS 的文本发送授权不持久化，每次会话仍需用户明确勾选。
- API Key 不进入新闻项目 JSON、历史索引或 Agent 工具参数。

## 0.8.4 试听反馈修复
- 试听响应按 MP3/WAV 实际格式设置 MIME；无效音频明确报错。
- 试听自动尝试播放；宿主禁止自动播放时提供播放器手动播放和下载。请求中、错误、播放完成状态在语音设置卡片内显示。
- 音色字段不能填写模型名称；默认使用 longanhuan_v3.6。供应商错误脱敏；不自动切换按量接口。
