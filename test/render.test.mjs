import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {effectsWav} from '../sound.mjs';
import {renderVideo,toSrt} from '../render.mjs';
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
