import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {renderVideo,toSrt} from '../render.mjs';
test('SRT milliseconds',()=>assert.match(toSrt([{start:3.5,end:4.75,text:'新闻'}]),/00:00:03,500 --> 00:00:04,750/));
test('offline MP4 is 1080P and true 60fps',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'news-smoke-'));
  try{
    const out=join(folder,'smoke.mp4');
    const result=await renderVideo({project:{date:'2026-12-10',news:[{headline:'测试',duration:6,narration:'测试字幕。'}]},output:out,maxFrames:60});
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,avg_frame_rate,nb_frames','-of','json',out],{encoding:'utf8'})).streams[0];
    assert.equal(result.frames,60);assert.equal(probe.codec_name,'h264');assert.equal(probe.width,1920);assert.equal(probe.height,1080);assert.equal(probe.avg_frame_rate,'60/1');assert.equal(Number(probe.nb_frames),60);
  }finally{await rm(folder,{recursive:true,force:true});}
});
