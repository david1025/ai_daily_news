import {launchBrowser,playwrightVersion} from './browser.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access} from 'node:fs/promises';
const exec=promisify(execFile);
async function check(fn){try{return {ok:true,message:await fn()||'正常'};}catch{return {ok:false,message:'未安装或无法启动，请按 README 配置'};}}
export async function checkEncoder(){const {stdout}=await exec(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-encoders'],{timeout:10000,windowsHide:true,maxBuffer:1024*1024});if(!/\blibx264\b/.test(stdout)||!/\baac\b/.test(stdout))throw Error('FFmpeg 缺少 H.264 / AAC 编码器');return 'H.264 / AAC';}
export async function checkEnvironment(){
 const opts={timeout:10000,windowsHide:true,maxBuffer:1024*1024};
 const checks={
 Node:()=>{if(Number(process.versions.node.split('.')[0])<20)throw Error();return process.versions.node;},
 FFmpeg:checkEncoder,
 Chromium:async()=>{const b=await launchBrowser();try{return b.version()+' (Playwright '+playwrightVersion()+')';}finally{await b.close();}},
 'macOS TTS':async()=>{if(process.platform!=='darwin')throw Error();await access('/usr/bin/say');return 'say';},
 '千问 TTS':()=>process.env.QWEN_TTS_API_KEY?'已设置环境变量（未调用）':'可在工作台输入 Key（未调用）',
 'Edge TTS':async()=>{await exec(process.env.EDGE_TTS_PATH||'edge-tts',['--help'],opts);return '命令可用（未联网验证）';}
 };
 return Object.fromEntries(await Promise.all(Object.entries(checks).map(async([k,fn])=>[k,await check(fn)])));
}
