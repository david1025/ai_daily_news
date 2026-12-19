import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const exec=promisify(execFile);
const sizeLimit=30*1024*1024;
function conversionIssue(error,{trim,codec}){
 const detail=String(error?.stderr||'');
 if(error?.code==='ENOENT')return '未找到 FFmpeg，请在环境设置中检测';
 if(error?.killed)return '转换超过 3 分钟，请缩短素材片段后重试';
 if(/unknown encoder|encoder.*not found/i.test(detail))return 'FFmpeg 缺少 '+codec+' 编码器，请安装包含 VP8 或 VP9 的版本';
 if(/nothing was written|output file is empty|empty_output/i.test(detail))return trim?'所选区间内没有可用画面，请检查视频入点和出点':'没有可用画面，请换一个 MP4 或 WebM 文件';
 if(/matches no streams|does not contain any stream/i.test(detail))return '文件没有可用的视频轨道';
 if(/moov atom not found|invalid data|error while decoding/i.test(detail))return '无法解码素材，请重新下载或另存为 MP4（H.264）';
 return 'FFmpeg 无法转换此文件，请检查文件及裁剪范围';
}
export async function normalizeVideoAssets(project,{folder,signal}){
 const copy=structuredClone(project);let i=0;const cache=new Map();
 for(const [newsIndex,n] of (copy.news||[]).entries())for(const [assetIndex,a] of (n.assets||[]).entries()){
  if(!a.video)continue;
  const label='第 '+(newsIndex+1)+' 条新闻，第 '+(assetIndex+1)+' 个素材';
  if(!/^data:video\/(?:mp4|webm);base64,[A-Za-z0-9+/=]+$/.test(a.video)||a.video.length>42000000)throw Error(label+'：视频素材无效或超过 30 MB');
  const start=Math.max(0,Number(a.start)||0),end=Number(a.end);
  // Explicit in/out points are source-relative; offline clips use the same span
  // rebased to zero. Keep a few frames after the out point for a precise hold.
  const trim=Number.isFinite(start)&&Number.isFinite(end)&&end>start;
  const span=trim?end-start:0,cacheKey=trim?start+':'+end:'full';
  const src=a.video;
  const variants=cache.get(src)||new Map();
  let data=variants.get(cacheKey);
  if(!data){
   const input=join(folder,'clip-'+i+'.input'),out=join(folder,'clip-'+i+'.webm');i++;
   await writeFile(input,Buffer.from(src.split(',')[1],'base64'));
   const transcode=codec=>exec(process.env.FFMPEG_PATH||'ffmpeg',[
    '-hide_banner','-loglevel','error','-y','-abort_on','empty_output',
    ...(trim&&start>0?['-ss',start.toFixed(6)]:[]),'-i',input,
    ...(trim?['-t',(span+.12).toFixed(6)]:[]),
    '-map','0:V:0','-an','-vf','scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
    '-c:v',codec,'-b:v','900k','-crf',codec==='libvpx'?'20':'31','-deadline','good','-cpu-used','4',out
   ],{signal,timeout:180000,windowsHide:true,maxBuffer:1024*1024});
   let codec='libvpx';
   try{
    try{await transcode(codec);}catch(e){
     if(signal?.aborted||!/unknown encoder|encoder.*not found/i.test(String(e?.stderr||'')))throw e;
     codec='libvpx-vp9';await transcode(codec);
    }
   }catch(e){
    if(signal?.aborted||e?.name==='AbortError')throw Error('渲染已取消');
    throw Error(label+'视频转换失败：'+conversionIssue(e,{trim,codec}));
   }
   const bytes=await readFile(out);
   if(bytes.length>sizeLimit)throw Error(label+'转换后视频超过 30 MB，请缩短所选区间');
   data='data:video/webm;base64,'+bytes.toString('base64');variants.set(cacheKey,data);cache.set(src,variants);
  }
  a.video=data;
  if(trim){a.start=0;a.end=span;}
 }
 return copy;
}
