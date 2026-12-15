import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStudio,estimateSpeechDuration,normalizeProject} from '../studio.mjs';
import {audioArgs,builtInMusicWav} from '../sound.mjs';
import {readFile} from 'node:fs/promises';

test('sound-only saves preserve narration and captions, and the renderer receives saved mix settings',async()=>{
 const root=await mkdtemp(join(tmpdir(),'studio-sound-'));
 const key='1'.repeat(64),cue={start:.85,end:2.15,text:'测试口播。'};
 let synthesized=0;const mixes=[];
 const studio=createStudio({root,voice:async(p,{folder})=>{
   synthesized++;await writeFile(join(folder,'narration.wav'),'original voice');
   return {project:{...p,news:[{...p.news[0],duration:10,cues:[cue]}]}};
 },render:async({project,output,audio})=>{
   assert.equal(await readFile(audio,'utf8'),'original voice');
   assert.equal(project.news[0].duration,10);assert.deepEqual(project.news[0].cues,[cue]);
   const folder=join(output,'..');
   const mix=await audioArgs({project,info:{scenes:[]},duration:17,voice:audio,folder});
   if(mix.tracks.includes('music'))assert.ok((await readFile(join(folder,'music-0xai-original.wav'))).equals(builtInMusicWav('calm')));
   mixes.push(mix);await writeFile(output,'video');
 }});
 const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,key,...body})}));
 const read=async()=>await (await req('read')).json();
 async function finish(kind,revision){
   assert.equal((await req('start',{kind,revision,provider:'macos'})).status,200);
   for(let i=0;i<100;i++){
     const r=await read();
     if(r.job.status!=='running'){assert.equal(r.job.status,'succeeded',r.job.error);return r.state;}
     await new Promise(r=>setTimeout(r,10));
   }
   assert.fail('job did not finish');
 }
 async function saveSound(state,sound){
   const response=await req('save',{revision:state.revision,project:{...state.project,sound}});
   assert.equal(response.status,200);return (await response.json()).state;
 }
 try{
   await studio.saveAgent(key,{date:'2026-12-13',news:[{headline:'测试新闻',source:'示例来源',url:'https://example.com/news',narration:cue.text}]});
   const initial=(await read()).state;
   assert.deepEqual(initial.project.sound,{effects:true,musicEnabled:true,preset:'morning',music:'',volume:.28,musicName:''});
   let s=await finish('voice',initial.revision);
   s=await saveSound(s,{musicEnabled:true,effects:false,preset:'calm',volume:.08});
   assert.equal(s.hasAudio,true);assert.equal((await read()).state.project.sound.preset,'calm');
   s=await finish('render',s.revision);
   assert.equal(s.hasVideo,true);
   assert.deepEqual(mixes[0].tracks,['voice','music']);assert.match(mixes[0].map.join(' '),/volume=0\.08/);
   s=await saveSound(s,{musicEnabled:false,effects:false,preset:'pulse',volume:0});
   assert.equal(s.hasAudio,true);assert.equal(s.hasVideo,false);
   assert.equal((await read()).state.project.sound.musicEnabled,false);
   s=await finish('render',s.revision);assert.deepEqual(mixes[1].tracks,['voice']);assert.equal(synthesized,1);
   const edited=await req('save',{revision:s.revision,project:{...s.project,news:[{...s.project.news[0],narration:'真正修改了口播。',cues:[]}]}});
   assert.equal(edited.status,200);assert.equal((await edited.json()).state.hasAudio,false);
 }finally{studio.close();await rm(root,{recursive:true,force:true});}
});
test('project capability, revision conflict, voice/render lifecycle',async()=>{
  const root=await mkdtemp(join(tmpdir(),'studio-'));
  let lastAudio;
  const studio=createStudio({root,voice:async(p,{folder,onProgress})=>{await writeFile(join(folder,'narration.wav'),'voice');onProgress({completed:1,total:1});return {project:p};},render:async({output,onProgress,audio})=>{lastAudio=audio;await writeFile(output,'video');await writeFile(output.replace('.mp4','.srt'),'caption');onProgress({frame:60,frames:60});}});
  const key='a'.repeat(64),other='b'.repeat(64);
  const p={date:'2026-12-10',news:[{headline:'测试',source:'来源',url:'https://example.com',duration:8,narration:'测试。'}]};
  const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,key,...body})}));
  const read=async()=>await (await req('read')).json();
  try{
    Object.freeze(p.news[0]);Object.freeze(p.news);Object.freeze(p);
    await studio.saveAgent(key,p);await assert.rejects(studio.saveAgent(key,p),/不可覆盖/);
    assert.equal((await (await req('read',{key:other})).json()).state,null);
    assert.equal((await req('save',{revision:0,project:p})).status,400);
    assert.equal((await req('start',{revision:1,kind:'full',provider:'edge'})).status,400);
    assert.equal((await req('start',{revision:1,kind:'full',provider:'macos'})).status,200);
    let s;for(let i=0;i<100;i++){s=await read();if(s.job.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
    assert.equal(s.job.status,'succeeded');assert.equal(s.state.revision,2);assert.ok(s.state.hasAudio&&s.state.hasVideo);
    const videoResponse=await req('download',{name:'daily-news.mp4'});
    assert.match(videoResponse.headers.get('content-disposition'),/^attachment; filename="0xAI-daily-news_2026-12-10_16x9_\d{8}-\d{6}\.mp4"$/);
    assert.equal(await videoResponse.text(),'video');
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

test('project library lists saved projects newest first without exposing project contents',async()=>{
 const root=await mkdtemp(join(tmpdir(),'studio-library-')),studio=createStudio({root}),a='d'.repeat(64),b='e'.repeat(64);
 const req=()=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'list'})}));
 try{const p={date:'2026-12-10',news:[{headline:'历史节目A',summary:'事实',impact:'观点',narration:'这是一段口播内容。',source:'来源',url:'https://example.com',duration:8}]};await studio.saveAgent(a,p);await new Promise(r=>setTimeout(r,5));await studio.saveAgent(b,{...p,date:'2026-12-11',news:[{...p.news[0],headline:'历史节目B'}]});const response=await req(),body=await response.json();assert.equal(response.status,200);assert.deepEqual(body.projects.map(x=>x.key),[b,a]);assert.equal(body.projects[0].title,'历史节目B');assert.equal(body.projects[0].newsCount,1);assert.equal('project' in body.projects[0],false);}finally{studio.close();await rm(root,{recursive:true,force:true});}
});
test('speech duration is estimated from narration length and clamped',()=>{assert.equal(estimateSpeechDuration('短消息。'),6);assert.ok(estimateSpeechDuration('这是一个较长的人工智能模型发布消息，包含核心能力、开放范围、发布时间和实际应用影响。')>estimateSpeechDuration('模型发布。'));assert.equal(estimateSpeechDuration('人工智能'.repeat(500)),180);});


