import {antLingSpeech,antLingVoice,validateAntLingToken} from './ant-ling-tts.mjs';
import {qwenSpeech,qwenVoice,validateQwenToken} from './qwen-tts.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const exec=promisify(execFile);
const RATE=24000;
const silence=seconds=>Buffer.alloc(Math.round(seconds*RATE)*2);
function speechTokens(value){
 return String(value||'').match(/[A-Za-z0-9]+(?:[.'’_+/-][A-Za-z0-9]+)*|[A-Za-z0-9]+|[^\S\n]+|[\s\S]/gu)||[];
}
function splitByLimit(value,limit,hard=limit){
 const out=[];let pending='';
 for(const token of speechTokens(value)){
  const len=Array.from(token).length;
  if(pending&&Array.from(pending+token).length>limit){out.push(pending);pending='';}
  if(len>hard){const chars=Array.from(token);while(chars.length>hard)out.push(chars.splice(0,hard).join(''));pending=chars.join('');}
  else pending+=token;
 }
 if(pending)out.push(pending);
 return out.filter(x=>x.trim());
}
export function splitSpeech(value){
 const raw=String(value||'').trim();
 if(!raw)return [];
 // Sentence boundaries, not visual subtitle limits. Decimal points and version identifiers stay intact.
 const sentences=Array.from(new Intl.Segmenter('zh',{granularity:'sentence'}).segment(raw),x=>x.segment);
 return sentences.flatMap(sentence=>{
  if(Array.from(sentence).length<=180)return [sentence];
  const clauses=sentence.match(/[^，、；;\n]+[，、；;\n]?|[，、；;\n]/gu)||[sentence];
  const result=[];let part='';
  for(const clause of clauses){if(part&&Array.from(part+clause).length>180){result.push(part);part='';}if(Array.from(clause).length>180){if(part){result.push(part);part='';}result.push(...splitByLimit(clause,180,180));}else part+=clause;}
  if(part)result.push(part);return result;
 }).map(x=>x.trim()).filter(Boolean);
}
export function splitNarration(value){
 const raw=String(value||'').trim(),segmenter=new Intl.Segmenter('zh',{granularity:'word'});
 const length=s=>Array.from(s).length;
 const sentences=Array.from(new Intl.Segmenter('zh',{granularity:'sentence'}).segment(raw),x=>x.segment);
 return sentences.flatMap(sentence=>{
  // A subtitle can occupy two visual lines; never split a short sentence just to fit one.
  if(length(sentence.trim())<=48)return [sentence];
  const tokens=[];
  const latin=/^[A-Za-z0-9]/;
  for(const run of sentence.match(/[A-Za-z0-9]+(?:[.'’_+/-][A-Za-z0-9]+)*(?:[ \t]+[A-Za-z0-9]+(?:[.'’_+/-][A-Za-z0-9]+)*)*|\p{Script=Han}+|[^\S\n]+|[\s\S]/gu)||[]){
   const words=latin.test(run)&&length(run)>46?run.match(/[A-Za-z0-9]+(?:[.'’_+/-][A-Za-z0-9]+)*|[ \t]+/gu):
    /^\p{Script=Han}/u.test(run)?run.split(/([零一二两三四五六七八九十百千万几]+(?:句话|条博文|条新闻|个问题|个模型|款产品))/u).filter(Boolean).flatMap(part=>/^[零一二两三四五六七八九十百千万几]+(?:句话|条博文|条新闻|个问题|个模型|款产品)$/u.test(part)?[part]:Array.from(segmenter.segment(part),x=>x.segment)):[run];
   for(const word of words){
    if(tokens.length&&/^[\s，。！？；、,.!?;：:…）】》」』”’%]+$/u.test(word)&&length((tokens.at(-1)+word).trim())<=48)tokens[tokens.length-1]+=word;
    else if(length(word)>48){const chars=Array.from(word);while(chars.length)tokens.push(chars.splice(0,40).join(''));}
    else tokens.push(word);
   }
  }
  const lines=[];
  while(tokens.length){
   const remaining=length(tokens.join('').trim());
   if(remaining<=48){lines.push(tokens.splice(0).join(''));break;}
   const candidates=[];let pending='';
   for(let i=0;i<tokens.length;i++){
    pending+=tokens[i];const size=length(pending.trim());
    if(size>48)break;
    const rest=length(tokens.slice(i+1).join('').trim());
    candidates.push({end:i+1,size,rest,natural:/[，、；：。！？,;:!?]\s*$/u.test(pending)});
   }
   const valid=candidates.filter(c=>c.size>=8&&c.rest>=8);
   const natural=valid.filter(c=>c.natural&&c.size>=12);
   const pool=natural.length?natural:valid.length?valid:candidates;
   const target=remaining<=84?Math.ceil(remaining/2):36;
   pool.sort((a,b)=>Math.abs(a.size-target)-Math.abs(b.size-target));
   lines.push(tokens.splice(0,pool[0]?.end||1).join(''));
  }
  return lines;
 }).filter(x=>x.trim());
}
function speechWeight(value){
 const tokens=speechTokens(value);return Math.max(1,tokens.reduce((sum,token)=>sum+(/^[A-Za-z0-9]/.test(token)?Math.max(1,Array.from(token).length*.45):/^\s+$/.test(token)?0:/^[，。！？；、,.!?;：:]$/.test(token)?.55:1),0));
}
export function wavFromPcm(pcm){
  const h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(RATE,24);h.writeUInt32LE(RATE*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm]);
}
export async function buildVoice(project,{synthesize,signal,onProgress=()=>{}}){
  if(!project||!Array.isArray(project.news)||project.news.length<1||project.news.length>20)throw Error('需要1–20条新闻');
  const result=structuredClone(project),buffers=[];
  let total=0,completed=0;
  const programCount=result.news.length+2;
  async function scene(narration,{label,prefix=.85,tail=.35,min=6,max=180,shots}) {
    const groups=shots?.length?shots.map(s=>splitSpeech(s.narration)):[splitSpeech(narration)];
    if(groups.some(g=>!g.length))throw Error(label+'分镜口播稿为空');
    const chunks=groups.flatMap((g,shot)=>g.map(text=>({text,shot}))),shotStarts=[0];
    if(!chunks.length)throw Error(label+'口播稿为空');
    const head=silence(prefix),parts=[head],cues=[];let samples=head.length/2;
    for(const [index,chunk] of chunks.entries()){
      if(signal?.aborted)throw Error('语音合成已取消');
      if(chunk.shot>0&&chunk.shot!==chunks[index-1].shot)shotStarts.push(samples/RATE);
      const text=chunk.text.trim(),pcm=await synthesize(text,{signal});
      if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2)throw Error('TTS 返回无效 PCM');
      const start=samples/RATE;
      samples+=pcm.length/2;
      // Keep each spoken sentence continuous. A short sentence has one measured cue.
      // Only longer sentences need estimated internal caption boundaries.
      const end=samples/RATE,lines=splitNarration(text),weights=lines.map(speechWeight),weight=weights.reduce((a,b)=>a+b,0);
      let at=start;
      lines.forEach((line,i)=>{
        const to=i===lines.length-1?end:at+(end-start)*weights[i]/weight;
        cues.push({start:at,end:to,text:line.trim()});at=to;
      });
      parts.push(pcm);
      if(index<chunks.length-1&&/[。！？!?]$/u.test(text)){
        const pause=silence(.10);parts.push(pause);samples+=pause.length/2;
      }
      if(samples/RATE+tail>max)throw Error(label+'口播超过'+max+'秒，请缩短或拆分');
    }
    const duration=Math.max(min,Math.ceil(samples/RATE+tail));
    parts.push(Buffer.alloc(duration*RATE*2-samples*2));buffers.push(...parts);total+=duration;
    onProgress({completed:++completed,total:programCount});
    return {duration,cues,...(shots?.length?{shotStarts}:{})};
  }
  result.bookends={};
  result.bookends.intro=await scene('大家好，欢迎收看每日 AI 新闻。',{label:'片头',prefix:1.35,tail:.65,min:4,max:60});
  for(const [i,n] of result.news.entries()){
    if(n.shots?.length){
     if(n.shots.length<2||n.shots.length>8||n.shots.some(s=>typeof s.narration!=='string'||!s.narration.trim()))throw Error('无效分镜口播');
     n.narration=n.shots.map(s=>s.narration.trim()).join('\n');
    }else delete n.shotStarts;
    if(typeof n.narration!=='string'||!n.narration.trim()||Array.from(n.narration).length>1500)throw Error('第'+(i+1)+'条新闻缺少口播稿或超过1500字');
    Object.assign(n,await scene(n.narration,{label:'第'+(i+1)+'条新闻',shots:n.shots}));
  }
  result.bookends.outro=await scene('感谢收看今天的 AI 日报，我们下期见。',{label:'片尾',tail:.65,min:4,max:60});
  return {project:result,wav:wavFromPcm(Buffer.concat(buffers)),duration:total};
}

export async function synthesizeProject(project,{folder,provider='macos',voice,token,allowNetwork=false,signal,onProgress}){
  if(!['macos','edge','qwen','qwen-pay','ant-ling'].includes(provider))throw Error('未知语音服务');
  if(provider==='macos'&&process.platform!=='darwin')throw Error('macOS say 仅支持 macOS；其他系统可配置 Edge TTS');
  if(provider!=='macos'&&!allowNetwork)throw Error('在线 TTS 会发送口播文本，请明确授权');
  const isQwen=provider==='qwen'||provider==='qwen-pay',mode=provider==='qwen-pay'?'pay':'plan';
  if(isQwen)token=validateQwenToken(token,mode);
  const isAntLing=provider==='ant-ling';
  if(isAntLing)token=validateAntLingToken(token);
  voice=isQwen?qwenVoice(voice):isAntLing?antLingVoice(voice):voice||(provider==='edge'?'zh-CN-YunxiNeural':'Tingting');
  if(!/^[\p{L}\p{N} _.-]{1,80}$/u.test(voice)||voice.startsWith('-'))throw Error('无效音色名称');
  const temp=await mkdtemp(join(tmpdir(),'0xai-tts-'));let count=0;
  const synthesize=async(text,{signal})=>{
    const file=join(temp,'part-'+(++count)+(isAntLing?'.wav':isQwen?'.mp3':provider==='edge'?'.mp3':'.aiff'));
    const options={signal,timeout:120000,maxBuffer:4*1024*1024,windowsHide:true};
    if(isQwen)await writeFile(file,await qwenSpeech(text,{token,mode,voice,signal}));
    else if(isAntLing)await writeFile(file,await antLingSpeech(text,{token,voice,signal}));
    else if(provider==='edge')await exec(process.env.EDGE_TTS_PATH||'edge-tts',['--voice',voice,'--text',text,'--write-media',file],options);
    else await exec('/usr/bin/say',['-v',voice,'-o',file,'--',text],options);
    const {stdout}=await exec(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-i',file,'-map','0:a:0','-ac','1','-ar',String(RATE),'-f','s16le','pipe:1'],{...options,encoding:'buffer',maxBuffer:16*1024*1024});
    return stdout;
  };
  try{
    const result=await buildVoice(project,{synthesize,signal,onProgress});await mkdir(folder,{recursive:true});
    const audio=join(folder,'narration.wav'),json=join(folder,'project.json');
    await writeFile(audio,result.wav);await writeFile(json,JSON.stringify(result.project,null,2),'utf8');
    return {project:result.project,audio,json,duration:result.duration,provider,voice};
  }finally{await rm(temp,{recursive:true,force:true});}
}
