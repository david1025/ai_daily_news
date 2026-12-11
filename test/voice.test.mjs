import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildVoice,splitNarration,splitSpeech} from '../voice.mjs';
test('split keeps text and limits captions',()=>{const raw='今天是测试，'+ '一'.repeat(60)+'。下一条新闻！';const pieces=splitNarration(raw);assert.equal(pieces.join(''),raw);assert.ok(pieces.every(p=>Array.from(p).length<=24));});
test('real sample counts drive scenes and captions',async()=>{
  const project={news:[{narration:'第一句。第二句。',duration:60},{narration:'第三句。',duration:6}]};
  const result=await buildVoice(project,{synthesize:async()=>Buffer.alloc(24000*2*4)});
  assert.equal(result.project.news[0].duration,10);
  assert.equal(result.project.news[1].duration,6);
  assert.equal(result.duration,23);
  assert.equal(result.wav.length,44+23*24000*2);
  assert.equal(result.project.news[0].cues[0].start,.85);
  assert.equal(result.project.news[0].cues[0].end,4.85);
  assert.equal(project.news[0].duration,60);
});
test('reject speech longer than scene maximum',async()=>{await assert.rejects(buildVoice({news:[{narration:'太长。'}]},{synthesize:async()=>Buffer.alloc(24000*2*61)}),/超过60秒/);});

test('long mixed-language narration is synthesized by sentence, not caption length',async()=>{
 const raw='今天 Anthropic 发布 Claude 3.5，Black Forest Labs 也推出了新的产品。接下来关注 DeepSeek API。';
 const calls=[],result=await buildVoice({news:[{narration:raw}]},{synthesize:async text=>{calls.push(text);return Buffer.alloc(24000*2*3);}});
 assert.equal(calls.length,2);assert.ok(calls[0].includes('Anthropic'));assert.ok(calls[0].includes('Claude 3.5'));assert.ok(calls[0].includes('Black Forest Labs'));
 assert.ok(calls[1].includes('DeepSeek API'));const cues=result.project.news[0].cues;
 assert.ok(cues.length>calls.length);assert.ok(cues.every(q=>Array.from(q.text).length<=48));assert.ok(cues.some(q=>q.text.includes('Anthropic')));
 assert.ok(cues.every((q,i)=>q.end>q.start&&(!i||q.start>=cues[i-1].end-1e-8)));
 assert.equal(splitSpeech('版本 3.5。下一句。').length,2);
 assert.ok(splitNarration('一'.repeat(20)+' Anthropic 发布。').some(q=>q.includes('Anthropic')));
});