test('TTS keys are saved in the DSH credential store and reused without exposing their values',async()=>{
 const root=await mkdtemp(join(tmpdir(),'studio-tts-')),values=new Map();let usedToken;
 const credentials={
  async resolve(ref){const value=values.get(ref);return value?{value,source:'file'}:undefined;},
  async describe(ref){const value=values.get(ref);return value?{configured:true,source:'file',masked:ref==='QWEN_TTS_API_KEY'?'sk-sp-••••5678':'sk-••••',writable:true}:{configured:false,writable:true};},
  async set(ref,value){values.set(ref,value);},
  async unset(ref){values.delete(ref);}
 };
 const studio=createStudio({root,credentials,voice:async(p,{folder,token})=>{usedToken=token;await writeFile(join(folder,'narration.wav'),'voice');return {project:p};}});
 const key='f'.repeat(64),p={date:'2026-12-11',news:[{headline:'测试新闻',summary:'测试事实',impact:'测试观点',narration:'这是测试口播。',source:'官方来源',url:'https://example.com/news',duration:8}]};
 const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...body})}));
 try{
  const initial=await (await req('ttsSettingsRead')).json();assert.equal(initial.credentials.plan.configured,false);
  const savedResponse=await req('ttsSettingsSave',{provider:'qwen',token:'sk-sp-test123456'}),saved=await savedResponse.json();
  assert.equal(savedResponse.status,200);assert.equal(saved.credentials.plan.configured,true);assert.equal(saved.credentials.plan.source,'file');assert.equal(JSON.stringify(saved).includes('sk-sp-test123456'),false);
  await req('ttsSettingsSave',{provider:'qwen-pay',token:'sk-ws-test123456'});
  const both=await (await req('ttsSettingsRead')).json();assert.equal(both.credentials.plan.configured,true);assert.equal(both.credentials.pay.configured,true);
  await req('ttsSettingsSave',{provider:'qwen',token:''});assert.equal(values.get('QWEN_TTS_API_KEY'),'sk-sp-test123456','blank save must not overwrite the saved key');
  await studio.saveAgent(key,p);
  const started=await req('start',{key,revision:1,kind:'voice',provider:'qwen',allowNetwork:true});assert.equal(started.status,200);
  let state;for(let i=0;i<100;i++){state=await (await req('read',{key})).json();if(state.job.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(state.job.status,'succeeded');assert.equal(usedToken,'sk-sp-test123456');
  const before=globalThis.fetch;
  try{
   let calls=0;
   globalThis.fetch=async()=>{calls++;return calls===1?Response.json({output:{audio:{url:'https://example.com/audio.wav'}}}):new Response(Buffer.from([73,68,51,4,0,0,0,0,0,0,255,251,144,100]));};
   const preview=await req('qwenPreview',{provider:'qwen',voice:'longanhuan_v3.6',allowNetwork:true});
   assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'audio/mpeg');assert.equal(calls,2);
   assert.equal(Buffer.from(await preview.arrayBuffer()).subarray(0,3).toString(),'ID3');
   const bad=await req('qwenPreview',{provider:'qwen',voice:'qwen-audio-3.0-tts-plus',allowNetwork:true});assert.equal(bad.status,400);assert.match((await bad.json()).error,/不是音色/);assert.equal(calls,2);
  }finally{globalThis.fetch=before;}
  const deleted=await (await req('ttsSettingsDelete',{provider:'qwen'})).json();assert.equal(deleted.credentials.plan.configured,false);assert.equal(deleted.credentials.pay.configured,true);assert.equal(values.has('QWEN_TTS_API_KEY'),false);
 }finally{studio.close();await rm(root,{recursive:true,force:true});}
});


test('voiced bookends survive server normalization while legacy projects stay unchanged',()=>{
 const raw={date:'2026-12-14',news:[{headline:'测试',duration:6}]};
 const bookends={intro:{duration:6,cues:[{start:1.35,end:4,text:'欢迎收看'}]},outro:{duration:5,cues:[{start:.85,end:3,text:'下期见'}]}};
 assert.equal(normalizeProject(raw).bookends,undefined);
 assert.deepEqual(normalizeProject({...raw,bookends}).bookends,bookends);
});

test('long story normalization preserves measured shot starts and late captions',()=>{
 const p=normalizeProject({date:'2026-12-15',news:[{headline:'专题',duration:120,shots:[{headline:'发布',summary:'事实一',narration:'第一段。'},{headline:'性能',summary:'事实二',narration:'第二段。'}],shotStarts:[0,65],cues:[{start:65,end:110,text:'第二段。'}]}]});
 assert.equal(p.news[0].duration,120);assert.deepEqual(p.news[0].shotStarts,[0,65]);assert.equal(p.news[0].narration,'第一段。\n第二段。');assert.equal(p.news[0].cues.length,1);
});
