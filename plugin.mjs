import { readFile, writeFile, mkdtemp, realpath, lstat } from 'node:fs/promises';
import { join, relative, resolve, isAbsolute, sep } from 'node:path';
import {createStudio,normalizeProject,estimateSpeechDuration,videoFilename} from './studio.mjs';
export const name='ai-daily-news';
export const inject=['tools','workingDirectory','credentials'];
const str={type:'string'};
const news={type:'object',required:['category','headline','summary','source','url','narration'],properties:{category:str,headline:str,summary:str,impact:{type:'string',description:'可选；只写有事实依据、且不重复摘要的具体影响。没有可省略或留空。'},source:str,url:str,duration:{type:'integer',minimum:6,maximum:180,description:'可省略；系统根据口播稿估算，TTS 后按真实音频时长校准'},narration:str,image:{type:'string'},layout:{type:'string',enum:['auto','feature','gallery','compare','brief']},assets:{type:'array',maxItems:4,items:{type:'object',properties:{path:str,image:str,video:str,start:{type:'number'},end:{type:'number'},description:str,source:str},additionalProperties:false}},comparison:{type:'object',properties:{label:str,unit:str,rows:{type:'array',maxItems:4,items:{type:'object',properties:{label:str,value:{type:'number'}},required:['label','value']}}},required:['label','unit','rows']},cues:{type:'array',items:{type:'object',required:['start','end','text'],properties:{start:{type:'number'},end:{type:'number'},text:str},additionalProperties:false}}},additionalProperties:false};
news.properties.shots={type:'array',minItems:2,maxItems:8,items:{type:'object',required:['headline','summary','narration'],properties:{headline:str,summary:str,impact:str,narration:str,layout:news.properties.layout,comparison:news.properties.comparison,assetIndices:{type:'array',maxItems:4,items:{type:'integer',minimum:0,maximum:3}}},additionalProperties:false}};
const project={type:'object',required:['date','news'],properties:{date:{type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}$'},format:{type:'string',enum:['landscape','portrait']},subtitle:str,news:{type:'array',minItems:1,maxItems:20,items:news}},additionalProperties:false};
function validate(p,{preserveTiming=false}={}){
  if(!p||!Array.isArray(p.news)||p.news.length<1||p.news.length>20||!/^\d{4}-\d{2}-\d{2}$/.test(p.date))throw Error('无效新闻项目');
  // DSH may deep-freeze tool arguments. Validate without mutating caller-owned data.
  const news=p.news.map((n,i)=>{const required=[['headline','画面标题'],['summary','画面核心内容'],['narration','独立口播稿'],['source','来源'],['url','原文 URL']];for(const [field,label] of required){const value=n?.[field];if(typeof value!=='string'||!value.trim()||/^(?:填写|这里填写|演示占位|来源待填写|待补充|我是字幕|请填写)/u.test(value.trim()))throw Error('第'+(i+1)+'条新闻缺少真实的'+label+'，不允许使用占位内容');}if(n.impact!==undefined&&(typeof n.impact!=='string'||/^(?:填写|这里填写|演示占位|待补充|请填写)/u.test(n.impact.trim())))throw Error('第'+(i+1)+'条新闻的影响可留空，不允许使用占位内容');if(!/^https?:\/\//i.test(n.url))throw Error('第'+(i+1)+'条新闻原文 URL 无效');
    let narration=n.narration;
    if(n.shots!==undefined&&(!Array.isArray(n.shots)||n.shots.length)){
     if(!Array.isArray(n.shots)||n.shots.length<2||n.shots.length>8)throw Error('分镜需要2–8个');
     for(const s of n.shots){for(const k of ['headline','summary','narration'])if(typeof s?.[k]!=='string'||!s[k].trim()||/^(?:填写|这里填写|演示占位|待补充|请填写|我是字幕)/u.test(s[k].trim()))throw Error('分镜需要真实标题、摘要和口播');
      if(s.assetIndices?.some(j=>!Number.isInteger(j)||j<0||j>=(n.assets?.length||(n.image?1:0))))throw Error('分镜素材索引不存在');}
     narration=n.shots.map(s=>s.narration.trim()).join('\n');
    }
    if(Array.from(narration).length>1500)throw Error('第'+(i+1)+'条新闻口播稿超过1500字');
    const duration=preserveTiming&&Number.isInteger(n.duration)&&n.duration>=6&&n.duration<=180?n.duration:estimateSpeechDuration(narration);
    const next={...n,narration,duration};if(!preserveTiming){delete next.shotStarts;if(n.shots?.length)delete next.cues;}return next;});
  return {...p,news,brand:'0xAI',accent:'brand',version:1,format:p.format==='portrait'?'portrait':'landscape',subtitle:p.subtitle||'每天几分钟，了解 AI 新动态'};
}
function safeJson(value){return JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
function link(cwd,path){return '['+path.split(sep).at(-1)+']('+relative(cwd,path).split(sep).map(encodeURIComponent).join('/')+')';}
async function inputFile(cwd,path){const actual=await realpath(resolve(cwd,path)),rel=relative(cwd,actual);if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)||!(await lstat(actual)).isFile())throw Error('文件必须位于当前工作区');return actual;}
async function materializeAssets(cwd,p){
 const copy=structuredClone(p);
 for(const n of copy.news){
  if(!Array.isArray(n.assets))continue;
  if(n.assets.length>4)throw Error('每条最多4项图片');
  for(const a of n.assets){
   if(!a.path)continue;
   const path=await inputFile(cwd,a.path),info=await lstat(path);
   if(info.size>30*1024*1024)throw Error('素材超过30MB');
   const bytes=await readFile(path);
   const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':bytes[0]===255&&bytes[1]===216?'jpeg':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'webp':/^GIF8[79]a$/.test(bytes.subarray(0,6).toString())?'gif':null;
   const video=bytes.subarray(4,8).toString()==='ftyp'?'mp4':bytes.subarray(0,4).equals(Buffer.from([26,69,223,163]))?'webm':null;
   if(video){a.video='data:video/'+video+';base64,'+bytes.toString('base64');delete a.image;}else{if(!mime||info.size>10*1024*1024)throw Error('不支持的图片/视频格式或图片超过10MB');a.image='data:image/'+mime+';base64,'+bytes.toString('base64');}delete a.path;
  }
 }
 const out=normalizeProject(copy,{publish:true});
 if(Buffer.byteLength(JSON.stringify(out))>90*1024*1024)throw Error('项目素材总量超过90MB');
 return out;
}
async function writeWorkbench(folder,p,audio){
  const source=await readFile(new URL('./index.html',import.meta.url),'utf8');
  const html=join(folder,'index.html');
  const audioScript=audio?'.then(()=>window.newsStudio.attachAudio('+safeJson('data:audio/wav;base64,'+(await readFile(audio)).toString('base64'))+'))':'';
  await writeFile(html,source.replace('</body>','<script>window.newsStudio.load('+safeJson(p)+')'+audioScript+'.catch(e=>document.getElementById("status").textContent=e.message);</script></body>'),'utf8');
  return html;
}
export function apply(ctx,config={}){
  const studio=createStudio({...(config.studioRoot?{root:config.studioRoot}:{}),credentials:ctx.credentials});
  ctx.inject?.(['connection'],sub=>sub.connection.fetch.register({path:'/api/ai-daily-news.studio',methods:['POST'],requestBody:'buffered',fetch:studio.handle}));
  ctx.effect?.(()=>()=>studio.close(),'ai-daily-news: jobs');
  function register(name,description,parameters,execute){ctx.tools.register({name,description,parameters,output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},execute});}
  register('ai_daily_news_create','先使用当前 Agent 的联网搜索工具收集指定日期 AI 新闻，逐条核对原始来源与发布时间，去重，区分事实、传闻与观点。生成中文标题、摘要、口播稿（每秒约3–4个汉字安排时长）。调用本工具创建自动填充的 HTML 新闻工作台和项目 JSON。每条新闻分别填写：headline 是视频画面大标题（简短、准确）；summary 是画面展示的核心事实（1–2句，适合快速阅读）；impact 可选，只在有事实支撑且摘要没有说清时，用一句说明谁受影响、什么会改变；没有具体影响就省略。narration 是独立、完整的中文口播稿，补充背景、事实、影响和必要解释，不能照读或复制 headline/summary/impact，也不能写“我是字幕”等占位内容。必填字段必须填写真实内容，禁止“这里填写”“演示占位”“来源待填写”。画面 summary 控制在约45–60个汉字（优先保留事实与关键数字），impact 如有约25字；长背景和解释放 narration，不要把新闻全文放上画面。口播用自然中文完整句子，英文产品名、公司名、模型版本保持原始拼写及必要空格，不在英文单词、数字小数点或版本号中间加标点；常用缩写如 AI、API、GPU 保留，已有常用中文译名可用中文，避免生硬逐字翻译。source 仅写简短媒体/机构名和日期，完整原文链接放 url。口播稿按新闻重要性决定长短，普通动态约50–90字，重要发布约100–180字，重磅专题可更长（最多1500字、180秒实际口播）。预计超过60秒或内容存在多个主题时，使用 shots 数组（2–8个有序分镜），每个填写 headline、summary、独立 narration、可选 impact/layout/comparison/assetIndices（引用本条 assets 的从0开始的索引，最多4项共享素材）；每个分镜口播完整自然、按顺序组成整条新闻，顶层 narration 也提供完整口播。无分镜时沿用普通新闻。duration 不要由模型硬编码，插件根据口播字数先估算，生成 TTS 后再按真实音频时长校准。优先寻找有权使用的官方演示 MP4/WebM 视频、官方发布图、产品截图或Logo，使用宿主已有下载工具将有权使用的图片保存到当前工作区，再通过 assets.path、description、source 提交，每条最多4张。没有素材时留空，不编造素材。真实同指标数据可使用 comparison（label、unit、rows），否则不编造数值。按新闻类型选择 layout。无联网工具时告知用户，不编造新闻。如侧栏发起的请求包含 studioKey，原样传入以自动回填本期节目。',{type:'object',properties:{project,studioKey:{type:'string',pattern:'^[a-f0-9]{64}$'}},required:['project'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal));
    const p=await materializeAssets(cwd,validate(args.project)),folder=await mkdtemp(join(cwd,'ai-daily-news-')),json=join(folder,'project.json'),html=join(folder,'index.html');
    await writeFile(json,JSON.stringify(p,null,2),'utf8');
    await writeWorkbench(folder,p);
    if(args.studioKey)await studio.saveAgent(args.studioKey,p);
    return {studioFilled:Boolean(args.studioKey),project:relative(cwd,json),links:[link(cwd,html),link(cwd,json)],instructions:'在正文直接提供工作台及 JSON 链接，提醒用户审核。导出 MP4 使用 ai_daily_news_render。'};
  });
  register('ai_daily_news_voice','为已审核项目自动合成片头、新闻、片尾口播，按完整口播句子的实际音频时长校准时间轴；超长句内部的字幕时间为估算、音频和可播放HTML。macos 使用本机 say（默认）；edge 需要安装 edge-tts 且用户明确同意在线发送口播文本。qwen 使用千问 Token Plan，读取 Host 环境变量 QWEN_TTS_API_KEY；qwen-pay 使用按量接口，读取 QWEN_PAY_API_KEY，只有用户明确选择并同意可能收费时才可调用，不自动切换。ant-ling 使用蚂蚁百灵 Ming-3.0-tts-0.5B，读取 ANT_LING_API_KEY，需明确同意在线合成及可能费用。可指定音色。',{type:'object',properties:{projectPath:str,provider:{type:'string',enum:['macos','edge','qwen','qwen-pay','ant-ling']},voice:str,allowNetwork:{type:'boolean',description:'仅用户明确同意使用在线TTS时设置true'}},required:['projectPath','provider'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8'))),folder=await mkdtemp(join(cwd,'ai-daily-news-voice-'));
    const {synthesizeProject}=await import('./voice.mjs');
    const token=args.provider==='ant-ling'&&args.allowNetwork===true&&typeof ctx.credentials?.resolve==='function'?(await ctx.credentials.resolve('ANT_LING_API_KEY'))?.value:undefined;
    const result=await synthesizeProject(p,{folder,provider:args.provider,voice:args.voice,token,allowNetwork:args.allowNetwork===true,signal:context.signal});
    const html=await writeWorkbench(folder,result.project,result.audio);
    return {project:relative(cwd,result.json),audio:relative(cwd,result.audio),duration:result.duration,provider:result.provider,voice:result.voice,links:[link(cwd,html),link(cwd,result.json),link(cwd,result.audio)],instructions:'提供带口播预览的HTML。后续使用返回的project和audio调用 ai_daily_news_render，不要使用旧项目时间轴。'};
  });
  register('ai_daily_news_render','将已审核的项目逐帧渲染为 1080P 60fps H.264 MP4，返回视频与 SRT。需要本地 Chromium 和 FFmpeg。可选已经对齐节目时间轴的工作区音频文件；未提供则静音。',{type:'object',properties:{projectPath:str,audioPath:str},required:['projectPath'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8')),{preserveTiming:true}),audio=args.audioPath?await inputFile(cwd,args.audioPath):undefined;
    const folder=await mkdtemp(join(cwd,'ai-daily-news-video-')),output=join(folder,videoFilename(p));
    const {renderVideo}=await import('./render.mjs');
    const result=await renderVideo({project:p,output,audio,signal:context.signal});
    return {...result,links:[link(cwd,result.output),link(cwd,result.srt),...Object.values(result.covers||{}).map(path=>link(cwd,path))],instructions:'在正文提供 MP4 和 SRT 链接。未提供口播时说明没有口播；若开启背景音乐或音效则仍有音轨；字幕没有 cues 时是估算时间。'};
  });
}
