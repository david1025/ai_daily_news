import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {apply,inject} from '../plugin.mjs';
import {normalizeProject,estimateSpeechDuration} from '../studio.mjs';
function deepFreeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))deepFreeze(child);Object.freeze(value);}return value;}
test('DSH plugin accepts deep-frozen tool args and writes agent project with local image',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daily-news-plugin-'));const registered=new Map();let handler;const credentials={resolve:async()=>undefined,describe:async()=>({configured:false,writable:true}),set:async()=>{},unset:async()=>{}};
 assert.ok(inject.includes('credentials'));
 try{
  apply({credentials,tools:{register:t=>registered.set(t.name,t)},workingDirectory:{ensure:async()=>dir},inject:(_d,fn)=>fn({connection:{fetch:{register:r=>handler=r.fetch}}}),effect:()=>{}},{studioRoot:join(dir,'state')});
  assert.equal(registered.size,3);assert.equal(typeof handler,'function');
  const key='a'.repeat(64);const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/dU8AAAAASUVORK5CYII=';
  await writeFile(join(dir,'logo.png'),Buffer.from(image,'base64'));
  const project={date:'2026-12-10',news:[{category:'模型',headline:'测试',summary:'摘要',impact:'观点',source:'测试来源',url:'https://example.com',narration:'测试。',layout:'compare',assets:[{path:'logo.png',description:'官方截图',source:'https://example.com/logo'}],comparison:{label:'得分',unit:'分',rows:[{label:'A',value:20},{label:'B',value:30}]}}]};
  const args=deepFreeze({project,studioKey:key}),before=structuredClone(args);
  const result=await registered.get('ai_daily_news_create').execute(args,{agent:{}});assert.equal(result.studioFilled,true);assert.deepEqual(args,before);assert.equal('duration' in project.news[0],false);
  const saved=JSON.parse(await readFile(join(dir,result.project),'utf8'));assert.equal(saved.news[0].assets[0].image,'data:image/png;base64,'+image);assert.equal(saved.news[0].comparison.rows.length,2);assert.equal(saved.news[0].duration,6);
  const response=await handler(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'read',key})}));const state=(await response.json()).state;assert.equal(state.project.news[0].assets[0].description,'官方截图');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('invalid comparison is discarded',()=>{const p=normalizeProject({date:'2026-12-10',news:[{comparison:{label:'x',unit:'分',rows:[{label:'A',value:-1},{label:'B',value:2}]}}]});assert.equal(p.news[0].comparison,null);});

test('agent requires factual copy and narration but allows news without an impact card',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daily-news-validation-')),registered=new Map();
 const credentials={resolve:async()=>undefined,describe:async()=>({configured:false,writable:true}),set:async()=>{},unset:async()=>{}};
 try{
  apply({credentials,tools:{register:t=>registered.set(t.name,t)},workingDirectory:{ensure:async()=>dir},inject:()=>{},effect:()=>{}},{studioRoot:join(dir,'state')});
  const item={category:'模型',headline:'真实画面标题',summary:'模型正式发布，支持多模态输入。',narration:'来看这次发布和此前的版本有什么变化。',source:'官方博客',url:'https://example.com/news'};
  const tool=registered.get('ai_daily_news_create');
  assert.ok(!tool.parameters.properties.project.properties.news.items.required.includes('impact'));
  const run=entry=>tool.execute(deepFreeze({project:{date:'2026-12-11',news:[entry]}}),{agent:{}});
  for(const [entry,expected] of [[item,''],[{...item,impact:''},''],[{...item,impact:'已有集成需要更新接口。'},'已有集成需要更新接口。']]){
   const result=await run(entry),saved=JSON.parse(await readFile(join(dir,result.project),'utf8'));
   assert.equal(saved.news[0].duration,estimateSpeechDuration(saved.news[0].narration));
   assert.equal(saved.news[0].impact,expected);
  }
  const supplied=deepFreeze({...item,duration:60});
  const result=await run(supplied),saved=JSON.parse(await readFile(join(dir,result.project),'utf8'));
  assert.equal(saved.news[0].duration,estimateSpeechDuration(item.narration));assert.equal(supplied.duration,60);
  await assert.rejects(run({...item,summary:'这里填写新闻摘要'}),/不允许使用占位内容/);
  await assert.rejects(run({...item,impact:'待补充影响'}),/不允许使用占位内容/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('frozen long topic accepts multiple shots and derives narration without mutation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daily-news-shots-')),registered=new Map();
 try{
  apply({tools:{register:t=>registered.set(t.name,t)},workingDirectory:{ensure:async()=>dir},inject:()=>{},effect:()=>{}},{studioRoot:join(dir,'state')});
  const n={category:'模型',headline:'专题',summary:'核心事实',narration:'完整口播',source:'官方',url:'https://example.com',shots:[{headline:'发布',summary:'事实一',narration:'发布消息。'.repeat(45)},{headline:'性能',summary:'事实二',narration:'性能变化。'.repeat(45)}]};
  const args=deepFreeze({project:{date:'2026-12-15',news:[n]}}),before=structuredClone(args);
  const result=await registered.get('ai_daily_news_create').execute(args,{agent:{}}),p=JSON.parse(await readFile(join(dir,result.project),'utf8'));
  assert.deepEqual(args,before);assert.ok(p.news[0].duration>60);assert.equal(p.news[0].shots.length,2);assert.equal(p.news[0].narration,n.shots.map(s=>s.narration).join('\n'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
