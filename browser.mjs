import {chromium} from 'playwright';
import {access} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const require=createRequire(import.meta.url),exec=promisify(execFile);
export function playwrightVersion(){return require('playwright/package.json').version;}
export async function launchBrowser(){
 const options={headless:true,timeout:20000};
 if(process.env.CHROMIUM_PATH)return chromium.launch({...options,executablePath:process.env.CHROMIUM_PATH});
 try{return await chromium.launch(options);}catch(first){
  const candidates=[{channel:'chromium'},{channel:'chrome'},{channel:'msedge'}];
  if(process.platform==='darwin')candidates.push({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for(const c of candidates){try{if(c.executablePath)await access(c.executablePath);return await chromium.launch({...options,...c});}catch{}}
  throw Error('缺少可用 Chromium / Chrome。请点击环境设置中的安装 Chromium，或在终端执行 npx playwright@'+playwrightVersion()+' install chromium；也可设置 CHROMIUM_PATH。');
 }
}
export async function installBrowser(){const cli=join(dirname(require.resolve('playwright/package.json')),'cli.js');await exec(process.execPath,[cli,'install','chromium'],{timeout:600000,maxBuffer:4*1024*1024,windowsHide:true});return {ok:true,version:playwrightVersion()};}
