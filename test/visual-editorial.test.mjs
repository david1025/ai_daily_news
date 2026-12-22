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
  return [{},{image,comparison},{image,comparison,layout:'compare'},{image,comparison,layout:'brief'}]
   .flatMap(extra=>['','移动用户暂时无法使用。'].map(impact=>({...facts,...extra,impact})));
 });
 for(const format of ['landscape','portrait']){
  const scenes=await page.evaluate(async project=>{
   const studio=window.newsStudio,info=await studio.load(project);
   const ctx=document.getElementById('screen').getContext('2d'),draw=ctx.fillText;
   const result=[];
   try{
    for(const [i,l] of info.layouts.entries()){
     const copy=[],images=[],drawImage=ctx.drawImage;
     ctx.drawImage=function(_asset,...rect){images.push(rect);return drawImage.apply(this,arguments);};
     ctx.fillText=function(s,...args){copy.push(s);return draw.call(this,s,...args);};
     await studio.renderAtAsync(info.scenes[i+1].start+2.5);
     ctx.drawImage=drawImage;
     result.push({copy,images,layout:l,mode:l.mode,width:l.contentWidth,cardHeight:l.cardHeight});
    }
   }finally{ctx.fillText=draw;}
   return result;
  },{format,news});
  for(const [i,{copy,images,layout,mode,width,cardHeight}] of scenes.entries()){
   const n=news[i];
   assert.equal(mode,['brief','media','compare','brief'][Math.floor(i/2)]);
   assert.ok(copy.includes('来源：'+n.source));
   if(mode==='media'){
    assert.equal(images.length,1);
    assert.ok(layout.mediaWidth>=(format==='portrait'?760:1800));
    assert.ok(layout.mediaBottom<layout.captionTop);
    assert.equal(copy.includes(n.headline),format==='portrait');
    assert.ok(!copy.includes('处理时间')&&!copy.includes('影响'));
    continue;
   }
   assert.equal(images.length,0);
   assert.ok(copy.includes(n.headline)&&copy.includes(n.summary));
   assert.doesNotMatch(copy.join(''),/NEWS FLASH|全球人工智能动态|为什么值得关注|素材 1/);
   assert.equal(copy.filter(s=>s==='影响').length,n.impact?1:0);
   if(n.impact)assert.equal(copy.filter(s=>s===n.impact).length,1);
   if(mode==='brief'&&!n.impact){
    assert.equal(cardHeight,0);
    assert.equal(width,format==='portrait'?690:1740);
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

test('topic switches shot visuals after 60 seconds in both formats without duplicating the news timeline',async t=>{
 const browser=await launchBrowser();t.after(()=>browser.close());const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 for(const format of ['landscape','portrait']){
  const result=await page.evaluate(async format=>{
   const studio=window.newsStudio,info=await studio.load({date:'2026-12-15',format,news:[{headline:'专题',summary:'主题',duration:120,source:'官方',shots:[{headline:'第一分镜',summary:'事实一',narration:'第一段。'},{headline:'第二分镜',summary:'事实二',narration:'第二段。'}],shotStarts:[0,70],cues:[{start:71,end:110,text:'第二段。'}]}]});
   const ctx=document.getElementById('screen').getContext('2d'),draw=ctx.fillText,copy=[];
   try{ctx.fillText=function(s,...args){copy.push(s);return draw.call(this,s,...args);};await studio.renderAtAsync(80);}
   finally{ctx.fillText=draw;}
   return {info,copy,project:studio.project()};
  },format);
  assert.equal(result.info.duration,127);assert.equal(result.info.scenes.length,3);assert.equal(result.info.visualScenes.length,4);assert.equal(result.info.visualScenes[2].start,73.5);
  assert.ok(result.copy.includes('第二分镜'));assert.ok(!result.copy.includes('第一分镜'));assert.ok(result.copy.includes('第二段。'));assert.equal(result.project.news[0].duration,120);
 }
});

test('each media story opens with its own title in both formats without repeating on asset or shot changes',async t=>{
 const browser=await launchBrowser();t.after(()=>browser.close());const page=await browser.newPage();
 await page.goto(new URL('../index.html',import.meta.url).href);
 for(const format of ['landscape','portrait']){
  const result=await page.evaluate(async format=>{
   const studio=window.newsStudio;
   const pic=color=>{const c=document.createElement('canvas');c.width=800;c.height=600;const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,800,600);return {image:c.toDataURL(),description:color};};
   const news=[
    {headline:'第一条标题',duration:8,assets:[pic('red'),pic('green')]},
    {headline:'第二条标题',duration:10,assets:[pic('blue'),pic('orange')],shots:[
     {headline:'媒体分镜一',summary:'第一段摘要',assetIndices:[0],narration:'第一分镜。'},
     {headline:'媒体分镜二',summary:'第二段摘要',assetIndices:[1],narration:'第二分镜。'}
    ],shotStarts:[0,5],cues:[{start:.2,end:1.2,text:'原口播字幕'}]},
    {headline:'纯文字标题',duration:6}
   ];
   const info=await studio.load({format,news}),ctx=document.getElementById('screen').getContext('2d'),draw=ctx.fillText;
   const first=info.scenes[1].start,second=info.scenes[2].start,third=info.scenes[3].start;
   const frames=[];
   for(const [i,t] of [first+.65,first+1.8,first+4,second+.05,second+.65,second+1.8,second+5.9,third+.9].entries()){
    const labels=[];
    ctx.fillText=function(s,x,y){labels.push({s,x,y,alpha:this.globalAlpha});return draw.apply(this,arguments);};
    try{if(i%2)await studio.renderAtAsync(t);else studio.renderAt(t);}finally{ctx.fillText=draw;}
    frames.push(labels);
   }
   return {frames,info};
  },format);
  const {frames,info}=result;
  const labels=i=>frames[i].map(x=>x.s);
  assert.ok(labels(0).includes('01  /  新闻速览')&&labels(0).includes('第一条标题'));
  assert.equal(labels(1).includes('第一条标题'),format==='portrait');assert.ok(labels(2).some(s=>s.includes('green')));
  assert.ok(!labels(3).includes('第二条标题'), 'old media fades before the new title');
  assert.ok(labels(4).includes('02  /  新闻速览')&&labels(4).includes('第二条标题'));
  assert.ok(!labels(4).includes('媒体分镜一')&&labels(4).includes('原口播字幕'));
  assert.ok(frames[4].find(x=>x.s==='第二条标题').y<info.layouts[1].captionTop);
  assert.ok(!labels(5).includes('第二条标题')&&!labels(6).includes('第二条标题'));
  if(format==='portrait'){assert.ok(labels(5).includes('媒体分镜一'));assert.ok(labels(6).includes('媒体分镜二'));}
  assert.ok(labels(6).some(s=>s.includes('orange')));
  assert.equal(labels(7).filter(s=>s==='纯文字标题').length,1);
  assert.ok(!labels(7).some(s=>s.includes('新闻速览')));
  assert.equal(info.duration,31);
  assert.deepEqual(info.captions,[{start:11.7,end:12.7,text:'原口播字幕'}]);
 }
});
