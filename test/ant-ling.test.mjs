import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ANT_LING_ENDPOINT,ANT_LING_MODEL,ANT_LING_VOICE,antLingSpeech,antLingVoice,validateAntLingToken} from '../ant-ling-tts.mjs';
import {synthesizeProject,wavFromPcm} from '../voice.mjs';
import {createStudio} from '../studio.mjs';

// Silent PCM fixtures only: no paid request or real speech synthesis.
const fixture=wavFromPcm(Buffer.alloc(24000*2));
const key='fake-ant-ling-token-unit-test';
test('Ant Ling uses official synchronous WAV API and selected voice',async()=>{
 const calls=[];
 const bytes=await antLingSpeech('人工智能新闻。',{token:' Bearer '+key,voice:'灵小锋',fetcher:async(url,options)=>{calls.push({url,options});return new Response(fixture,{headers:{'content-type':'audio/wav'}});}});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,ANT_LING_ENDPOINT);
 assert.equal(calls[0].options.redirect,'error');
 assert.equal(calls[0].options.headers.Authorization,'Bearer '+key);
 assert.deepEqual(JSON.parse(calls[0].options.body),{model:ANT_LING_MODEL,input:'人工智能新闻。',voice:'灵小锋',response_format:'wav',sample_rate:24000});
 assert.deepEqual(bytes,fixture);assert.equal(antLingVoice(''),ANT_LING_VOICE);
 assert.equal(validateAntLingToken(' "Bearer '+key+'" '),key);
 assert.throws(()=>validateAntLingToken('masked-****'),/掩码/);
 assert.throws(()=>antLingVoice(ANT_LING_MODEL),/模型名/);
});
test('Ant Ling rejects bad requests and invalid WAV; redacts key and never falls back',async()=>{
 let calls=0;
 const fetcher=async()=>{calls++;return Response.json({error:{message:'invalid '+key}},{status:401});};
 await assert.rejects(antLingSpeech('测试',{token:key,fetcher}),e=>e.message.includes('HTTP 401')&&e.message.includes('[已隐藏]')&&!e.message.includes(key));
 assert.equal(calls,1);
 await assert.rejects(antLingSpeech(' ',{token:key,fetcher}),/文本/);
 await assert.rejects(antLingSpeech('长'.repeat(2049),{token:key,fetcher}),/2048/);
 assert.equal(calls,1);
 await assert.rejects(antLingSpeech('测试',{token:key,fetcher:async()=>Response.json({error:'not audio'})}),/WAV/);
});
test('Ant Ling full voice route measures decoded WAV, bookends and subtitles',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'antling-voice-')),before=globalThis.fetch,calls=[];
 try{
  globalThis.fetch=async(url,options)=>{assert.equal(url,ANT_LING_ENDPOINT);calls.push(JSON.parse(options.body));return new Response(fixture);};
  const project={date:'2026-12-24',news:[{headline:'新闻',narration:'这是第一句。这是第二句。'}]};
  await assert.rejects(synthesizeProject(project,{folder,provider:'ant-ling',token:key}),/授权/);
  assert.equal(calls.length,0);
  const out=await synthesizeProject(project,{folder,provider:'ant-ling',token:key,voice:'灵小雅',allowNetwork:true});
  assert.equal(calls.length,4);assert.equal(out.provider,'ant-ling');
  assert.equal(out.project.news[0].cues.length,2);
  for(const cue of out.project.news[0].cues)assert.ok(Math.abs(cue.end-cue.start-1)<.001);
  assert.ok(out.project.bookends.intro.cues.length);assert.ok(out.project.bookends.outro.cues.length);
  assert.equal((await readFile(out.audio)).length,44+out.duration*48000);
  assert.ok(!(await readFile(out.json,'utf8')).includes(key));
 }finally{globalThis.fetch=before;await rm(folder,{recursive:true,force:true});}
});
test('Studio saves Ant Ling separately, preview requires consent, uses saved key and supports delete',async()=>{
 const root=await mkdtemp(join(tmpdir(),'antling-studio-')),values=new Map(),before=globalThis.fetch;
 const credentials={async resolve(ref){return {value:values.get(ref)};},async describe(ref){return {configured:values.has(ref),source:'file',masked:'••••',writable:true};},async set(ref,value){values.set(ref,value);},async unset(ref){values.delete(ref);}};
 const studio=createStudio({root,credentials});
 const req=(action,body={})=>studio.handle(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...body})}));
 let calls=0;
 try{
  await req('ttsSettingsSave',{provider:'qwen',token:'sk-sp-example'});
  const s=await req('ttsSettingsSave',{provider:'ant-ling',token:key});
  assert.equal(s.status,200);const body=await s.json();assert.equal(body.credentials.antLing.configured,true);assert.equal(body.credentials.plan.configured,true);assert.ok(!JSON.stringify(body).includes(key));
  await req('ttsSettingsSave',{provider:'ant-ling',token:''});assert.equal(values.get('ANT_LING_API_KEY'),key);
  globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,ANT_LING_ENDPOINT);assert.equal(options.headers.Authorization,'Bearer '+key);return new Response(fixture);};
  const denied=await req('ttsPreview',{provider:'ant-ling'});assert.equal(denied.status,400);assert.equal(calls,0);
  const preview=await req('ttsPreview',{provider:'ant-ling',allowNetwork:true,voice:'灵小雅'});assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'audio/wav');assert.deepEqual(Buffer.from(await preview.arrayBuffer()),fixture);
  const projectKey='a'.repeat(64);
  await studio.saveAgent(projectKey,{date:'2026-12-24',news:[{headline:'测试新闻',summary:'事实',narration:'独立口播。',source:'官方来源',url:'https://example.com',duration:8}]});
  const started=await req('start',{key:projectKey,revision:1,kind:'voice',provider:'ant-ling',allowNetwork:true});
  assert.equal(started.status,200);
  let state;for(let i=0;i<250;i++){state=await (await req('read',{key:projectKey})).json();if(state.job.status!=='running')break;await new Promise(r=>setTimeout(r,20));}
  assert.equal(state.job.status,'succeeded',state.job.error);assert.equal(state.state.hasAudio,true);
  assert.equal(calls,4);assert.ok(!JSON.stringify(state).includes(key));
  const download=await req('download',{key:projectKey,name:'narration.wav'});assert.equal(download.status,200);assert.equal(download.headers.get('content-type'),'audio/wav');
  const result=await (await req('ttsSettingsDelete',{provider:'ant-ling'})).json();assert.equal(result.credentials.antLing.configured,false);assert.equal(result.credentials.plan.configured,true);
 }finally{globalThis.fetch=before;studio.close();await rm(root,{recursive:true,force:true});}
});
