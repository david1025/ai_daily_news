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
  assert.equal(portrait.layout.rightMargin,66,'portrait layout should keep equal side safe margins');
  assert.ok(portrait.layout.sourceY<portrait.layout.footerLineY-100,'portrait source should stay clear of the footer');
 }finally{await browser.close();}
});
