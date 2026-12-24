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
 assert.equal(hasTtsConsent(prefs,'ant-ling'),false);
 prefs=withTtsConsent(prefs,'ant-ling',true);
 assert.equal(hasTtsConsent(prefs,'ant-ling'),true);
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
 assert.equal(hasTtsConsent(prefs,'ant-ling'),true);
 assert.equal(hasTtsConsent(prefs,'edge'),false);
});

test('history card titles stay light against a host that colors strong text black',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.goto(indexPath.href);
 const result=await page.evaluate(async code=>{
  // Only the Harness registration and React mount are mocked; the shipped
  // client is evaluated and its actual DOM and styles are measured.
  document.head.replaceChildren();
  document.body.replaceChildren();
  const css=document.createElement('style');
  css.textContent='button, strong { color: black; }';
  document.head.append(css);
  const history=[{key:'a'.repeat(64),title:'Gemini Helium',date:'2026-12-19',hasVideo:true},
    {key:'b'.repeat(64),title:'等待 Agent 采集',date:'2026-12-18'}];
  const run=new Function('window','localStorage',code);
  const react={
   createElement(tag,props,...children){
    const el=document.createElement(tag);
    for(const [key,value] of Object.entries(props||{})){
     if(key==='style')Object.assign(el.style,value);
     else if(key==='className')el.className=value;
     else if(key==='disabled')el.disabled=!!value;
     else if(key==='type'||key==='role')el.setAttribute(key,value);
    }
    for(const child of children.flat(Infinity))if(child!=null&&child!==false)el.append(child);
    return el;
   },
   useState:init=>[typeof init==='function'?init():init,()=>{}],
   useRef:value=>({current:value}),useEffect:()=>{}
  };
  run({__ModuleLoader__:{load({factory}){
   factory(()=>react).apply({slots:{
    inject:(name,register)=>{if(name==='main')register();},
    register:(_params,Workbench)=>document.body.append(Workbench({}))
   },effect:()=>{}});
  }}},{getItem:key=>key==='0xai-studio-history-v1'?JSON.stringify(history):null});
  return [...document.querySelectorAll('.news-home-title')].map(el=>[el.textContent,getComputedStyle(el).color]);
 },await readFile(clientPath,'utf8'));
 assert.deepEqual(result,[['Gemini Helium','rgb(245, 245, 241)'],['等待 Agent 采集','rgb(245, 245, 241)']]);
});

test('Harness settings render Ant Ling selection, independent key and preview authorization',async t=>{
 const browser=await launchBrowser();t.after(()=>browser.close());
 const page=await browser.newPage();await page.goto(indexPath.href);
 const result=await page.evaluate(code=>{
  document.head.replaceChildren();document.body.replaceChildren();
  const react={
   createElement(tag,props,...children){
    const el=document.createElement(tag);
    for(const [key,value] of Object.entries(props||{})){
     if(key==='style')Object.assign(el.style,value);
     else if(key==='className')el.className=value;
     else if(['disabled','checked'].includes(key))el[key]=!!value;
     else if(['type','placeholder','value','role'].includes(key)&&value!=null)el.setAttribute(key,value);
    }
    for(const child of children.flat(Infinity))if(child!=null&&child!==false)el.append(child);
    if(tag==='select')el.value=props.value;
    return el;
   },
   useState:init=>[init==='home'?'settings':typeof init==='function'?init():init,()=>{}],useRef:value=>({current:value}),useEffect:()=>{}
  };
  new Function('window','localStorage',code)({__ModuleLoader__:{load({factory}){
   factory(()=>react).apply({slots:{inject:(name,register)=>{if(name==='main')register();},register:(_params,Workbench)=>document.body.append(Workbench({}))},effect:()=>{}});
  }}},{getItem:key=>key==='0xai-daily-news-tts-v1'?JSON.stringify({provider:'ant-ling',voices:{'ant-ling':'灵小锋'},consents:{qwen:true}}):null});
  const card=document.querySelector('.settings-tts-card');
  return {provider:card.querySelector('select').value,options:[...card.querySelectorAll('option')].map(o=>o.value),key:card.querySelector('input[type=password]').placeholder,voice:card.querySelector('input[placeholder*="灵小雅"]').value,consent:card.querySelector('input[type=checkbox]').checked,preview:[...card.querySelectorAll('button')].find(b=>b.textContent==='试听一句').disabled};
 },await readFile(clientPath,'utf8'));
 assert.equal(result.provider,'ant-ling');assert.ok(result.options.includes('qwen'));assert.ok(result.options.includes('ant-ling'));assert.match(result.key,/百灵/);assert.equal(result.voice,'灵小锋');assert.equal(result.consent,false);assert.equal(result.preview,true);
});
