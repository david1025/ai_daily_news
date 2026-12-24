import {publicationText} from './publish.mjs';
import {mkdir,readFile,writeFile,rename,stat,rm,readdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const keyPattern=/^[a-f0-9]{64}$/;
const allowed=new Set(['project.json','narration.wav','daily-news.mp4','daily-news.srt','cover-landscape.png','cover-portrait.png','publish.md']);
const text=(v,max)=>typeof v==='string'?Array.from(v.trim()).slice(0,max).join(''):'';
export function estimateSpeechDuration(value){const s=String(value||'').trim();const han=(s.match(/\p{Script=Han}/gu)||[]).length;const latin=(s.match(/[A-Za-z0-9]+/g)||[]).reduce((n,w)=>n+Math.max(1,w.length*.55),0);const punctuation=(s.match(/[，。！？；、,.!?;:]/g)||[]).length;return Math.max(6,Math.min(180,Math.ceil((han+latin+punctuation*.2)/3.8+1.5)));}
const fields={category:20,headline:64,summary:120,impact:65,source:55,url:1000,narration:1500};
function visualFields(n){
 const clean=(v,m)=>typeof v==='string'?Array.from(v.trim()).slice(0,m).join(''):'';
 const valid=v=>typeof v==='string'&&v.length<=14000000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
 const video=v=>typeof v==='string'&&v.length<=42000000&&/^data:video\/(?:mp4|webm);base64,[A-Za-z0-9+/=]+$/.test(v);
 const assets=Array.isArray(n.assets)?n.assets.slice(0,4).filter(x=>x&&(valid(x.image)||video(x.video))).map(x=>({...(video(x.video)?{video:x.video,start:Math.max(0,Math.min(3600,Number(x.start)||0)),end:Number.isFinite(x.end)&&x.end>0?Math.min(3600,x.end):null}:{image:x.image}),description:clean(x.description,80),source:clean(x.source,500)})):[];
 const q=n.comparison;const rows=Array.isArray(q?.rows)?q.rows.slice(0,4).filter(x=>x&&typeof x.value==='number'&&Number.isFinite(x.value)&&x.value>=0&&x.value<=1e12&&clean(x.label,35)).map(x=>({label:clean(x.label,35),value:x.value})):[];
 return {layout:['auto','feature','gallery','compare','brief'].includes(n.layout)?n.layout:'auto',assets,comparison:rows.length>=2&&clean(q.label,40)&&clean(q.unit,20)?{label:clean(q.label,40),unit:clean(q.unit,20),rows}:null};
}

 // Each shot references the story's shared assets; narration is derived from the ordered shots.
function normalizeShots(raw,assetCount){
 if(!Array.isArray(raw)||!raw.length)return [];
 if(raw.length<2||raw.length>8)throw Error('分镜需要2–8个');
 const shots=raw.map(s=>{
  if(!s||typeof s!=='object')throw Error('无效分镜');
  const headline=shotText(s.headline,64),summary=shotText(s.summary,120),narration=shotText(s.narration,1500);
  if(!headline||!summary||!narration)throw Error('每个分镜需要标题、摘要和口播');
  const visual=visualFields(s);
  const assetIndices=Array.isArray(s.assetIndices)?[...new Set(s.assetIndices.filter(i=>Number.isInteger(i)&&i>=0&&i<assetCount))]:[];
  return {headline,summary,impact:shotText(s.impact,65),narration,layout:visual.layout,comparison:visual.comparison,assetIndices};
 });
 if(Array.from(shotNarration(shots)).length>1500)throw Error('分镜口播合计超过1500字');
 return shots;
}
function shotText(v,max){return typeof v==='string'?Array.from(v.trim()).slice(0,max).join(''):'';}
function shotNarration(shots){return shots.map(s=>s.narration).join('\n');}
function validShotStarts(starts,count,duration){return Array.isArray(starts)&&starts.length===count&&starts[0]===0&&starts.every((v,i)=>Number.isFinite(v)&&v>=0&&v<duration&&(!i||v>starts[i-1]));}
export function shotBoundaries(n){
 if(!n.shots?.length)return [0,n.duration];
 if(validShotStarts(n.shotStarts,n.shots.length,n.duration))return [...n.shotStarts,n.duration];
 const weights=n.shots.map(s=>Math.max(1,estimateSpeechDuration(s.narration)-1.5)),sum=weights.reduce((a,b)=>a+b,0);
 let at=0;return [0,...weights.map((w,i)=>i===weights.length-1?n.duration:(at+=n.duration*w/sum))];
}

function audioSettings(raw){
 const q=raw?.sound||{},m=q.music;
 const music=typeof m==='string'&&m.length<=17000000&&/^data:audio\/(?:mpeg|wav|mp4|aac|ogg|webm|flac);base64,[A-Za-z0-9+/=]+$/.test(m)?m:'';
 return {effects:q.effects!==false,musicEnabled:q.musicEnabled!==false,preset:['morning','calm','pulse'].includes(q.preset)?q.preset:'morning',music,volume:typeof q.volume==='number'&&Number.isFinite(q.volume)?Math.max(0,Math.min(.35,q.volume)):.28,musicName:music&&typeof q.musicName==='string'?Array.from(q.musicName).slice(0,100).join(''):''};
}
function sameProgram(a,b){
 const {sound:_oldSound,...oldProgram}=a;
 const {sound:_newSound,...newProgram}=b;
 return isDeepStrictEqual(oldProgram,newProgram);
}
function normalizeBookends(raw){
 const out={};
 for(const kind of ['intro','outro']){
  const scene=raw?.bookends?.[kind];
  if(!scene||!Number.isInteger(scene.duration)||scene.duration<4||scene.duration>60||!Array.isArray(scene.cues)||!scene.cues.length||scene.cues.length>100)continue;
  const cues=scene.cues.filter(q=>q&&Number.isFinite(q.start)&&Number.isFinite(q.end)&&q.start>=0&&q.end>q.start&&q.end<=scene.duration&&typeof q.text==='string'&&q.text.trim()&&Array.from(q.text).length<=48).map(q=>({start:q.start,end:q.end,text:q.text})).sort((a,b)=>a.start-b.start);
  if(cues.length===scene.cues.length&&cues.every((q,i)=>!i||q.start>=cues[i-1].end))out[kind]={duration:scene.duration,cues};
 }
 // Absence preserves the legacy 3.5-second silent bookends and old WAV alignment.
 return Object.keys(out).length?{bookends:out}:{};
}
export function videoFilename(project,when=new Date(),extension='mp4'){
 const date=/^\d{4}-\d{2}-\d{2}$/.test(project?.date||'')?project.date:'undated';
 const format=project?.format==='portrait'?'9x16':'16x9';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(when).map(p=>[p.type,p.value]));
 return `0xAI-daily-news_${date}_${format}_${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}.${extension==='webm'?'webm':'mp4'}`;
}
export function normalizeProject(raw,{publish=false}={}){
  if(!raw||!Array.isArray(raw.news)||raw.news.length<1||raw.news.length>20||!/^\d{4}-\d{2}-\d{2}$/.test(raw.date||''))throw Error('需要有效日期与1–20条新闻');
  const news=raw.news.map((n,i)=>{
    if(!n||typeof n!=='object')throw Error('无效新闻');
    const a={};for(const [k,max] of Object.entries(fields))a[k]=text(n[k],max);
    a.headline=a.headline||'未填写标题';
    Object.assign(a,visualFields(n));
    const shots=normalizeShots(n.shots,a.assets.length||(typeof n.image==='string'&&/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(n.image)?1:0));
    if(shots.length){a.shots=shots;a.narration=shotNarration(shots);}
    a.duration=Number.isFinite(Number(n.duration))&&Number(n.duration)>0?Math.max(6,Math.min(180,Math.round(Number(n.duration)))):estimateSpeechDuration(a.narration);
    a.cues=Array.isArray(n.cues)&&n.cues.length<=1500?n.cues.filter(q=>q&&Number.isFinite(q.start)&&Number.isFinite(q.end)&&q.start>=0&&q.end>q.start&&q.end<=a.duration&&typeof q.text==='string'&&Array.from(q.text).length<=48).map(q=>({start:q.start,end:q.end,text:q.text})).sort((a,b)=>a.start-b.start):[];
    a.image=typeof n.image==='string'&&n.image.length<=14000000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(n.image)?n.image:'';
    if(shots.length&&validShotStarts(n.shotStarts,shots.length,a.duration))a.shotStarts=[...n.shotStarts];
    if(publish&&(!a.source||!/^https?:\/\//i.test(a.url)||a.headline==='未填写标题'))throw Error('第'+(i+1)+'条新闻必须填写来源、原文URL和标题');
    return a;
  });
  return {version:1,brand:text(raw.brand,24)||'0xAI',date:raw.date,format:raw.format==='portrait'?'portrait':'landscape',accent:['brand','mint','blue','amber'].includes(raw.accent)?raw.accent:'brand',subtitle:text(raw.subtitle,50),sound:audioSettings(raw),...normalizeBookends(raw),news};
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
async function atomic(path,data){const tmp=path+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(data),'utf8');await rename(tmp,path);}finally{await rm(tmp,{force:true});}}
export function createStudio({root=join(homedir(),'.0xai-daily-news','projects'),voice,render,credentials}={}){
  const jobs=new Map(),locks=new Set();let closing=false;
  const folder=key=>{if(!keyPattern.test(key||''))throw Error('无效项目标识');return join(root,key);};
  async function read(key){try{return JSON.parse(await readFile(join(folder(key),'state.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
  const statePath=key=>join(folder(key),'state.json');
  async function listProjects(){let entries;try{entries=await readdir(root,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return [];throw e;}const rows=[];for(const entry of entries){if(!entry.isDirectory()||!keyPattern.test(entry.name))continue;try{const state=await read(entry.name);if(!state?.project)continue;const p=state.project;rows.push({key:entry.name,date:p.date,title:p.news?.[0]?.headline||'每日 AI 新闻',newsCount:p.news?.length||0,updated:state.updated||'',hasAudio:Boolean(state.voice),hasVideo:Boolean(state.video),job:publicJob(jobs.get(entry.name))});}catch{}}return rows.sort((a,b)=>String(b.updated).localeCompare(String(a.updated))).slice(0,200);}
  async function save(key,raw,{expected,agent=false}={}){
    const dir=folder(key);if(locks.has(key)||jobs.get(key)?.status==='running')throw Error('该项目正在处理，请稍后');
    locks.add(key);
    try{
      const old=await read(key);
      if(agent&&old)throw Error('项目已经存在，Agent 不可覆盖');
      if(!agent&&expected!==(old?.revision??0))throw Error('项目已更新，请先刷新');
      const project=normalizeProject(raw,{publish:agent});
      if(old&&isDeepStrictEqual(old.project,project))return old;
      // The WAV is pre-mix narration. Only background music and transition
      // settings can change without invalidating the narration/timeline.
      const voice=old?.voice&&sameProgram(old.project,project)?old.voice:null;
      const state={revision:(old?.revision??0)+1,project,voice,video:null,updated:new Date().toISOString()};
      await mkdir(dir,{recursive:true,mode:0o700});await atomic(statePath(key),state);return state;
    }finally{locks.delete(key);}
  }
  function safeState(state){return state&&{revision:state.revision,project:state.project,hasAudio:!!state.voice,hasVideo:!!state.video,updated:state.updated};}
  const publicJob=j=>j&&{id:j.id,status:j.status,phase:j.phase,completed:j.completed,total:j.total,error:j.error};
  const credentialRefs={qwen:'QWEN_TTS_API_KEY','qwen-pay':'QWEN_PAY_API_KEY','ant-ling':'ANT_LING_API_KEY'};
  async function ttsCredentialStatus(){
    const describe=async ref=>{
      if(typeof credentials?.describe!=='function')return {configured:false,source:'',masked:'',writable:false};
      const info=await credentials.describe(ref);
      return {configured:info?.configured===true,source:typeof info?.source==='string'?info.source:'',masked:typeof info?.masked==='string'?info.masked:'',writable:info?.writable===true};
    };
    const [plan,pay,antLing]=await Promise.all([describe(credentialRefs.qwen),describe(credentialRefs['qwen-pay']),describe(credentialRefs['ant-ling'])]);
    return {plan,pay,antLing};
  }
  async function resolveTtsToken(provider,supplied){
    const mode=provider==='qwen-pay'?'pay':'plan',ref=credentialRefs[provider];
    let value=typeof supplied==='string'&&supplied.trim()?supplied:undefined;
    if(!value&&typeof credentials?.resolve==='function'){
      const stored=await credentials.resolve(ref);
      value=stored?.value;
    }
    if(provider==='ant-ling'){const {validateAntLingToken}=await import('./ant-ling-tts.mjs');return validateAntLingToken(value);}
    const {validateQwenToken}=await import('./qwen-tts.mjs');
    return validateQwenToken(value,mode);
  }
  async function start(key,body){
    if(closing||locks.has(key)||[...jobs.values()].some(j=>j.status==='running'))throw Error('已有任务运行，请等待或取消');
    locks.add(key);
    try{
      const state=await read(key);if(!state||body.revision!==state.revision)throw Error('先保存或刷新项目');
      normalizeProject(state.project,{publish:true});
      if(!['voice','render','full'].includes(body.kind))throw Error('未知任务');
      if(body.kind!=='render'&&!['macos','edge','qwen','qwen-pay','ant-ling'].includes(body.provider))throw Error('请选择语音服务');
      if(body.kind!=='render'&&body.provider!=='macos'&&body.allowNetwork!==true)throw Error('请明确授权在线语音服务');
      let ttsToken;if(body.kind!=='render'&&['qwen','qwen-pay','ant-ling'].includes(body.provider))ttsToken=await resolveTtsToken(body.provider,body.token);
      if(body.kind==='render'&&!state.voice&&body.silent!==true)throw Error('未生成口播，请先生成或明确选择静音');
      if([...jobs.values()].some(j=>j.status==='running'))throw Error('已有任务运行，请稍后');
      const job={id:randomUUID(),status:'running',phase:'prepare',completed:0,total:1,controller:new AbortController()};
      jobs.set(key,job);
      void (async()=>{
        const dir=join(folder(key),job.id);
        let next=state,voiceSaved=false;
        try{
          await mkdir(dir,{recursive:true,mode:0o700});
          if(body.kind==='full'&&!render){const {launchBrowser}=await import('./browser.mjs');const {checkEncoder}=await import('./environment.mjs');await checkEncoder();const browser=await launchBrowser();await browser.close();}
          if(body.kind!=='render'){
            job.phase='voice';job.completed=0;job.total=state.project.news.length+2;
            const synth=voice??(await import('./voice.mjs')).synthesizeProject;
            const result=await synth(state.project,{folder:dir,provider:body.provider,voice:body.voice,token:ttsToken,allowNetwork:body.allowNetwork===true,signal:job.controller.signal,onProgress:p=>{job.completed=p.completed;job.total=p.total;}});
            next={...state,revision:state.revision+1,project:normalizeProject(result.project),voice:job.id,video:null,updated:new Date().toISOString()};
            if(job.controller.signal.aborted)throw Error('任务已取消');
            await atomic(statePath(key),next);voiceSaved=true;
          }
          if(job.controller.signal.aborted)throw Error('任务已取消');
          if(body.kind!=='voice'){
            job.phase='render';job.completed=0;job.total=1;
            const run=render??(await import('./render.mjs')).renderVideo;
            await run({project:next.project,output:join(dir,'daily-news.mp4'),audio:next.voice&&body.silent!==true?join(folder(key),next.voice,'narration.wav'):undefined,silent:body.silent===true,signal:job.controller.signal,onProgress:p=>{job.completed=p.frame;job.total=p.frames;}});
            next={...next,video:job.id,updated:new Date().toISOString()};
          }
          if(job.controller.signal.aborted)throw Error('任务已取消');
          await atomic(statePath(key),next);job.status='succeeded';job.phase='done';job.completed=job.total;
        }catch(e){job.status=job.controller.signal.aborted?'cancelled':'failed';job.error=String(e?.message||e).slice(0,1800)+(voiceSaved?'；口播已保存，可使用「导出已配音 MP4」重试。':'');if(!voiceSaved)await rm(dir,{recursive:true,force:true}).catch(()=>{});else for(const name of ['daily-news.mp4','daily-news.srt','cover-landscape.png','cover-portrait.png'])await rm(join(dir,name),{force:true}).catch(()=>{});}
      })();
      return publicJob(job);
    }finally{locks.delete(key);}
  }
  async function download(key,name){
    if(!allowed.has(name))throw Error('未知文件类型');
    const state=await read(key);if(!state)throw Error('项目不存在');
    if(name==='project.json')return new Response(JSON.stringify(state.project,null,2),{headers:{'content-type':'application/json','cache-control':'no-store','content-disposition':'attachment; filename="project.json"'}});
    if(name==='publish.md')return new Response(publicationText(normalizeProject(state.project,{publish:true})),{headers:{'content-type':'text/markdown; charset=utf-8','cache-control':'no-store','content-disposition':'attachment; filename="publish.md"'}});
    const id=name==='narration.wav'?state.voice:state.video;
    if(!id||!/^[a-f0-9-]{36}$/.test(id))throw Error('尚未生成该文件');
    const path=join(folder(key),id,name),info=await stat(path);
    const filename=name==='daily-news.mp4'?videoFilename(state.project,info.mtime):name;
    const type=name.endsWith('.mp4')?'video/mp4':name.endsWith('.wav')?'audio/wav':name.endsWith('.png')?'image/png':'application/x-subrip';
    return new Response(Readable.toWeb(createReadStream(path)),{headers:{'content-type':type,'content-length':String(info.size),'cache-control':'no-store','content-disposition':'attachment; filename="'+filename+'"'}});
  }
  async function handle(request){
    try{
      if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'仅支持JSON POST'},405);
      const raw=await request.text();if(raw.length>100*1024*1024)throw Error('请求超过100MB');
      const b=JSON.parse(raw);
      if(b.action==='list')return json({projects:await listProjects()});
      if(b.action==='ttsSettingsRead')return json({credentials:await ttsCredentialStatus()});
      if(b.action==='ttsSettingsSave'){
        if(!['qwen','qwen-pay','ant-ling','macos','edge'].includes(b.provider))throw Error('未知语音服务');
        const raw=typeof b.token==='string'?b.token:'';
        if(raw.trim()){
          if(!['qwen','qwen-pay','ant-ling'].includes(b.provider))throw Error('当前语音服务不需要 API Key');
          if(typeof credentials?.set!=='function')throw Error('当前 DSH Host 未提供凭据存储服务');
          const token=await resolveTtsToken(b.provider,raw);
          await credentials.set(credentialRefs[b.provider],token);
        }
        return json({credentials:await ttsCredentialStatus()});
      }
      if(b.action==='ttsSettingsDelete'){
        if(!['qwen','qwen-pay','ant-ling'].includes(b.provider))throw Error('请选择对应在线语音服务后再删除密钥');
        if(typeof credentials?.unset!=='function')throw Error('当前 DSH Host 未提供凭据存储服务');
        await credentials.unset(credentialRefs[b.provider]);
        return json({credentials:await ttsCredentialStatus()});
      }
      if(b.action==='qwenPreview'||b.action==='ttsPreview'){
        if(b.allowNetwork!==true||!['qwen','qwen-pay','ant-ling'].includes(b.provider))throw Error('请明确同意所选服务的在线语音合成');
        if(b.provider==='ant-ling'){
          const {antLingSpeech}=await import('./ant-ling-tts.mjs');
          const token=await resolveTtsToken(b.provider,b.token);
          const bytes=await antLingSpeech('大家好，这里是零叉 AI，每日人工智能新闻。',{token,voice:b.voice,signal:request.signal});
          return new Response(bytes,{headers:{'content-type':'audio/wav','content-length':String(bytes.length),'cache-control':'no-store'}});
        }
        const {qwenSpeech,qwenVoice,speechMime}=await import('./qwen-tts.mjs');
        const voice=qwenVoice(b.voice);
        const token=await resolveTtsToken(b.provider,b.token);
        const bytes=await qwenSpeech('大家好，这里是零叉 AI，每日人工智能新闻。',{token,mode:b.provider==='qwen-pay'?'pay':'plan',voice,signal:request.signal});
        return new Response(bytes,{headers:{'content-type':speechMime(bytes),'content-length':String(bytes.length),'cache-control':'no-store'}});
      }
      if(b.action==='installBrowser'){if([...jobs.values()].some(j=>j.status==='running'))throw Error('当前有语音或视频任务运行，请完成后再安装 Chromium');const {installBrowser}=await import('./browser.mjs');const result=await installBrowser();return json(result);}if(b.action==='environment'){const {checkEnvironment}=await import('./environment.mjs');return json(await checkEnvironment());}const key=b.key;folder(key);
      if(b.action==='read')return json({state:safeState(await read(key)),job:publicJob(jobs.get(key))});
      if(b.action==='save')return json({state:safeState(await save(key,b.project,{expected:b.revision}))});
      if(b.action==='start')return json({job:await start(key,b)});
      if(b.action==='cancel'){const job=jobs.get(key);if(job?.status==='running')job.controller.abort();return json({job:publicJob(job)});}
      if(b.action==='download')return await download(key,b.name);
      throw Error('未知操作');
    }catch(e){return json({error:String(e?.message||e).slice(0,2000)},400);}
  }
  return {handle,saveAgent:(key,p)=>save(key,p,{agent:true}),close(){closing=true;for(const j of jobs.values())if(j.status==='running')j.controller.abort();}};
}
