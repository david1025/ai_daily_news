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
  const sample=async t=>page.evaluate(async t=>{await window.newsStudio.renderAtAsync(t);return [...document.querySelector('canvas').getContext('2d').getImageData(1490,480,1,1).data];},t);
  const red=await sample(4.2),blue=await sample(5.2);
  assert.ok(red[0]>red[2]+80,'red frame '+red);
  assert.ok(blue[2]>blue[0]+80,'blue frame '+blue);
  await page.evaluate(p=>window.newsStudio.load({...p,format:'portrait'}),prepared);
  const portrait=async t=>page.evaluate(async t=>{
   await window.newsStudio.renderAtAsync(t);
   return [...document.querySelector('canvas').getContext('2d').getImageData(540,900,1,1).data];
  },t);
  const before=await portrait(5.5),portraitRed=await portrait(7.05),portraitBlue=await portrait(7.75);
  assert.ok(before[0]<100,'clip must not appear during the headline shot');
  assert.ok(portraitRed[0]>portraitRed[2]+80,'portrait cut starts playback from the source in point');
  assert.ok(portraitBlue[2]>portraitBlue[0]+80,'portrait offline video advances using the same shot clock');
 }finally{if(browser)await browser.close();await rm(folder,{recursive:true,force:true});}
});
