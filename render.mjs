import {launchBrowser} from './browser.mjs';
import {normalizeVideoAssets} from './video.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {audioArgs} from './sound.mjs';
import { readFile, writeFile, rename, rm, mkdir, access, mkdtemp } from 'node:fs/promises';
import { dirname, resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
const template=fileURLToPath(new URL('./index.html',import.meta.url));
export function toSrt(cues){
  const stamp=s=>{const ms=Math.max(0,Math.round(s*1000));return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0');};
  return cues.map((q,i)=>[i+1,stamp(q.start)+' --> '+stamp(q.end),q.text.replace(/[\r\n]/g,' '),''].join('\n')).join('\n');
}
export async function renderVideo({project,output,audio,silent=false,signal,onProgress=()=>{},maxFrames=Infinity}){
  output=resolve(output);if(extname(output).toLowerCase()!=='.mp4')throw Error('输出必须是 .mp4');
  if(audio)await access(audio);await mkdir(dirname(output),{recursive:true});
  const tmp=output+'.'+randomUUID()+'.mp4';let browser,encoder,done,work,stderr='',success=false;
  const check=()=>{if(signal?.aborted)throw Error('渲染已取消');};
  const abort=()=>{encoder?.kill();void browser?.close().catch(()=>{});};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    check();work=await mkdtemp(output+'.audio-');const prepared=await normalizeVideoAssets(project,{folder:work,signal});browser=await launchBrowser();check();
    const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
    await page.route('**/*',route=>/^(file:|data:|blob:)/.test(route.request().url())?route.continue():route.abort());
    await page.goto(pathToFileURL(template).href);
    const info=await page.evaluate(data=>window.newsStudio.load(data),prepared);
    const fps=60,frames=Math.min(Math.round(info.duration*fps),maxFrames),duration=frames/fps;
    if(!Number.isInteger(frames)||frames<1)throw Error('帧数无效');
    const args=['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','60','-vcodec','png','-i','pipe:0'];
    const mix=await audioArgs({project,info,duration,voice:audio?resolve(audio):undefined,folder:work,silent});
    args.push(...mix.inputs,'-map','0:v:0',...mix.map);
    args.push('-c:v','libx264','-preset','fast','-crf','18','-pix_fmt','yuv420p','-r','60','-t',duration.toFixed(6),'-movflags','+faststart',tmp);
    encoder=spawn(process.env.FFMPEG_PATH||'ffmpeg',args,{stdio:['pipe','ignore','pipe'],windowsHide:true});
    encoder.stderr.on('data',x=>{stderr=(stderr+x).slice(-6000);});encoder.stdin.on('error',()=>{});
    done=new Promise((res,rej)=>{encoder.once('error',rej);encoder.once('close',code=>code===0?res():rej(Error('FFmpeg 失败：'+(stderr||code))));});done.catch(()=>{});
    for(let i=0;i<frames;i++){
      check();if(encoder.exitCode!==null||encoder.stdin.destroyed){await done;throw Error('编码器提前结束');}
      const png=await page.evaluate(async t=>{await window.newsStudio.renderAtAsync(t);return document.getElementById('screen').toDataURL('image/png').split(',')[1];},i/fps);
      if(!encoder.stdin.write(Buffer.from(png,'base64')))await Promise.race([once(encoder.stdin,'drain'),done.then(()=>{throw Error('编码器提前结束');})]);
      if(i%60===0||i===frames-1)onProgress({frame:i+1,frames});
    }
    encoder.stdin.end();await done;check();
    const srt=output.replace(/\.mp4$/i,'.srt');
    await writeFile(srt,toSrt(info.captions.filter(q=>q.start<duration).map(q=>({...q,end:Math.min(q.end,duration)}))),'utf8');
    const covers={};for(const format of ['landscape','portrait']){check();const data=await page.evaluate(f=>window.newsStudio.cover(f),format);const path=resolve(dirname(output),'cover-'+format+'.png');await writeFile(path,Buffer.from(data,'base64'));covers[format]=path;}
    await rename(tmp,output);success=true;
    return {output,srt,covers,width:info.width,height:info.height,fps,frames,duration,audio:mix.hasAudio};
  }finally{
    signal?.removeEventListener('abort',abort);if(encoder&&encoder.exitCode===null)encoder.kill();
    await browser?.close().catch(()=>{});if(done)await done.catch(()=>{});if(work)await rm(work,{recursive:true,force:true});if(!success)await rm(tmp,{force:true});
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [input,output,audio]=process.argv.slice(2);
  if(!input||!output){console.error('用法: node render.mjs project.json output.mp4 [narration.wav]');process.exitCode=1;}
  else try{console.log(JSON.stringify(await renderVideo({project:JSON.parse(await readFile(input,'utf8')),output,audio,onProgress:({frame,frames})=>console.error(frame+'/'+frames)}),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
}
