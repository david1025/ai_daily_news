import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const exec=promisify(execFile);
export async function normalizeVideoAssets(project,{folder,signal}){
 const copy=structuredClone(project);let i=0;const cache=new Map();
 for(const n of copy.news||[])for(const a of n.assets||[]){
  if(!a.video)continue;
  if(!/^data:video\/(?:mp4|webm);base64,[A-Za-z0-9+/=]+$/.test(a.video)||a.video.length>42000000)throw Error('视频素材无效或超过30MB');
  if(cache.has(a.video)){a.video=cache.get(a.video);continue;}
  const input=join(folder,'clip-'+i+'.input'),out=join(folder,'clip-'+i+'.webm');i++;await writeFile(input,Buffer.from(a.video.split(',')[1],'base64'));
  try{await exec(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-y','-i',input,'-map','0:v:0','-an','-vf','scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2','-c:v','libvpx','-b:v','900k','-crf','20','-deadline','good','-cpu-used','4',out],{signal,timeout:180000,windowsHide:true,maxBuffer:1024*1024});}catch{throw Error('视频素材转换失败：请检查文件、FFmpeg VP8 编码器或裁剪时长');}
  const bytes=await readFile(out);if(bytes.length>30*1024*1024)throw Error('转换后视频过大，请先裁剪素材');
  const data='data:video/webm;base64,'+bytes.toString('base64');cache.set(a.video,data);a.video=data;
 }return copy;
}
