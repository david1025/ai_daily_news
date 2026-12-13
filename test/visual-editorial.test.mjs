import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launchBrowser} from '../browser.mjs';

test('text, media and comparison scenes render impact only when supplied',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 const news=await page.evaluate(()=>{
  const image=document.createElement('canvas').toDataURL();
  const facts={headline:'离线会议助手开放内测',summary:'桌面端先开放。',source:'模拟来源',duration:8};
  const comparison={label:'处理时间',unit:'秒',rows:[{label:'甲',value:2},{label:'乙',value:3}]};
  return [{},{image},{comparison},{image,comparison,layout:'brief'}]
   .flatMap(extra=>['','移动用户暂时无法使用。'].map(impact=>({...facts,...extra,impact})));
 });
 for(const format of ['landscape','portrait']){
  const scenes=await page.evaluate(async project=>{
   const studio=window.newsStudio,info=await studio.load(project);
   const ctx=document.getElementById('screen').getContext('2d'),draw=ctx.fillText;
   const result=[];
   try{
    for(const [i,l] of info.layouts.entries()){
     const copy=[];
     ctx.fillText=function(s,...args){copy.push(s);return draw.call(this,s,...args);};
     await studio.renderAtAsync(info.scenes[i+1].start+2.5);
     result.push({copy,mode:l.mode,width:l.contentWidth,cardHeight:l.cardHeight});
    }
   }finally{ctx.fillText=draw;}
   return result;
  },{format,news});
  for(const [i,{copy,mode,width,cardHeight}] of scenes.entries()){
   const n=news[i];
   assert.equal(mode,['brief','media','compare','brief'][Math.floor(i/2)]);
   for(const fact of [n.headline,n.summary,'来源：'+n.source])assert.ok(copy.includes(fact));
   assert.doesNotMatch(copy.join(''),/NEWS FLASH|全球人工智能动态|为什么值得关注|素材 1/);
   assert.equal(copy.filter(s=>s==='影响').length,n.impact?1:0);
   if(n.impact)assert.equal(copy.filter(s=>s===n.impact).length,1);
   if(mode==='brief'&&!n.impact){
    assert.equal(cardHeight,0);
    assert.equal(width,format==='portrait'?948:1740);
   }
   if(mode==='compare')assert.ok(copy.includes('处理时间'));
  }
 }
});

test('long briefs stay above captions and break before a whole percentage or punctuation group',async t=>{
 const browser=await launchBrowser();
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 const news=[{headline:'题'.repeat(64),summary:'事'.repeat(120),impact:'影'.repeat(65),source:'源'.repeat(55),duration:10}];
 for(const format of ['landscape','portrait']){
  const {layout:l}=await page.evaluate(project=>window.newsStudio.load(project),{format,news});
  assert.ok(l.titleBottom<l.sourceY&&l.sourceBottom<l.summaryY);
  assert.ok(l.summaryBottom<=l.contentBottom&&l.cardBottom<=l.contentBottom);
  assert.ok(l.impactBottom<=l.cardBottom&&l.contentBottom+25<=l.captionTop);
  if(format==='portrait')assert.ok(l.summaryBottom<l.cardY);
  else assert.ok(l.margin+l.contentWidth<l.cardX);
 }
 const {amount,punctuation}=await page.evaluate(()=>{
  const ctx=document.getElementById('screen').getContext('2d');
  wrap('测试',500,40,500);
  const fit=s=>ctx.measureText(s).width+0.1;
  return {amount:wrap('变化幅度4.69%，',fit('变化幅度4.69'),40,500),
   punctuation:wrap('首批内测，随后开放。',fit('首批内测'),40,500)};
 });
 assert.ok(amount.includes('4.69%，'));
 assert.ok(punctuation.every(line=>!line.match(/^[，。]/)));
});
