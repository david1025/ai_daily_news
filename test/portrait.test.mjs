import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launchBrowser} from '../browser.mjs';

test('portrait intro, full-stage image and clean dissolves preserve the narration timeline',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 const out=await page.evaluate(async()=>{
  const media=document.createElement('canvas');media.width=900;media.height=180;
  media.getContext('2d').fillRect(0,0,900,180);
  const sample={brand:'0xAI',date:'2026-12-13',format:'portrait',news:[
   {headline:'MODEL ONE',summary:'The facts',source:'Desk',duration:16,layout:'gallery',
    assets:[{image:media.toDataURL(),description:'Wide original',source:'Original PDF'}],
    narration:'这是一段来自旧项目的独立口播。',cues:[{start:6,end:8,text:'仍然播放原有字幕'}]},
   {headline:'MODEL TWO',summary:'Second story',duration:6}
  ]};
  const studio=window.newsStudio,p=await studio.load(sample);
  const ctx=document.getElementById('screen').getContext('2d'),text=ctx.fillText,draw=ctx.drawImage;
  function inspect(time){
   const copy=[],images=[];
   ctx.fillText=function(s,x,y){if(this.globalAlpha>.03)copy.push([s,x,y]);return text.apply(this,arguments);};
   ctx.drawImage=function(_image,...args){images.push(args);return draw.apply(this,arguments);};
   try{studio.renderAt(time);}finally{ctx.fillText=text;ctx.drawImage=draw;}
   return {copy,images};
  }
  const [intro,headline,visual,returned,fadeOut,gap,fadeIn,outro]=[1.8,5.25,10.5,17.25,19.65,19.88,20.2,27.3].map(inspect);
  const l=await studio.load({...sample,format:'landscape'});
  return {p,l,intro,headline,visual,returned,fadeOut,gap,fadeIn,outro,landscapeIntro:inspect(2.9)};
 });
 const strings=frame=>frame.copy.map(([s])=>s);
 assert.equal(out.p.width,1080);assert.equal(out.p.height,1920);
 assert.deepEqual(out.p.scenes,out.l.scenes,'visual cuts must not retime export, subtitles or music');
 assert.deepEqual(out.p.captions,out.l.captions);
 assert.deepEqual(out.p.captions,[{start:9.5,end:11.5,text:'仍然播放原有字幕'}]);
 const [,titleX,titleY]=out.intro.copy.find(([s])=>s==='每日 AI 新闻');
 assert.equal(titleX,540);assert.ok(titleY>1000&&titleY<1160);
 assert.ok(strings(out.intro).includes('12 月 13 日 · 北京时间'));
 assert.ok(!strings(out.intro).includes('DAILY INTELLIGENCE NETWORK'));
 assert.ok(strings(out.landscapeIntro).includes('DAILY INTELLIGENCE NETWORK'));
 assert.ok(strings(out.headline).includes('MODEL ONE'));assert.equal(out.headline.images.length,1);
 assert.ok(strings(out.returned).includes('The facts'));assert.equal(out.returned.images.length,1);
 assert.ok(strings(out.visual).includes('MODEL ONE')&&strings(out.visual).includes('The facts'));
 assert.ok(strings(out.visual).includes('仍然播放原有字幕'));assert.ok(strings(out.visual).some(s=>s.includes('来源：Original PDF')));
 const [x,y,w,h]=out.visual.images[0];
 assert.ok(x>=140&&x+w<=900&&y>=out.p.layout.titleBottom&&y+h<out.p.layout.captionTop);
 assert.ok(Math.abs(w/h-5)<1e-10,'an independent media shot must retain the full source aspect ratio');
 assert.equal(out.fadeOut.images.length,1);assert.ok(!strings(out.fadeOut).includes('MODEL TWO'));
 assert.ok(strings(out.gap).every(s=>!s.startsWith('MODEL')));
 assert.ok(!strings(out.fadeIn).includes('MODEL ONE')&&strings(out.fadeIn).includes('MODEL TWO'));
 assert.ok(strings(out.outro).includes('今日新闻速览结束'));
});

test('portrait platform guides stay in the editor and critical text fits the validated mobile area',async t=>{
 const browser=await launchBrowser();t.after(()=>browser.close());const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 const result=await page.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=1600;c.height=900;c.getContext('2d').fillRect(0,0,1600,900);
  const info=await newsStudio.load({format:'portrait',date:'2026-12-22',news:[
   {headline:'OpenAI 亮相 GPT-Ada',duration:8,summary:'首批仅面向受邀合作方。',source:'OpenAI',assets:[{image:c.toDataURL()}],cues:[{start:1,end:7,text:'OpenAI 公布 Voyager 计划，首款模型为 GPT-Ada。'}]},
   {headline:'Claude 5.6 上线',duration:8,comparison:{label:'Terminal-Bench 4.1',unit:'%',rows:[{label:'Opus 5.6',value:73},{label:'Sonnet 5.6',value:67.9},{label:'GPT-6.3 Astra',value:67.3}]},source:'Anthropic',summary:'官方公开数据。'}
  ]});
  const canvas=document.querySelector('#screen'),ctx=canvas.getContext('2d'),orig=ctx.fillText;
  const frames=[];
  for(const time of [5.5,14]){
   const items=[];ctx.fillText=function(s,x,y){const wid=this.measureText(s).width;items.push({s,y,left:x-(this.textAlign==='right'?wid:this.textAlign==='center'?wid/2:0),right:x+(this.textAlign==='right'?0:this.textAlign==='center'?wid/2:wid)});return orig.apply(this,arguments);};
   try{newsStudio.renderAt(time);}finally{ctx.fillText=orig;}
   frames.push(items);
  }
  newsStudio.renderAt(5.5);const before=canvas.toDataURL();
  document.querySelector('#safeGuide').checked=true;document.querySelector('#safeGuide').dispatchEvent(new Event('change'));
  newsStudio.renderAt(5.5);
  return {info,frames,unchanged:before===canvas.toDataURL(),visible:document.querySelector('#safeOverlay').style.display};
 });
 assert.equal(result.info.width,1080);assert.equal(result.info.height,1920);
 assert.equal(result.visible,'block');assert.ok(result.unchanged,'preview guides must not become encoded pixels');
 for(const frame of result.frames)for(const item of frame){
  assert.ok(item.left>=139&&item.right<=901,JSON.stringify(item));
  assert.ok(item.y>=220&&item.y<1560,JSON.stringify(item));
  if(item.y>600)assert.ok(item.right<=831,JSON.stringify(item));
 }
});
