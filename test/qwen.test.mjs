import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qwenSpeech,QWEN_TTS_ENDPOINT,QWEN_PAY_ENDPOINT,validateQwenToken} from '../qwen-tts.mjs';
import {normalizeProject} from '../studio.mjs';
test('Qwen uses native token plan API and never forwards bearer to audio download',async()=>{
 const calls=[];const bytes=Buffer.from('RIFFtest');
 const fetcher=async(url,options)=>{calls.push([url,options]);return calls.length===1?Response.json({output:{audio:{url:'https://example.com/voice.wav'}}}):new Response(bytes);};
 const out=await qwenSpeech('新闻播报',{token:'sk-sp-test123456',fetcher});
 assert.ok(out.equals(bytes));assert.equal(calls[0][0],QWEN_TTS_ENDPOINT);assert.equal(calls[0][1].headers.Authorization,'Bearer sk-sp-test123456');assert.equal(JSON.parse(calls[0][1].body).model,'qwen-audio-3.0-tts-plus');assert.equal(calls[1][1].headers,undefined);const request=JSON.parse(calls[0][1].body);assert.deepEqual(request,{model:'qwen-audio-3.0-tts-plus',input:{text:'新闻播报',voice:'longanhuan_v3.6',format:'mp3',sample_rate:22050}});
});
test('legacy image and video assets retain independent narration',()=>{const p=normalizeProject({date:'2026-12-10',news:[{summary:'画面',narration:'独立解说',assets:[{video:'data:video/mp4;base64,AAAA',start:2,end:5,description:'演示'}]}]});assert.equal(p.news[0].narration,'独立解说');assert.equal(p.news[0].assets[0].start,2);assert.equal(p.news[0].assets[0].video,'data:video/mp4;base64,AAAA');});

test('normalizes copied credentials without guessing key length',()=>{
 assert.equal(validateQwenToken(' \u200B Bearer sk-sp-ab.cd~ \n'),'sk-sp-ab.cd~');
 assert.throws(()=>validateQwenToken('sk-ws-example'),/套餐模式/);
 assert.throws(()=>validateQwenToken('sk-sp-****'),/掩码/);
 assert.throws(()=>validateQwenToken('sk-sp-abc','pay'),/套餐/);
});
test('explicit pay mode uses only pay endpoint; wrong mode never sends a request',async()=>{
 let calls=[];const fetcher=async(url,options)=>{calls.push([url,options]);return calls.length===1?Response.json({output:{audio:{url:'http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.wav'}}}):new Response(Buffer.from('RIFFtest'));};
 await assert.rejects(qwenSpeech('测试',{token:'sk-ws-test',fetcher}),/套餐模式/);assert.equal(calls.length,0);
 await qwenSpeech('测试',{token:'sk-ws-test',mode:'pay',fetcher});assert.equal(calls[0][0],QWEN_PAY_ENDPOINT);assert.match(calls[1][0],/^https:/);assert.equal(calls[1][1].headers,undefined);
});

test('Qwen surfaces provider 400 details without exposing request credentials',async()=>{const fetcher=async()=>new Response(JSON.stringify({code:'InvalidParameter',message:'unsupported sample rate',request_id:'req-test'}),{status:400,headers:{'content-type':'application/json'}});await assert.rejects(qwenSpeech('测试',{token:'sk-sp-test123456',fetcher}),/HTTP 400.*InvalidParameter.*unsupported sample rate.*req-test/);});

test('preview MIME follows audio bytes and rejects non-audio responses',async()=>{
 const {speechMime,qwenVoice}=await import('../qwen-tts.mjs');
 const {wavFromPcm}=await import('../voice.mjs');
 assert.equal(speechMime(wavFromPcm(Buffer.alloc(4800))),'audio/wav');
 assert.equal(speechMime(Buffer.from([73,68,51,4,0,0,0,0,0,0,255,251,144,100])),'audio/mpeg');
 assert.throws(()=>speechMime(Buffer.from('<html>error</html>')),/MP3\/WAV/);
 assert.equal(qwenVoice(''),'longanhuan_v3.6');
 assert.throws(()=>qwenVoice('qwen-audio-3.0-tts-plus'),/不是音色/);
});
test('provider errors redact echoed API key',async()=>{
 const token='sk-sp-fake-secret';
 await assert.rejects(qwenSpeech('测试',{token,fetcher:async()=>Response.json({message:'invalid '+token},{status:401})}),e=>e.message.includes('[已隐藏]')&&!e.message.includes(token));
});
