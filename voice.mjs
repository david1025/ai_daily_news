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
 const raw=String(value||'').trim();
 const sentences=Array.from(new Intl.Segmenter('zh',{granularity:'sentence'}).segment(raw),x=>x.segment);
 return sentences.flatMap(sentence=>splitByLimit(sentence,24,48));
}
function speechWeight(value){
 const tokens=speechTokens(value);return Math.max(1,tokens.reduce((sum,token)=>sum+(/^[A-Za-z0-9]/.test(token)?Math.max(1,Array.from(token).length*.45):/^\s+$/.test(token)?0:/^[，。！？；、,.!?;：:]$/.test(token)?.55:1),0));
}
export function wavFromPcm(pcm){
  const h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(RATE,24);h.writeUInt32LE(RATE*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm]);
}
export async function buildVoice(project,{synthesize,signal,onProgress=()=>{}}){
  if(!project||!Array.isArray(project.news)||project.news.length<1||project.news.length>20)throw Error('需要1–20条新闻');
  const result=structuredClone(project),buffers=[silence(3.5)];
  let total=3.5,completed=0;
  for(let i=0;i<result.news.length;i++){
    const n=result.news[i];if(typeof n.narration!=='string'||!n.narration.trim()||Array.from(n.narration).length>600)throw Error('第'+(i+1)+'条新闻缺少口播稿或超过600字');
    const chunks=splitSpeech(n.narration);if(!chunks.length)throw Error('口播稿为空');
    const prefix=silence(.85),parts=[prefix],cues=[];let samples=prefix.length/2;
    for(const [chunkIndex,text] of chunks.entries()){
      if(signal?.aborted)throw Error('语音合成已取消');
      const pcm=await synthesize(text,{signal});
      if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2)throw Error('TTS 返回无效 PCM');
      const start=samples/RATE;samples+=pcm.length/2;
      // Time captions within the measured speech segment; do not synthesize each caption independently.
      const end=samples/RATE,lines=splitNarration(text),weights=lines.map(speechWeight),weight=weights.reduce((a,b)=>a+b,0);
      let at=start;lines.forEach((line,index)=>{const to=index===lines.length-1?end:at+(end-start)*weights[index]/weight;cues.push({start:at,end:to,text:line.trim()});at=to;});
      parts.push(pcm);
      if(chunkIndex<chunks.length-1){const pause=silence(.10);parts.push(pause);samples+=pause.length/2;}
      if(samples/RATE+.35>60)throw Error('第'+(i+1)+'条新闻口播超过60秒，请缩短或拆分');
    }
    const duration=Math.max(6,Math.ceil(samples/RATE+.35));
    const tail=Buffer.alloc(duration*RATE*2-samples*2);
    parts.push(tail);buffers.push(...parts);n.duration=duration;n.cues=cues;total+=duration;
    onProgress({completed:++completed,total:result.news.length});
  }
  buffers.push(silence(3.5));total+=3.5;
  return {project:result,wav:wavFromPcm(Buffer.concat(buffers)),duration:total};
}
export async function synthesizeProject(project,{folder,provider='macos',voice,token,allowNetwork=false,signal,onProgress}){
  if(!['macos','edge','qwen','qwen-pay'].includes(provider))throw Error('未知语音服务');
  if(provider==='macos'&&process.platform!=='darwin')throw Error('macOS say 仅支持 macOS；其他系统可配置 Edge TTS');
  if(provider!=='macos'&&!allowNetwork)throw Error('在线 TTS 会发送口播文本，请明确授权');
  const isQwen=provider==='qwen'||provider==='qwen-pay',mode=provider==='qwen-pay'?'pay':'plan';
  if(isQwen)token=validateQwenToken(token,mode);
  voice=isQwen?qwenVoice(voice):voice||(provider==='edge'?'zh-CN-YunxiNeural':'Tingting');
  if(!/^[\p{L}\p{N} _.-]{1,80}$/u.test(voice)||voice.startsWith('-'))throw Error('无效音色名称');
  const temp=await mkdtemp(join(tmpdir(),'0xai-tts-'));let count=0;
  const synthesize=async(text,{signal})=>{
    const file=join(temp,'part-'+(++count)+(isQwen?'.mp3':provider==='edge'?'.mp3':'.aiff'));
    const options={signal,timeout:120000,maxBuffer:4*1024*1024,windowsHide:true};
    if(isQwen)await writeFile(file,await qwenSpeech(text,{token,mode,voice,signal}));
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
