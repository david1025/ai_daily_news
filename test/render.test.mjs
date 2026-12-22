import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {effectsWav} from '../sound.mjs';
import {renderVideo,toSrt} from '../render.mjs';
import {launchBrowser} from '../browser.mjs';
import {pathToFileURL,fileURLToPath} from 'node:url';
test('SRT milliseconds',()=>assert.match(toSrt([{start:3.5,end:4.75,text:'新闻'}]),/00:00:03,500 --> 00:00:04,750/));
test('offline MP4 is 1080P and true 60fps',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'news-smoke-'));
  try{
    const out=join(folder,'smoke.mp4');
    const voice=join(folder,'voice.wav');await writeFile(voice,effectsWav({scenes:[{start:0}]},1));
    const music='data:audio/wav;base64,'+(await readFile(voice)).toString('base64');
    const result=await renderVideo({project:{date:'2026-12-10',sound:{effects:true,music,volume:.12},news:[{headline:'测试',duration:6,narration:'测试字幕。'}]},output:out,audio:voice,maxFrames:60});
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,avg_frame_rate,nb_frames','-of','json',out],{encoding:'utf8'})).streams[0];
    assert.equal(result.frames,60);assert.equal(probe.codec_name,'h264');assert.equal(probe.width,1920);assert.equal(probe.height,1080);assert.equal(probe.avg_frame_rate,'60/1');assert.equal(Number(probe.nb_frames),60);
    const audioProbe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=codec_name','-of','json',out],{encoding:'utf8'})).streams[0];assert.equal(audioProbe.codec_name,'aac');
    for(const [format,w,h] of [['landscape',1920,1080],['portrait',1080,1920]]){const png=await readFile(result.covers[format]);assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);}
  }finally{await rm(folder,{recursive:true,force:true});}
});

test('floating captions remain visible over the news scene, with narration fallback',async()=>{
 const browser=await launchBrowser();
 try{const page=await browser.newPage({viewport:{width:1920,height:1080}});await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
 const info=await page.evaluate(async()=>window.newsStudio.load({date:'2026-12-11',brand:'0xAI',accent:'brand',format:'landscape',news:[{category:'测试',headline:'测试标题',summary:'测试摘要',impact:'不能变成字幕的画面观点',source:'测试来源',duration:8,narration:'这是一句真正应该显示的独立口播字幕。'}]}));
 assert.ok(info.captions.some(q=>q.text.includes('真正应该显示的独立口播字幕')));assert.ok(info.captions.every(q=>!q.text.includes('不能变成字幕的画面观点')));
 await page.evaluate(()=>window.newsStudio.renderAt(4.6));
 const count=await page.evaluate(()=>{const c=document.getElementById('screen'),g=c.getContext('2d'),d=g.getImageData(250,780,1420,180).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]>205&&d[i+1]>205&&d[i+2]>205)n++;return n;});
 assert.ok(count>100,'subtitle overlay should render visible white glyphs, found '+count);
 }finally{await browser.close();}
});

test('placeholder cues are suppressed and no visual-copy subtitle fallback is generated',async()=>{
 const browser=await launchBrowser();
 try{const page=await browser.newPage();await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);const info=await page.evaluate(async()=>window.newsStudio.load({date:'2026-12-11',news:[{headline:'标题',summary:'画面摘要',impact:'画面观点',duration:8,narration:'',cues:[{start:0,end:2,text:'我是字幕'}]}]}));assert.equal(info.captions.length,0);}finally{await browser.close();}
});


