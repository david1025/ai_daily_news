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
 assert.ok(!strings(out.headline).includes('MODEL ONE'));assert.equal(out.headline.images.length,1);
 assert.ok(!strings(out.returned).includes('The facts'));assert.equal(out.returned.images.length,1);
 assert.ok(!strings(out.visual).includes('MODEL ONE')&&!strings(out.visual).includes('The facts'));
 assert.ok(strings(out.visual).includes('仍然播放原有字幕'));assert.ok(strings(out.visual).some(s=>s.includes('来源：Original PDF')));
 const [x,y,w,h]=out.visual.images[0];
 assert.ok(x<=25&&y>160&&x+w>=1055&&y+h<out.p.layout.captionTop);
 assert.ok(Math.abs(w/h-5)<1e-10,'an independent media shot must retain the full source aspect ratio');
 assert.equal(out.fadeOut.images.length,1);assert.ok(!strings(out.fadeOut).includes('MODEL TWO'));
 assert.ok(strings(out.gap).every(s=>!s.startsWith('MODEL')));
 assert.ok(!strings(out.fadeIn).includes('MODEL ONE')&&strings(out.fadeIn).includes('MODEL TWO'));
 assert.ok(strings(out.outro).includes('今日新闻速览结束'));
});
