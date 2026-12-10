import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {wavFromPcm} from './voice.mjs';
const rate=24000;
export function effectsWav(info,duration){
 const samples=new Float32Array(Math.ceil(duration*rate));
 function pulse(t,length,freq,gain,noise=false){
  const start=Math.round(t*rate),len=Math.round(length*rate);let seed=1234567+start;
  for(let i=0;i<len&&start+i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const phase=i/rate,env=Math.min(1,i/40)*Math.exp(-phase/(length/5));const wave=noise?((seed/4294967296-.5)*2*.6+Math.sin(2*Math.PI*freq*phase)*.4):Math.sin(2*Math.PI*(freq*phase+200*phase*phase));samples[start+i]+=wave*gain*env;}
 }
 for(let i=0;i<4;i++)pulse(.18+i*.26,.075,700+i*70,.16,true);
 pulse(1.22,.22,880,.09);for(const s of info.scenes.slice(1))pulse(s.start+.04,.20,480,.09);
 const pcm=Buffer.alloc(samples.length*2);for(let i=0;i<samples.length;i++)pcm.writeInt16LE(Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),i*2);
 return wavFromPcm(pcm);
}
export async function audioArgs({project,info,duration,voice,folder,silent=false}){
 if(silent)return {inputs:[],map:[],hasAudio:false};
 const inputs=[],tracks=[];let index=1;const sound=project.sound||{};
 if(voice){inputs.push('-i',voice);tracks.push({kind:'voice',index:index++});}
 if(typeof sound.music==='string'&&sound.music.length<=17000000&&/^data:audio\/(?:mpeg|wav|mp4|aac|ogg|webm|flac);base64,[A-Za-z0-9+/=]+$/.test(sound.music)){
  const music=join(folder,'music-input');await writeFile(music,Buffer.from(sound.music.split(',')[1],'base64'));inputs.push('-stream_loop','-1','-i',music);tracks.push({kind:'music',index:index++});
 }
 if(sound.effects===true){const sfx=join(folder,'effects.wav');await writeFile(sfx,effectsWav(info,duration));inputs.push('-i',sfx);tracks.push({kind:'effects',index:index++});}
 if(!tracks.length)return {inputs,map:[],hasAudio:false};
 const filters=[],outputs=[],fmt='aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
 const hasVoice=tracks.some(x=>x.kind==='voice'),hasMusic=tracks.some(x=>x.kind==='music');
 for(const t of tracks){
  if(t.kind==='voice'){
   filters.push('['+t.index+':a:0]'+fmt+',apad,atrim=duration='+duration+'[v]');
   filters.push(hasMusic?'[v]asplit=2[voice][side]':'[v]anull[voice]');outputs.push('[voice]');
  }else if(t.kind==='music'){
   const vol=typeof sound.volume==='number'&&Number.isFinite(sound.volume)?Math.max(0,Math.min(.35,sound.volume)):.12;
   filters.push('['+t.index+':a:0]'+fmt+',volume='+vol+',atrim=duration='+duration+',afade=t=in:st=0:d=0.25,afade=t=out:st='+Math.max(0,duration-.4)+':d=0.4[musicbase]');
   filters.push(hasVoice?'[musicbase][side]sidechaincompress=threshold=0.035:ratio=8:attack=20:release=350[music]':'[musicbase]anull[music]');outputs.push('[music]');
  }else{filters.push('['+t.index+':a:0]'+fmt+',apad,atrim=duration='+duration+'[effects]');outputs.push('[effects]');}
 }
 filters.push(outputs.join('')+'amix=inputs='+outputs.length+':duration=longest:normalize=0,alimiter=limit=0.95,atrim=duration='+duration+'[mixed]');
 return {inputs,map:['-filter_complex',filters.join(';'),'-map','[mixed]','-c:a','aac','-b:a','192k'],hasAudio:true};
}
