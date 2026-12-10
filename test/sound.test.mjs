import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effectsWav,audioArgs} from '../sound.mjs';
import {publicationText} from '../publish.mjs';
test('original effects are deterministic and exact length',()=>{const info={scenes:[{start:0},{start:3.5}]},a=effectsWav(info,5),b=effectsWav(info,5);assert.ok(a.equals(b));assert.equal(a.length,44+5*24000*2);assert.ok(a.subarray(44).some(x=>x!==0));});
test('silent export skips all audio',async()=>{const result=await audioArgs({project:{sound:{effects:true}},info:{},duration:1,voice:'voice.wav',silent:true});assert.equal(result.hasAudio,false);assert.deepEqual(result.inputs,[]);});
test('publish draft retains supplied facts',()=>{const t=publicationText({date:'2026-12-10',news:[{headline:'标题',summary:'摘要',impact:'观点',source:'来源',url:'https://example.com'}]});assert.match(t,/微博/);assert.match(t,/微信公众号/);assert.match(t,/https:\/\/example.com/);});
