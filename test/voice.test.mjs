import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildVoice,splitNarration} from '../voice.mjs';
test('split keeps text and limits captions',()=>{const raw='今天是测试，'+ '一'.repeat(60)+'。下一条新闻！';const pieces=splitNarration(raw);assert.equal(pieces.join(''),raw);assert.ok(pieces.every(p=>Array.from(p).length<=24));});
test('real sample counts drive scenes and captions',async()=>{
  const project={news:[{narration:'第一句。第二句。',duration:60},{narration:'第三句。',duration:6}]};
  const result=await buildVoice(project,{synthesize:async()=>Buffer.alloc(24000*2*4)});
  assert.equal(result.project.news[0].duration,10);
  assert.equal(result.project.news[1].duration,6);
  assert.equal(result.duration,23);
  assert.equal(result.wav.length,44+23*24000*2);
  assert.equal(result.project.news[0].cues[0].start,.55);
  assert.equal(result.project.news[0].cues[0].end,4.55);
  assert.equal(project.news[0].duration,60);
});
test('reject speech longer than scene maximum',async()=>{await assert.rejects(buildVoice({news:[{narration:'太长。'}]},{synthesize:async()=>Buffer.alloc(24000*2*61)}),/超过60秒/);});
