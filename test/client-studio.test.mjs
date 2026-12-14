import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {launchBrowser} from '../browser.mjs';

const clientPath=new URL('../client.js',import.meta.url);
const indexPath=new URL('../index.html',import.meta.url);
const loadEmbedded=async()=>{
 const client=await readFile(clientPath,'utf8');
 return JSON.parse(client.match(/^    const studio=(.*);$/m)[1]);
};

test('the shipped Harness editor matches index.html',async()=>{
 assert.equal(await loadEmbedded(),await readFile(indexPath,'utf8'),'Run npm run sync:studio after editing index.html');
});

test('embedded editor keeps narration attached when music settings change',async()=>{
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage();
  await page.setContent('<iframe id="studio" sandbox="allow-scripts allow-downloads allow-modals"></iframe>');
  await page.$eval('#studio',(iframe,html)=>{iframe.srcdoc=html;},await loadEmbedded());
  const editor=page.frameLocator('#studio');
  await editor.getByText('声音与栏目包装（MP4 导出生效）').click();
  await page.evaluate(()=>document.getElementById('studio').contentWindow.postMessage({
   channel:'0xai-host',action:'audio',audio:'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgLsAAAB3AQACABAAZGF0YQAAAAA='
  },'*'));
  await editor.locator('#audioPick').filter({hasText:'已载入口播'}).waitFor({state:'attached'});
  await editor.locator('#musicPreset').selectOption('calm');
  await editor.locator('#effects').uncheck();
  await editor.locator('#musicEnabled').uncheck();
  await editor.locator('#audioPick').filter({hasText:'已载入口播'}).waitFor({state:'attached'});
  const sound=await page.evaluate(()=>new Promise((resolve,reject)=>{
   const w=document.getElementById('studio').contentWindow,id=20;
   const timeout=setTimeout(()=>{removeEventListener('message',listener);reject(Error('snapshot did not respond'));},3000);
   const listener=e=>{
    if(e.source!==w||e.data?.channel!=='0xai-studio'||e.data.id!==id)return;
    removeEventListener('message',listener);clearTimeout(timeout);
    if(e.data.error)reject(Error(e.data.error));else resolve(e.data.project.sound);
   };
   addEventListener('message',listener);
   w.postMessage({channel:'0xai-host',action:'snapshot',id},'*');
  }));
  assert.equal(sound.preset,'calm');assert.equal(sound.effects,false);assert.equal(sound.musicEnabled,false);
 }finally{await browser.close();}
});


test('online TTS consent persists per provider, defaults to false, and can be revoked',async()=>{
 const client=await readFile(clientPath,'utf8');
 const helpers=client.slice(client.indexOf('    const ttsStorage='),client.indexOf('    const readHistory='));
 const data=new Map();
 const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
 const {readTtsPrefs,hasTtsConsent,withTtsConsent,ttsStorage}=new Function('localStorage',helpers+'\nreturn {readTtsPrefs,hasTtsConsent,withTtsConsent,ttsStorage};')(storage);
 storage.setItem(ttsStorage,JSON.stringify({provider:'qwen',voices:{qwen:'test'}}));
 let prefs=readTtsPrefs();
 assert.equal(hasTtsConsent(prefs,'qwen'),false);
 prefs=withTtsConsent(prefs,'qwen',true);
 storage.setItem(ttsStorage,JSON.stringify(prefs));
 prefs=readTtsPrefs();
 assert.equal(hasTtsConsent(prefs,'qwen'),true);
 assert.equal(hasTtsConsent(prefs,'qwen-pay'),false);
 assert.equal(hasTtsConsent(prefs,'edge'),false);
 assert.equal(hasTtsConsent(prefs,'macos'),false);
 assert.equal(prefs.voices.qwen,'test');
 prefs=withTtsConsent(prefs,'qwen-pay',true);
 prefs=withTtsConsent(prefs,'qwen',false);
 storage.setItem(ttsStorage,JSON.stringify(prefs));
 prefs=readTtsPrefs();
 assert.equal(hasTtsConsent(prefs,'qwen'),false);
 assert.equal(hasTtsConsent(prefs,'qwen-pay'),true);
 assert.equal(hasTtsConsent(prefs,'edge'),false);
});
