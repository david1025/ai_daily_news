import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildVoice,splitNarration,splitSpeech} from '../voice.mjs';
const rate=24000;
test('split keeps text, balances orphan tails and respects word boundaries',()=>{
 const raw='今天是测试，'+ '一'.repeat(60)+'。下一条新闻！';
 const pieces=splitNarration(raw);assert.equal(pieces.join(''),raw);
 assert.ok(pieces.every(p=>Array.from(p.trim()).length<=48));
 const long='一'.repeat(24)+'字。';const parts=splitNarration(long);
 assert.equal(parts.join(''),long);assert.ok(parts.every(p=>p.length>=6));assert.equal(parts.length,1);
 assert.ok(parts.every(p=>!/^[，。！？]/u.test(p)));
 const mixed='今天 Anthropic 发布 Claude 3.5，Black Forest Labs 也推出了新的产品。接下来关注 DeepSeek API。';
 const lines=splitNarration(mixed);assert.equal(lines.join(''),mixed);
 for(const name of ['Anthropic','Claude 3.5','Black Forest Labs','DeepSeek API'])assert.ok(lines.some(p=>p.includes(name)),name);
 assert.equal(splitSpeech('版本 3.5。下一句。').length,2);
});
test('real sample counts drive intro, news and outro scenes and captions',async()=>{
 const project={news:[{narration:'第一句。第二句。',duration:60},{narration:'第三句。',duration:6}]};
 const progress=[],calls=[];
 const result=await buildVoice(project,{synthesize:async text=>{calls.push(text);return Buffer.alloc(rate*2*4,1);},onProgress:p=>progress.push(p)});
 assert.equal(result.project.news[0].duration,10);assert.equal(result.project.news[1].duration,6);
 assert.equal(result.project.bookends.intro.duration,6);assert.equal(result.project.bookends.outro.duration,6);
 assert.equal(result.duration,28);assert.equal(result.wav.length,44+28*rate*2);
 assert.ok(calls[0].includes('欢迎收看'));assert.ok(calls.at(-1).includes('下期见'));
 assert.deepEqual(progress.at(-1),{completed:4,total:4});
 assert.equal(result.project.news[0].cues[0].start,.85);assert.equal(result.project.news[0].cues[0].end,4.85);
 assert.equal(project.news[0].duration,60);
 assert.equal(result.wav[44+Math.round(1.35*rate)*2],1,'intro has actual PCM');
 const outroStart=6+10+6;
 assert.equal(result.wav[44+Math.round((outroStart+.85)*rate)*2],1,'outro has actual PCM');
});
test('reject speech longer than scene maximum',async()=>{await assert.rejects(buildVoice({news:[{narration:'太长。'}]},{synthesize:async text=>Buffer.alloc(rate*2*(text==='太长。'?181:2))}),/超过180秒/);});
test('TTS reads complete sentences, not individual captions',async()=>{
 const raw='今天 Anthropic 发布 Claude 3.5，Black Forest Labs 也推出了新的产品。接下来关注 DeepSeek API。';
 const calls=[],result=await buildVoice({news:[{narration:raw}]},{synthesize:async text=>{calls.push(text);return Buffer.alloc(rate*2*calls.length);}});
 const cues=result.project.news[0].cues,expected=splitSpeech(raw);
 assert.deepEqual(calls.slice(1,-1),expected);
 assert.equal(cues.map(q=>q.text).join('').replace(/\s/g,''),raw.replace(/\s/g,''));
 assert.ok(cues.every((q,i)=>q.end>q.start&&(!i||q.start>=cues[i-1].end-1e-8)));
 assert.ok(cues.every(q=>Array.from(q.text).length<=48));
 assert.equal(cues.at(-1).text,expected.at(-1));
});
test('reported WorkBuddy phrase remains intact in speech and subtitles',async()=>{
 const raw='WorkBuddy Code，整条博文只有一句话，没有解释原因和范围。';
 const calls=[],result=await buildVoice({news:[{narration:raw}]},{synthesize:async text=>{calls.push(text);return Buffer.alloc(rate*2*4);}});
 assert.deepEqual(calls.slice(1,-1),[raw]);
 assert.deepEqual(result.project.news[0].cues,[{start:.85,end:4.85,text:raw}]);
 const long='腾讯今日宣布了一个比较重要的产品更新消息，'+raw+'同时这次更名是否影响现有服务仍然有待官方进一步解释。';
 const lines=splitNarration(long);
 assert.equal(lines.join(''),long);assert.ok(lines.some(s=>s.includes('一句话')));
 assert.ok(lines.every(s=>Array.from(s.trim()).length<=48));
});

test('long story and measured shot boundaries keep one contiguous WAV and caption timeline',async()=>{
 const shots=[{narration:'第一部分。'},{narration:'第二部分。'}],project={news:[{narration:'旧口播',shots}]};
 const result=await buildVoice(project,{synthesize:async text=>Buffer.alloc(rate*2*(text==='第一部分。'?40:text==='第二部分。'?45:2))});
 const n=result.project.news[0];assert.equal(n.duration,87);assert.equal(n.shotStarts.length,2);assert.equal(n.shotStarts[0],0);
 assert.ok(n.shotStarts[1]>40&&n.shotStarts[1]<42);assert.equal(n.cues[1].start,n.shotStarts[1]);assert.ok(n.cues[1].end>60);
 assert.equal(result.wav.length,44+result.duration*rate*2);assert.equal(project.news[0].narration,'旧口播');
});