test('news scene uses consistent safe margins and a calmer cross-dissolve',async()=>{
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  const base={date:'2026-12-11',brand:'0xAI',accent:'brand',format:'landscape',news:[{category:'模型动态',headline:'第一条新闻标题',summary:'已经核实的新闻事实。',impact:'这件事值得关注的原因。',source:'官方新闻稿',duration:8,narration:'这是一段独立的新闻口播内容。'},{category:'产品更新',headline:'第二条新闻标题',summary:'另一条已核实的新闻事实。',impact:'另一个值得关注的角度。',source:'产品官方博客',duration:8,narration:'这是第二段独立的新闻口播内容。'}]};
  const landscape=await page.evaluate(p=>window.newsStudio.load(p),base);
  assert.equal(landscape.layout.categoryGap,36,'category label should sit clear of the header rule');
  assert.equal(landscape.layout.sourceGap,28,'source should be separated from the card');
  assert.equal(landscape.layout.rightMargin,90,'right card should share the 90px safe margin');
  assert.equal(landscape.layout.margin,90,'left content should share the same safe margin');
  assert.ok(landscape.layout.sourceY+2*23*1.2<landscape.layout.footerLineY-70,'source text should stay clear of the footer safe area');
  assert.equal(landscape.transitionSeconds,.82,'news transitions should be a deliberate cross-dissolve, not a hard cut');
  for(const time of [3.5,3.7,3.91,4.1,11.5,11.8])await page.evaluate(t=>window.newsStudio.renderAt(t),time);
  const portrait=await page.evaluate(p=>window.newsStudio.load({...p,format:'portrait'}),base);
  assert.equal(portrait.layout.categoryGap,44,'portrait label should keep its existing generous header gap');
  assert.equal(portrait.layout.rightMargin,180,'portrait card stays within the experimentally validated margins');
  assert.ok(portrait.layout.sourceY<portrait.layout.footerLineY-100,'portrait source should stay clear of the footer');
 }finally{await browser.close();}
});

test('dense bilingual news uses measured non-overlapping content and caption zones in both formats',async()=>{
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  const n={category:'市场与算力',headline:'AI 交易降温：纳指跌 3%，英伟达回吐涨幅，更多重要市场动态',summary:'12 月 10 日美股收盘，纳指跌 3.03%，费城半导体指数跌 4.69%，英伟达跌超 5%，逼近年内低点；Nscale 暂停与 Anthropic 相关的 450 亿美元数据中心，被视为抛售导火索之一。',impact:'算力扩张的融资链条，正成为 AI 股价最直接的杀跌理由。'+ '持续关注市场变化。'.repeat(4),source:'CNBC 美股收盘报道（2026-12-11 10:21 北京时间更新）· 财联社早报',narration:'今天 Anthropic 和 DeepSeek API 有新的动态，以下是重要的市场消息。',duration:12,comparison:{label:'12 月 10 日收盘跌幅',unit:'%',rows:[{label:'纳斯达克',value:3.03},{label:'费城半导体',value:4.69},{label:'英伟达',value:5},{label:'其他示例',value:1}]}};
  for(const format of ['landscape','portrait']){
   const info=await page.evaluate(p=>window.newsStudio.load(p),{format,date:'2026-12-11',news:[n]});
   const l=info.layout;assert.ok(l.summaryBottom+17<=l.dividerY);assert.ok(l.dividerY+17<=l.impactY);
   assert.ok(l.impactBottom<=l.contentBottom+.01);assert.ok(l.sourceBottom<=l.contentBottom+.01);
   assert.ok(l.contentBottom+25<=l.captionTop);assert.equal(l.footerLineY-l.captionBottom,18);
   assert.ok(l.titleBottom<l.summaryY);assert.ok(l.impact.lines.length>0);assert.ok(l.summary.lines.length>0);
   assert.ok(l.summary.lines.some(x=>x.includes('Anthropic'))||l.summary.truncated);
   if(format==='portrait')assert.ok(l.sourceBottom<l.summaryY);
   assert.ok(info.captions.some(q=>q.text.includes('Anthropic')));
   await page.evaluate(()=>window.newsStudio.renderAt(5));
  }
 }finally{await browser.close();}
});

