import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStudio} from '../studio.mjs';
test('project capability, revision conflict, voice/render lifecycle',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-'));
  let lastAudio;
  const studio=createStudio({root,voice:async(p,{folder,onProgress})=>{await writeFile(join(folder,'narration.wav'),'voice');onProgress({completed:1,total:1});return {project:p};},render:async({output,onProgress,audio})=>{lastAudio=audio;await writeFile(output,'video');await writeFile(output.replace('.mp4','.srt'),'caption');onProgress({frame:60,frames:60});}});
  const key='a'.repeat(64),other='b'.repeat(64);
  const p={date:'2026-12-10',news:[{headline:'测试',source:'来源',url:'https://example.com',duration:8,narration:'测试。'}]};
  const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,key,...body})}));
  const read=async()=>await (await req('read')).json();
  try{
    await studio.saveAgent(key,p);await assert.rejects(studio.saveAgent(key,p),/不可覆盖/);
    assert.equal((await (await req('read',{key:other})).json()).state,null);
    assert.equal((await req('save',{revision:0,project:p})).status,400);
    assert.equal((await req('start',{revision:1,kind:'full',provider:'edge'})).status,400);
    assert.equal((await req('start',{revision:1,kind:'full',provider:'macos'})).status,200);
    let s;for(let i=0;i<100;i++){s=await read();if(s.job.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
    assert.equal(s.job.status,'succeeded');assert.equal(s.state.revision,2);assert.ok(s.state.hasAudio&&s.state.hasVideo);
    assert.equal(await (await req('download',{name:'daily-news.mp4'})).text(),'video');
    assert.ok(lastAudio?.endsWith('narration.wav'));
    assert.equal((await req('start',{revision:2,kind:'render',silent:true})).status,200);
    for(let i=0;i<100;i++){s=await read();if(s.job.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
    assert.equal(s.job.status,'succeeded');assert.equal(lastAudio,undefined);
    assert.equal((await req('download',{name:'../../secret'})).status,400);
    const updated=await (await req('save',{revision:2,project:{...s.state.project,subtitle:'修改'}})).json();
    assert.equal(updated.state.hasAudio,false);assert.equal(updated.state.hasVideo,false);
  }finally{studio.close();await rm(root,{recursive:true,force:true});}
});

test('full job preserves generated voice when MP4 render fails',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-voice-retain-'));
  const studio=createStudio({root,voice:async(p,{folder})=>{await writeFile(join(folder,'narration.wav'),'voice');return {project:p};},render:async()=>{throw Error('test render failed');}});
  const key='c'.repeat(64),p={date:'2026-12-10',news:[{headline:'测试',source:'来源',url:'https://example.com',duration:8,narration:'测试。'}]};
  const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,key,...body})}));
  try{
    await studio.saveAgent(key,p);assert.equal((await req('start',{revision:1,kind:'full',provider:'macos'})).status,200);
    let s;for(let i=0;i<100;i++){s=await (await req('read')).json();if(s.job.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
    assert.equal(s.job.status,'failed');assert.equal(s.state.revision,2);assert.equal(s.state.hasAudio,true);assert.equal(s.state.hasVideo,false);assert.equal(await (await req('download',{name:'narration.wav'})).text(),'voice');
  }finally{studio.close();await rm(root,{recursive:true,force:true});}
});
