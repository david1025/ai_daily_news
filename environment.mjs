import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access} from 'node:fs/promises';
const exec=promisify(execFile);
async function check(fn){try{return {ok:true,message:await fn()||'正常'};}catch{return {ok:false,message:'未安装或无法启动，请按 README 配置'};}}
export async function checkEnvironment(){
 const opts={timeout:10000,windowsHide:true,maxBuffer:1024*1024};
 const checks={
 Node:()=>{if(Number(process.versions.node.split('.')[0])<20)throw Error();return process.versions.node;},
 FFmpeg:async()=>{const {stdout}=await exec(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-encoders'],opts);if(!/\blibx264\b/.test(stdout)||!/\baac\b/.test(stdout))throw Error();return 'H.264 / AAC';},
 Chromium:async()=>{const {chromium}=await import('playwright');await access(process.env.CHROMIUM_PATH||chromium.executablePath());const b=await chromium.launch({headless:true,timeout:10000,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});try{return b.version();}finally{await b.close();}},
 'macOS TTS':async()=>{if(process.platform!=='darwin')throw Error();await access('/usr/bin/say');return 'say';},
 'Edge TTS':async()=>{await exec(process.env.EDGE_TTS_PATH||'edge-tts',['--help'],opts);return '命令可用（未联网验证）';}
 };
 return Object.fromEntries(await Promise.all(Object.entries(checks).map(async([k,fn])=>[k,await check(fn)])));
}