test('intro reveals the animated logo first, then title and subtitle',async()=>{
 const browser=await launchBrowser();
 try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  await page.evaluate(()=>window.newsStudio.load({date:'2026-12-11',brand:'0xAI',subtitle:'每天几分钟，了解 AI 新动态',news:[{headline:'测试',duration:6}]}));
  const bright=async t=>page.evaluate(async t=>{await window.newsStudio.renderAt(t);const c=document.getElementById('screen'),g=c.getContext('2d'),d=g.getImageData(650,340,620,190).data;let count=0;for(let i=0;i<d.length;i+=4)if(d[i]>190&&d[i+1]>190&&d[i+2]>190)count++;return count;},t);
  const early=await bright(.45),late=await bright(2.1);
  assert.ok(late>early+120,'headline should fade in only after the logo typing reveal');
  const a=await page.evaluate(async()=>{await window.newsStudio.renderAt(.2);return document.getElementById('screen').toDataURL();});
  const b=await page.evaluate(async()=>{await window.newsStudio.renderAt(.9);return document.getElementById('screen').toDataURL();});
  assert.notEqual(a,b,'intro background animation should move between frames');
 }finally{await browser.close();}
});
test('MP4 export includes original background music by default even without narration',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'news-default-bgm-'));
 try{
  const out=join(folder,'bgm.mp4');
  const result=await renderVideo({project:{date:'2026-12-11',news:[{headline:'无口播也有音乐',duration:6}]},output:out,maxFrames:60});
  assert.equal(result.audio,true);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=codec_name','-of','json',out],{encoding:'utf8'})).streams[0];
  assert.equal(probe.codec_name,'aac');
 }finally{await rm(folder,{recursive:true,force:true});}
});


test('voiced bookends share the absolute subtitle timeline in both formats',async()=>{
 const browser=await launchBrowser();
 try{const page=await browser.newPage();await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
 const result=await page.evaluate(async()=>{
  const bookends={intro:{duration:6,cues:[{start:1.35,end:4,text:'欢迎收看'}]},outro:{duration:5,cues:[{start:.85,end:3,text:'下期见'}]}};
  const p={date:'2026-12-14',bookends,news:[{headline:'测试',duration:8,narration:'正文。',cues:[{start:1,end:3,text:'正文。'}]}]};
  const landscape=await window.newsStudio.load(p),portrait=await window.newsStudio.load({...p,format:'portrait'});
  const ctx=document.getElementById('screen').getContext('2d'),fill=ctx.fillText,labels=[];
  ctx.fillText=function(s){labels.push(s);return fill.apply(this,arguments);};
  try{window.newsStudio.renderAt(7);}finally{ctx.fillText=fill;}
  return {landscape,portrait,labels};
 });
 assert.equal(result.landscape.duration,19);assert.deepEqual(result.landscape.captions,result.portrait.captions);
 assert.deepEqual(result.landscape.captions,[{start:1.35,end:4,text:'欢迎收看'},{start:7,end:9,text:'正文。'},{start:14.85,end:17,text:'下期见'}]);
 assert.ok(result.labels.some(s=>s.includes('/ 日报')));assert.ok(!result.labels.some(s=>s.includes('/ 早报')));
 }finally{await browser.close();}
});


test('reported phrase is a single timed caption in landscape and portrait, both headers say daily',async()=>{
 const browser=await launchBrowser();
 try{const page=await browser.newPage();await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
 const result=await page.evaluate(async()=>{
  const narration='WorkBuddy Code，整条博文只有一句话，没有解释原因和范围。';
  const p={date:'2026-12-14',news:[{headline:'测试',duration:10,narration}]},out=[];
  for(const format of ['landscape','portrait']){
   const info=await window.newsStudio.load({...p,format});
   const ctx=document.getElementById('screen').getContext('2d'),fill=ctx.fillText,labels=[];
   ctx.fillText=function(s){labels.push(s);return fill.apply(this,arguments);};
   try{window.newsStudio.renderAt(5);}finally{ctx.fillText=fill;}
   out.push({info,labels});
  }
  return out;
 });
 for(const {info,labels} of result){
  assert.equal(info.captions.length,1);
  assert.ok(info.captions[0].text.includes('一句话'));
  assert.ok(labels.some(s=>s.includes('/ 日报')));
  assert.ok(!labels.some(s=>s.includes('…')));
 }
 }finally{await browser.close();}
});
