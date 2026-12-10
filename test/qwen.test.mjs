import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qwenSpeech,QWEN_TTS_ENDPOINT} from '../qwen-tts.mjs';
import {normalizeProject} from '../studio.mjs';
test('Qwen uses native token plan API and never forwards bearer to audio download',async()=>{
 const calls=[];const bytes=Buffer.from('RIFFtest');
 const fetcher=async(url,options)=>{calls.push([url,options]);return calls.length===1?Response.json({output:{audio:{url:'https://example.com/voice.wav'}}}):new Response(bytes);};
 const out=await qwenSpeech('新闻播报',{token:'sk-sp-test123456',fetcher});
 assert.ok(out.equals(bytes));assert.equal(calls[0][0],QWEN_TTS_ENDPOINT);assert.equal(calls[0][1].headers.Authorization,'Bearer sk-sp-test123456');assert.equal(JSON.parse(calls[0][1].body).model,'qwen-audio-3.0-tts-plus');assert.equal(calls[1][1].headers,undefined);
});
test('legacy image and video assets retain independent narration',()=>{const p=normalizeProject({date:'2026-12-10',news:[{summary:'画面',narration:'独立解说',assets:[{video:'data:video/mp4;base64,AAAA',start:2,end:5,description:'演示'}]}]});assert.equal(p.news[0].narration,'独立解说');assert.equal(p.news[0].assets[0].start,2);assert.equal(p.news[0].assets[0].video,'data:video/mp4;base64,AAAA');});
