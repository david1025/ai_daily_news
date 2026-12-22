import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {launchBrowser} from '../browser.mjs';
import {normalizeVideoAssets} from '../video.mjs';
test('embedded official clip changes actual canvas pixels during offline render',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'daily-news-video-'));let browser;
 try{
  const clip=join(folder,'clip.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=red:s=320x180:r=30:d=1','-f','lavfi','-i','color=c=blue:s=320x180:r=30:d=1','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-pix_fmt','yuv420p',clip]);
  const project={date:'2026-12-10',news:[{headline:'Official video',duration:6,layout:'feature',assets:[{video:'data:video/mp4;base64,'+(await readFile(clip)).toString('base64'),description:'demo'}]}]};
  const prepared=await normalizeVideoAssets(project,{folder});
  assert.match(prepared.news[0].assets[0].video,/^data:video\/webm;base64,/);
  browser=await launchBrowser();const page=await browser.newPage();
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  await page.evaluate(p=>window.newsStudio.load(p),prepared);
  const sample=async t=>page.evaluate(async t=>{await window.newsStudio.renderAtAsync(t);return [...document.querySelector('canvas').getContext('2d').getImageData(960,250,1,1).data];},t);
  const held=await sample(4.66),red=await sample(5.05),blue=await sample(6.2);
  assert.ok(held[0]>held[2]+50,"the in point remains visible under the title "+held);
  assert.ok(red[0]>red[2]+80,'red frame '+red);
  assert.ok(blue[2]>blue[0]+80,'blue frame '+blue);
  await page.evaluate(p=>window.newsStudio.load({...p,format:'portrait'}),prepared);
  const portrait=async t=>page.evaluate(async t=>{
   await window.newsStudio.renderAtAsync(t);
   return [...document.querySelector('canvas').getContext('2d').getImageData(540,660,1,1).data];
  },t);
  const portraitRed=await portrait(5.05),portraitBlue=await portrait(6.2);
  assert.ok(portraitRed[0]>portraitRed[2]+80,'portrait media starts playback from the source in point');
  assert.ok(portraitBlue[2]>portraitBlue[0]+80,'portrait offline video advances using the same shot clock');
 }finally{if(browser)await browser.close();await rm(folder,{recursive:true,force:true});}
});

test('offline export encodes just the selected range, preserves saved trims, and distinguishes reused source clips',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'daily-news-trim-'));let browser;
 try{
  const clip=join(folder,'clip.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=red:s=160x90:r=25:d=30','-f','lavfi','-i','color=c=blue:s=160x90:r=25:d=31','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-pix_fmt','yuv420p',clip]);
  const video='data:video/mp4;base64,'+(await readFile(clip)).toString('base64');
  const asset=(start,end)=>({video,start,end,description:'demo'});
  const project={date:'2026-12-19',news:[{headline:'选中区间',duration:6,narration:'测试新闻字幕。',assets:[asset(30,55)]},{headline:'另一段',duration:6,assets:[asset(0,1),asset(30,55)]}]};
  const prepared=await normalizeVideoAssets(project,{folder});
  const first=prepared.news[0].assets[0], [red,blueCopy]=prepared.news[1].assets;
  assert.equal(project.news[0].assets[0].start,30);
  assert.equal(project.news[0].assets[0].end,55);
  assert.equal(first.start,0);assert.equal(first.end,25);
  assert.equal(first.video,blueCopy.video);
  assert.notEqual(first.video,red.video);
  const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',join(folder,'clip-0.webm')],{encoding:'utf8'}));
  assert.ok(duration>=25&&duration<25.3,'converted duration '+duration);
  browser=await launchBrowser();const page=await browser.newPage();
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  await page.evaluate(p=>window.newsStudio.load(p),prepared);
  const pixel=await page.evaluate(async()=>{await window.newsStudio.renderAtAsync(5.05);return Array.from(document.querySelector('canvas').getContext('2d').getImageData(960,480,1,1).data);});
  assert.ok(pixel[2]>pixel[0]+80,'first rendered frame comes from the selected blue range: '+pixel);
  await assert.rejects(normalizeVideoAssets({news:[{assets:[asset(90,100)]}]},{folder}),/第 1 条新闻，第 1 个素材视频转换失败.*所选区间内没有可用画面/);
 }finally{if(browser)await browser.close();await rm(folder,{recursive:true,force:true});}
});

test('native portrait footage fills the background; landscape and screenshot media remain contained',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'daily-news-portrait-video-'));let browser;
 try{
  const clip=join(folder,'portrait.webm');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=red:s=360x640:r=30:d=2','-c:v','libvpx','-pix_fmt','yuv420p',clip]);
  const video='data:video/webm;base64,'+(await readFile(clip)).toString('base64');
  browser=await launchBrowser();const page=await browser.newPage();
  await page.goto(pathToFileURL(fileURLToPath(new URL('../index.html',import.meta.url))).href);
  const result=await page.evaluate(async video=>{
    await newsStudio.load({format:'portrait',news:[{headline:'竖屏演示',duration:6,source:'官方',assets:[{video}]}]});
    const ctx=document.querySelector('#screen').getContext('2d'),orig=ctx.drawImage,rects=[];
    ctx.drawImage=function(_img,...coords){rects.push(coords);return orig.apply(this,arguments);};
    try{await newsStudio.renderAtAsync(5.4);}finally{ctx.drawImage=orig;}
    return rects;
  },video);
  assert.equal(result.length,1);assert.deepEqual(result[0],[0,0,1080,1920]);
 }finally{if(browser)await browser.close();await rm(folder,{recursive:true,force:true});}
});
