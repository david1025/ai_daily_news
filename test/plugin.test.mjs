import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {apply} from '../plugin.mjs';
import {normalizeProject} from '../studio.mjs';
test('DSH plugin loads, registers and writes agent project with local image',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daily-news-plugin-'));const registered=new Map();let handler;
 try{
  apply({tools:{register:t=>registered.set(t.name,t)},workingDirectory:{ensure:async()=>dir},inject:(_d,fn)=>fn({connection:{fetch:{register:r=>handler=r.fetch}}}),effect:()=>{}},{studioRoot:join(dir,'state')});
  assert.equal(registered.size,3);assert.equal(typeof handler,'function');
  const key='a'.repeat(64);const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/dU8AAAAASUVORK5CYII=';
  await writeFile(join(dir,'logo.png'),Buffer.from(image,'base64'));
  const project={date:'2026-12-10',news:[{category:'模型',headline:'测试',summary:'摘要',impact:'观点',source:'测试来源',url:'https://example.com',duration:8,narration:'测试。',layout:'compare',assets:[{path:'logo.png',description:'官方截图',source:'https://example.com/logo'}],comparison:{label:'得分',unit:'分',rows:[{label:'A',value:20},{label:'B',value:30}]}}]};
  const result=await registered.get('ai_daily_news_create').execute({project,studioKey:key},{agent:{}});assert.equal(result.studioFilled,true);
  const saved=JSON.parse(await readFile(join(dir,result.project),'utf8'));assert.equal(saved.news[0].assets[0].image,'data:image/png;base64,'+image);assert.equal(saved.news[0].comparison.rows.length,2);
  const response=await handler(new Request('http://localhost/api/ai-daily-news.studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'read',key})}));const state=(await response.json()).state;assert.equal(state.project.news[0].assets[0].description,'官方截图');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('invalid comparison is discarded',()=>{const p=normalizeProject({date:'2026-12-10',news:[{comparison:{label:'x',unit:'分',rows:[{label:'A',value:-1},{label:'B',value:2}]}}]});assert.equal(p.news[0].comparison,null);});
