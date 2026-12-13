import {test} from 'node:test';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {effectsWav,audioArgs,builtInMusicWav} from '../sound.mjs';
import {publicationText} from '../publish.mjs';
test('original effects are deterministic and exact length',()=>{const info={scenes:[{start:0},{start:3.5}]},a=effectsWav(info,5),b=effectsWav(info,5);assert.ok(a.equals(b));assert.equal(a.length,44+5*24000*2);assert.ok(a.subarray(44).some(x=>x!==0));});
test('silent export skips all audio',async()=>{const result=await audioArgs({project:{sound:{effects:true}},info:{},duration:1,voice:'voice.wav',silent:true});assert.equal(result.hasAudio,false);assert.deepEqual(result.inputs,[]);});
test('publish draft retains supplied facts',()=>{const t=publicationText({date:'2026-12-10',news:[{headline:'标题',summary:'摘要',impact:'观点',source:'来源',url:'https://example.com'}]});assert.match(t,/微博/);assert.match(t,/微信公众号/);assert.match(t,/https:\/\/example.com/);});

test('built-in original music presets are valid, deterministic stereo WAV loops',()=>{
 for(const preset of ['morning','calm','pulse']){
  const a=builtInMusicWav(preset),b=builtInMusicWav(preset);
  assert.ok(a.equals(b));assert.equal(a.subarray(0,4).toString(),'RIFF');assert.equal(a.subarray(8,12).toString(),'WAVE');
  assert.equal(a.readUInt16LE(22),2);assert.equal(a.readUInt32LE(24),24000);assert.ok(a.length>44+24000*4*10);
  assert.ok(a.subarray(44).some(x=>x!==0));
 }
 assert.equal(builtInMusicWav('unknown').length,builtInMusicWav('morning').length);
});
test('default export gets built-in music and intro/transition effects; voice ducks music',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'news-sound-'));
 try{
  const result=await audioArgs({project:{},info:{scenes:[{start:0},{start:3.5},{start:9}]},duration:12,voice:undefined,folder});
  assert.equal(result.hasAudio,true);assert.deepEqual(result.tracks,['music','effects']);
  assert.ok(result.inputs.includes('-stream_loop'));assert.match(result.map.join(' '),/volume=0\.28/);assert.match(result.map.join(' '),/afade=t=in/);assert.match(result.map.join(' '),/afade=t=out/);
  const voice=join(folder,'voice.wav');await (await import('node:fs/promises')).writeFile(voice,effectsWav({scenes:[{start:0}]},12));
  const mixed=await audioArgs({project:{sound:{musicEnabled:true,effects:false,preset:'calm'}},info:{scenes:[]},duration:12,voice,folder});
  assert.equal(mixed.hasAudio,true);assert.deepEqual(mixed.tracks,['voice','music']);assert.match(mixed.map.join(' '),/sidechaincompress=threshold=0\.05:ratio=6:attack=15:release=300/);
  const disabled=await audioArgs({project:{sound:{musicEnabled:false,effects:false}},info:{},duration:12,folder});
  assert.equal(disabled.hasAudio,false);
 }finally{await rm(folder,{recursive:true,force:true});}
});
