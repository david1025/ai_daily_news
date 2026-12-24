import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
const exec=promisify(execFile);
const opts={timeout:10000,windowsHide:true,maxBuffer:2*1024*1024};
const platformName=({win32:'Windows',darwin:'macOS',linux:'Linux'})[process.platform]||process.platform;
export function environmentCommands(platform=process.platform){
 const windows=platform==='win32',mac=platform==='darwin';
 return {
  node:windows?'winget install --id OpenJS.NodeJS.LTS -e':mac?'brew install node@22':'nvm install 22',
  ffmpeg:windows?'winget install --id Gyan.FFmpeg.Shared -e':mac?'brew install ffmpeg':'sudo apt-get update && sudo apt-get install -y ffmpeg',
  chromium:'npx playwright install chromium',
  playwright:'npm install playwright',
  python:windows?'winget install --id Python.Python.3.12 -e':mac?'brew install python':'sudo apt-get update && sudo apt-get install -y python3 python3-pip',
  edgeTts:windows?'py -m pip install --user edge-tts':'python3 -m pip install --user edge-tts',
  fonts:windows||mac?null:'sudo apt-get update && sudo apt-get install -y fontconfig fonts-noto-cjk'
 };
}
async function run(file,args,options=opts){
 const r=await exec(file,args,options);return String(r.stdout||'')+(r.stderr?'\n'+r.stderr:'');
}
async function probeFfmpeg(){
 const binary=process.env.FFMPEG_PATH||'ffmpeg';
 try{
  const versionText=await run(binary,['-hide_banner','-version']);
  const version=(versionText.match(/ffmpeg version\s+([^\s]+)/i)||[])[1]||versionText.split('\n')[0].slice(0,100);
  const encoders=await run(binary,['-hide_banner','-encoders']);
  return {available:true,version,h264:/\blibx264\b/.test(encoders),aac:/\baac\b/.test(encoders),binary};
 }catch(e){return {available:false,version:'',h264:false,aac:false,binary,error:String(e?.message||e).split('\n')[0].slice(0,180)};}
}
export async function checkEncoder(){
 const f=await probeFfmpeg();
 if(!f.available)throw Error('未找到 FFmpeg，请安装后重新检测');
 if(!f.h264||!f.aac)throw Error('FFmpeg 缺少 H.264 / AAC 编码器');
 return 'H.264 / AAC';
}
async function checkPython(){
 const candidates=process.platform==='win32'?[['py',['--version']],['python',['--version']]]:[['python3',['--version']],['python',['--version']]];
 for(const [bin,args] of candidates){try{return {available:true,version:(await run(bin,args)).trim().split('\n')[0],binary:bin};}catch{}}
 return {available:false,version:'',binary:''};
}
async function checkFonts(){
 if(process.platform==='win32'){
  for(const path of ['C:\\Windows\\Fonts\\msyh.ttc','C:\\Windows\\Fonts\\simhei.ttf']){try{await access(path);return 'Microsoft YaHei / SimHei';}catch{}}
  throw Error('未找到微软雅黑或黑体字体');
 }
 if(process.platform==='darwin'){
  for(const path of ['/System/Library/Fonts/PingFang.ttc','/System/Library/Fonts/Supplemental/Arial Unicode.ttf']){try{await access(path);return 'PingFang / Unicode';}catch{}}
  throw Error('未找到系统中文字体');
 }
 const family=(await run('fc-match',['-f','%{family}','Noto Sans CJK SC'])).trim();
 if(!/(Noto Sans CJK|Noto Serif CJK|WenQuanYi|Source Han|Droid Sans Fallback|AR PL)/i.test(family))throw Error('未检测到 Noto CJK、思源黑体或文泉驿等中文字体');
 return family;
}
async function checkStorage(){
 const root=join(homedir(),'.0xai-daily-news','projects'),probe=join(root,'.write-check-'+randomUUID());
 await mkdir(root,{recursive:true});await writeFile(probe,'ok',{flag:'wx'});await rm(probe,{force:true});return root;
}
function item(id,name,group,required,status,detail,extra={}){
 return {id,name,group,required,status,detail,...extra};
}
export async function checkEnvironment(){
 const commands=environmentCommands(),items=[];
 const node=process.versions.node,major=Number(node.split('.')[0]);
 items.push(item('node','Node.js','运行基础',true,major>=20?'ok':'warning','当前运行版本 '+node+'；插件要求 Node.js 20 或更高版本。',{version:node,verifyCommand:'node --version',installCommand:major>=20?null:commands.node}));
 try{const version=(await run('npm',['--version'],{...opts,shell:process.platform==='win32'})).trim();items.push(item('npm','npm','运行基础',false,'ok','包管理器可用。',{version,verifyCommand:'npm --version'}));}
 catch{items.push(item('npm','npm','运行基础',false,'missing','未找到 npm；通常重新安装 Node.js LTS 即可。',{verifyCommand:'npm --version',installCommand:commands.node}));}
 try{const m=await import('playwright');const version=m.chromium?((await import('./browser.mjs')).playwrightVersion()):'未知';items.push(item('playwright','Playwright','视频渲染',true,'ok','浏览器自动化依赖已安装。',{version,verifyCommand:'npm ls playwright'}));}
 catch{items.push(item('playwright','Playwright','视频渲染',true,'missing','插件依赖未安装或无法加载；请在插件包目录安装依赖，或重新安装插件。',{verifyCommand:'npm ls playwright',installCommand:commands.playwright}));}
 try{const {launchBrowser}=await import('./browser.mjs');const browser=await launchBrowser();const version=browser.version();await browser.close();items.push(item('chromium','Chromium 浏览器','视频渲染',true,'ok','可启动无头浏览器，能够执行逐帧渲染。',{version,verifyCommand:'npx playwright install --dry-run chromium'}));}
 catch(e){items.push(item('chromium','Chromium 浏览器','视频渲染',true,'missing',String(e?.message||e).slice(0,240),{verifyCommand:'npx playwright install --dry-run chromium',installCommand:commands.chromium,action:'installBrowser'}));}
 const ff=await probeFfmpeg();
 if(!ff.available)items.push(item('ffmpeg','FFmpeg','视频渲染',true,'missing','未找到 FFmpeg 可执行文件。'+(ff.error?'检测信息：'+ff.error:''),{verifyCommand:'ffmpeg -version',installCommand:commands.ffmpeg}));
 else if(!ff.h264||!ff.aac)items.push(item('ffmpeg','FFmpeg','视频渲染',true,'warning','已安装 '+ff.version+'，但编码器不完整：'+[!ff.h264?'缺少 libx264':'',!ff.aac?'缺少 AAC':''].filter(Boolean).join('、'),{version:ff.version,verifyCommand:'ffmpeg -hide_banner -encoders',installCommand:commands.ffmpeg}));
 else items.push(item('ffmpeg','FFmpeg','视频渲染',true,'ok','H.264（libx264）和 AAC 编码器均可用。',{version:ff.version,verifyCommand:'ffmpeg -hide_banner -encoders'}));
 try{const detail=await checkFonts();items.push(item('fonts','中文字体','画面与字幕',false,'ok','检测到可用于中文画面和字幕的字体：'+detail,{version:detail,verifyCommand:process.platform==='win32'?'字体目录：C:\\Windows\\Fonts':process.platform==='darwin'?'系统字体：PingFang':'fc-match "Noto Sans CJK SC"'}));}
 catch(e){const hint=process.platform==='win32'?'系统通常自带微软雅黑，可在 Windows 设置中检查/安装中文字体。':process.platform==='darwin'?'macOS 通常自带苹方字体，请检查系统字体是否被移除。':'安装 Noto CJK 后重新检测。';items.push(item('fonts','中文字体','画面与字幕',false,'warning',String(e?.message||e)+' '+hint,{verifyCommand:process.platform==='win32'?'dir C:\\Windows\\Fonts':process.platform==='darwin'?'open /System/Library/Fonts':'fc-match "Noto Sans CJK SC"',installCommand:commands.fonts}));}
 const py=await checkPython();
 items.push(item('python','Python','可选语音服务',false,py.available?'ok':'missing',py.available?'Edge TTS 安装所需 Python 已就绪。':'未找到 Python；仅在需要安装 Edge TTS 时才需要。',{version:py.version,verifyCommand:process.platform==='win32'?'py --version':'python3 --version',installCommand:py.available?null:commands.python}));
 try{const edge=(await run(process.env.EDGE_TTS_PATH||'edge-tts',['--version'])).trim();items.push(item('edge-tts','Edge TTS','可选语音服务',false,'ok','命令可用；实际合成需要联网并经用户明确同意。',{version:edge||'已安装',verifyCommand:'edge-tts --version'}));}
 catch{items.push(item('edge-tts','Edge TTS','可选语音服务',false,'missing','可选在线 TTS；未安装不会影响千问 TTS 或 macOS 本地 TTS。',{verifyCommand:'edge-tts --version',installCommand:commands.edgeTts}));}
 if(process.platform==='darwin'){
  try{await access('/usr/bin/say');items.push(item('macos-tts','macOS 本地 TTS','可选语音服务',false,'ok','系统 say 命令可用，无需额外安装。',{version:'say',verifyCommand:'/usr/bin/say -v ?'}));}
  catch{items.push(item('macos-tts','macOS 本地 TTS','可选语音服务',false,'missing','未找到系统 say 命令。',{verifyCommand:'ls -l /usr/bin/say'}));}
 }else items.push(item('macos-tts','macOS 本地 TTS','可选语音服务',false,'not_applicable','仅 macOS 支持；当前系统不适用。'));
 items.push(item('qwen-plan','千问 Token Plan TTS','可选语音服务',false,process.env.QWEN_TTS_API_KEY?'configured':'configurable',process.env.QWEN_TTS_API_KEY?'已检测到套餐 Key 环境变量（不会读取或显示 Key 内容）。':'无需安装；可在本设置页临时输入 sk-sp- Key，或配置 Host 环境变量 QWEN_TTS_API_KEY。',{verifyCommand:'检查 Host 环境变量 QWEN_TTS_API_KEY'}));
 items.push(item('qwen-pay','千问按量 TTS','可选语音服务',false,process.env.QWEN_PAY_API_KEY?'configured':'configurable',process.env.QWEN_PAY_API_KEY?'已检测到按量 Key 环境变量（不会读取或显示 Key 内容）。':'可选服务；需要 sk-ws- / 旧版 sk- Key，可能产生费用。',{verifyCommand:'检查 Host 环境变量 QWEN_PAY_API_KEY'}));
 items.push(item('ant-ling','蚂蚁百灵 TTS','可选语音服务',false,process.env.ANT_LING_API_KEY?'configured':'configurable',process.env.ANT_LING_API_KEY?'已检测到百灵 Key 环境变量（不显示 Key）。':'无需安装；输入百灵 API Key 或配置 Host 环境变量 ANT_LING_API_KEY。',{verifyCommand:'检查 Host 环境变量 ANT_LING_API_KEY'}));
 try{const path=await checkStorage();items.push(item('storage','项目存储目录','数据存储',true,'ok','项目目录可读写：'+path,{version:path,verifyCommand:'检查用户主目录下的 .0xai-daily-news/projects'}));}
 catch(e){items.push(item('storage','项目存储目录','数据存储',true,'missing',String(e?.message||e),{verifyCommand:'检查用户主目录权限'}));}
 return {platform:process.platform,platformName,checkedAt:new Date().toISOString(),summary:{total:items.length,ok:items.filter(x=>x.status==='ok'||x.status==='configured').length,requiredIssues:items.filter(x=>x.required&&(x.status==='missing'||x.status==='warning')).length,optionalMissing:items.filter(x=>!x.required&&x.status==='missing').length},items};
}
