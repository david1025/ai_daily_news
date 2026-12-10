import { readFile, writeFile, mkdtemp, realpath, lstat } from 'node:fs/promises';
import { join, relative, resolve, isAbsolute, sep } from 'node:path';
import {createStudio} from './studio.mjs';
export const name='ai-daily-news';
export const inject=['tools','workingDirectory'];
const str={type:'string'};
const news={type:'object',required:['category','headline','summary','impact','source','url','duration','narration'],properties:{category:str,headline:str,summary:str,impact:str,source:str,url:str,duration:{type:'integer',minimum:6,maximum:60},narration:str,image:{type:'string'},cues:{type:'array',items:{type:'object',required:['start','end','text'],properties:{start:{type:'number'},end:{type:'number'},text:str},additionalProperties:false}}},additionalProperties:false};
const project={type:'object',required:['date','news'],properties:{date:{type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}$'},format:{type:'string',enum:['landscape','portrait']},subtitle:str,news:{type:'array',minItems:1,maxItems:20,items:news}},additionalProperties:false};
function validate(p){
  if(!p||!Array.isArray(p.news)||p.news.length<1||p.news.length>20||!/^\d{4}-\d{2}-\d{2}$/.test(p.date))throw Error('无效新闻项目');
  for(const n of p.news){if(!n||typeof n.headline!=='string'||!n.headline.trim()||typeof n.source!=='string'||!n.source.trim()||!/^https?:\/\//i.test(n.url||'')||!Number.isInteger(n.duration)||n.duration<6||n.duration>60)throw Error('每条新闻必须包含已核实标题、来源、URL 和 6–60 秒时长');}
  return {...p,brand:'0xAI',accent:'brand',version:1,format:p.format==='portrait'?'portrait':'landscape',subtitle:p.subtitle||'每天几分钟，了解 AI 新动态'};
}
function safeJson(value){return JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
function link(cwd,path){return '['+path.split(sep).at(-1)+']('+relative(cwd,path).split(sep).map(encodeURIComponent).join('/')+')';}
async function inputFile(cwd,path){const actual=await realpath(resolve(cwd,path)),rel=relative(cwd,actual);if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)||!(await lstat(actual)).isFile())throw Error('文件必须位于当前工作区');return actual;}
async function writeWorkbench(folder,p,audio){
  const source=await readFile(new URL('./index.html',import.meta.url),'utf8');
  const html=join(folder,'index.html');
  const audioScript=audio?'.then(()=>window.newsStudio.attachAudio('+safeJson('data:audio/wav;base64,'+(await readFile(audio)).toString('base64'))+'))':'';
  await writeFile(html,source.replace('</body>','<script>window.newsStudio.load('+safeJson(p)+')'+audioScript+'.catch(e=>document.getElementById("status").textContent=e.message);</script></body>'),'utf8');
  return html;
}
export function apply(ctx,config={}){
  const studio=createStudio(config.studioRoot?{root:config.studioRoot}:{});
  ctx.inject?.(['connection'],sub=>sub.connection.fetch.register({path:'/api/ai-daily-news.studio',methods:['POST'],requestBody:'buffered',fetch:studio.handle}));
  ctx.effect?.(()=>()=>studio.close(),'ai-daily-news: jobs');
  function register(name,description,parameters,execute){ctx.tools.register({name,description,parameters,output:{schema:{type:'object',additionalProperties:true},render:(_args,value)=>[{type:'text',text:JSON.stringify(value)}]},execute});}
  register('ai_daily_news_create','先使用当前 Agent 的联网搜索工具收集指定日期 AI 新闻，逐条核对原始来源与发布时间，去重，区分事实、传闻与观点。生成中文标题、摘要、影响、口播稿（每秒约3–4个汉字安排时长）。调用本工具创建自动填充的 HTML 新闻工作台和项目 JSON。无联网工具时告知用户，不编造新闻。如侧栏发起的请求包含 studioKey，原样传入以自动回填本期节目。',{type:'object',properties:{project,studioKey:{type:'string',pattern:'^[a-f0-9]{64}required:['project'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal));
    const p=validate(args.project),folder=await mkdtemp(join(cwd,'ai-daily-news-')),json=join(folder,'project.json'),html=join(folder,'index.html');
    await writeFile(json,JSON.stringify(p,null,2),'utf8');
    await writeWorkbench(folder,p);
    if(args.studioKey)await studio.saveAgent(args.studioKey,p);
    return {studioFilled:Boolean(args.studioKey),project:relative(cwd,json),links:[link(cwd,html),link(cwd,json)],instructions:'在正文直接提供工作台及 JSON 链接，提醒用户审核。导出 MP4 使用 ai_daily_news_render。'};
  });
  register('ai_daily_news_voice','为已审核项目自动合成口播、测量音频并调整每条新闻时长，生成精准到每个朗读分段的字幕时间轴、音频和可播放HTML。macos 使用本机 say（默认）；edge 需要安装 edge-tts 且用户明确同意在线发送口播文本。可指定音色。',{type:'object',properties:{projectPath:str,provider:{type:'string',enum:['macos','edge']},voice:str,allowNetwork:{type:'boolean',description:'仅用户明确同意使用在线TTS时设置true'}},required:['projectPath','provider'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8'))),folder=await mkdtemp(join(cwd,'ai-daily-news-voice-'));
    const {synthesizeProject}=await import('./voice.mjs');
    const result=await synthesizeProject(p,{folder,provider:args.provider,voice:args.voice,allowNetwork:args.allowNetwork===true,signal:context.signal});
    const html=await writeWorkbench(folder,result.project,result.audio);
    return {project:relative(cwd,result.json),audio:relative(cwd,result.audio),duration:result.duration,provider:result.provider,voice:result.voice,links:[link(cwd,html),link(cwd,result.json),link(cwd,result.audio)],instructions:'提供带口播预览的HTML。后续使用返回的project和audio调用 ai_daily_news_render，不要使用旧项目时间轴。'};
  });
  register('ai_daily_news_render','将已审核的项目逐帧渲染为 1080P 60fps H.264 MP4，返回视频与 SRT。需要本地 Chromium 和 FFmpeg。可选已经对齐节目时间轴的工作区音频文件；未提供则静音。',{type:'object',properties:{projectPath:str,audioPath:str},required:['projectPath'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8'))),audio=args.audioPath?await inputFile(cwd,args.audioPath):undefined;
    const folder=await mkdtemp(join(cwd,'ai-daily-news-video-')),output=join(folder,'daily-news.mp4');
    const {renderVideo}=await import('./render.mjs');
    const result=await renderVideo({project:p,output,audio,signal:context.signal});
    return {...result,links:[link(cwd,result.output),link(cwd,result.srt)],instructions:'在正文提供 MP4 和 SRT 链接。未提供音频时说明静音；字幕没有 cues 时是估算时间。'};
  });
}
}},required:['project'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal));
    const p=validate(args.project),folder=await mkdtemp(join(cwd,'ai-daily-news-')),json=join(folder,'project.json'),html=join(folder,'index.html');
    await writeFile(json,JSON.stringify(p,null,2),'utf8');
    await writeWorkbench(folder,p);
    return {project:relative(cwd,json),links:[link(cwd,html),link(cwd,json)],instructions:'在正文直接提供工作台及 JSON 链接，提醒用户审核。导出 MP4 使用 ai_daily_news_render。'};
  });
  register('ai_daily_news_voice','为已审核项目自动合成口播、测量音频并调整每条新闻时长，生成精准到每个朗读分段的字幕时间轴、音频和可播放HTML。macos 使用本机 say（默认）；edge 需要安装 edge-tts 且用户明确同意在线发送口播文本。可指定音色。',{type:'object',properties:{projectPath:str,provider:{type:'string',enum:['macos','edge']},voice:str,allowNetwork:{type:'boolean',description:'仅用户明确同意使用在线TTS时设置true'}},required:['projectPath','provider'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8'))),folder=await mkdtemp(join(cwd,'ai-daily-news-voice-'));
    const {synthesizeProject}=await import('./voice.mjs');
    const result=await synthesizeProject(p,{folder,provider:args.provider,voice:args.voice,allowNetwork:args.allowNetwork===true,signal:context.signal});
    const html=await writeWorkbench(folder,result.project,result.audio);
    return {project:relative(cwd,result.json),audio:relative(cwd,result.audio),duration:result.duration,provider:result.provider,voice:result.voice,links:[link(cwd,html),link(cwd,result.json),link(cwd,result.audio)],instructions:'提供带口播预览的HTML。后续使用返回的project和audio调用 ai_daily_news_render，不要使用旧项目时间轴。'};
  });
  register('ai_daily_news_render','将已审核的项目逐帧渲染为 1080P 60fps H.264 MP4，返回视频与 SRT。需要本地 Chromium 和 FFmpeg。可选已经对齐节目时间轴的工作区音频文件；未提供则静音。',{type:'object',properties:{projectPath:str,audioPath:str},required:['projectPath'],additionalProperties:false},async(args,context)=>{
    const cwd=await realpath(await ctx.workingDirectory.ensure(context.agent,context.signal)),path=await inputFile(cwd,args.projectPath);
    const p=validate(JSON.parse(await readFile(path,'utf8'))),audio=args.audioPath?await inputFile(cwd,args.audioPath):undefined;
    const folder=await mkdtemp(join(cwd,'ai-daily-news-video-')),output=join(folder,'daily-news.mp4');
    const {renderVideo}=await import('./render.mjs');
    const result=await renderVideo({project:p,output,audio,signal:context.signal});
    return {...result,links:[link(cwd,result.output),link(cwd,result.srt)],instructions:'在正文提供 MP4 和 SRT 链接。未提供音频时说明静音；字幕没有 cues 时是估算时间。'};
  });
}
