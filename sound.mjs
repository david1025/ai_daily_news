import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {wavFromPcm} from './voice.mjs';
const rate=24000;
const musicCache=new Map();
const midi=n=>440*Math.pow(2,(n-69)/12);
function stereoWav(samples){
 const pcm=Buffer.alloc(samples.length*2);
 for(let i=0;i<samples.length;i++)pcm.writeInt16LE(Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),i*2);
 const h=Buffer.alloc(44),channels=2;
 h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(channels,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*channels*2,28);h.writeUInt16LE(channels*2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);
 return Buffer.concat([h,pcm]);
}
/** Original, deterministic 8-bar electronic news bed. No third-party sample or copyrighted recording. */
export function builtInMusicWav(preset='morning'){
 preset=['morning','calm','pulse'].includes(preset)?preset:'morning';
 if(musicCache.has(preset))return musicCache.get(preset);
 const cfg={morning:{bpm:100,pad:.050,pluck:.050,bass:.075,drums:.55},calm:{bpm:88,pad:.060,pluck:.028,bass:.045,drums:0},pulse:{bpm:112,pad:.040,pluck:.058,bass:.085,drums:.9}}[preset];
 const beat=60/cfg.bpm,bars=8,duration=bars*4*beat,frames=Math.round(duration*rate),mix=new Float32Array(frames*2);
 const chords=[[48,55,59,64],[45,52,55,60],[41,48,52,57],[43,50,52,59]],roots=[36,33,29,31];
 const add=(start,seconds,fn)=>{const from=Math.max(0,Math.floor(start*rate)),to=Math.min(frames,Math.ceil((start+seconds)*rate));for(let i=from;i<to;i++){const t=i/rate-start;if(t<0)continue;const v=fn(t,i);mix[i*2]+=v[0];mix[i*2+1]+=v[1];}};
 // Soft, slowly changing seventh chords: two bars per harmony.
 for(let ci=0;ci<4;ci++)for(let ni=0;ni<4;ni++){
  const start=ci*2*4*beat,seconds=2*4*beat+.35,f=midi(chords[ci][ni]),pan=(ni-1.5)*.12;
  add(start,seconds,t=>{const env=Math.min(1,t/.42,Math.max(0,(seconds-t)/.72));const phase=2*Math.PI*f*t;const wave=(Math.sin(phase)+.18*Math.sin(phase*2.003))/1.18*cfg.pad*env;return [wave*(.72-pan),wave*(.72+pan)];});
 }
 // Gentle eighth-note arpeggio keeps the bed moving without competing with speech.
 for(let b=0;b<bars*4;b++)for(let half=0;half<2;half++){
  const ci=Math.floor(b/8),step=(b*2+half)%8,note=chords[ci][[0,2,1,3,2,1,3,2][step]]+12+(preset==='pulse'&&step===6?12:0);
  const start=(b+half*.5)*beat+.015,seconds=.30,f=midi(note),pan=half===0?-.16:.16;
  add(start,seconds,t=>{const env=Math.exp(-t/(preset==='calm'?.22:.145));const wave=(Math.sin(2*Math.PI*f*t)+.22*Math.sin(4*Math.PI*f*t)) * cfg.pluck*env;return [wave*(.68-pan),wave*(.68+pan)];});
 }
 // Rounded bass pulses, deliberately soft and sparse.
 for(let b=0;b<bars*4;b+=2){const ci=Math.floor(b/8),f=midi(roots[ci]),start=b*beat+.01,seconds=.42;add(start,seconds,t=>{const env=Math.exp(-t/.24),wave=(Math.sin(2*Math.PI*f*t)+.12*Math.sin(4*Math.PI*f*t))*cfg.bass*env;return [wave*.7,wave*.7];});}
 if(cfg.drums){
  for(let b=0;b<bars*4;b+=2){
   const start=b*beat,seconds=.18;add(start,seconds,t=>{const env=Math.exp(-t/.055),f=78-25*Math.min(1,t/seconds),wave=Math.sin(2*Math.PI*f*t)*.075*cfg.drums*env;return [wave,wave];});
  }
  for(let b=1;b<bars*4;b+=2){
   const start=b*beat+.005,seconds=.055;let seed=0x71a1+b;
   add(start,seconds,t=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;const env=Math.exp(-t/.018),wave=((seed/4294967296)-.5)*.032*cfg.drums*env;return [wave*.75,wave];});
  }
 }
 // Gentle head/tail fades make the loop seamless.
 for(let i=0;i<frames;i++){
  const t=i/rate,fade=Math.min(1,t/.18,(duration-t)/.28),master=1.85*Math.max(0,fade);
  for(let ch=0;ch<2;ch++){const at=i*2+ch;mix[at]=Math.tanh(mix[at]*master)*.88;}
 }
 const result=stereoWav(mix);musicCache.set(preset,result);return result;
}
export function effectsWav(info,duration){
 const samples=new Float32Array(Math.ceil(duration*rate));
 function pulse(t,length,freq,gain,noise=false){const start=Math.round(t*rate),len=Math.round(length*rate);let seed=1234567+start;for(let i=0;i<len&&start+i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const phase=i/rate,env=Math.min(1,i/40)*Math.exp(-phase/(length/4.5));const wave=noise?((seed/4294967296-.5)*2*.42+Math.sin(2*Math.PI*freq*phase)*.58):Math.sin(2*Math.PI*(freq*phase+180*phase*phase));samples[start+i]+=wave*gain*env;}}
 function whoosh(t,length,gain){const start=Math.max(0,Math.round(t*rate)),len=Math.round(length*rate);let seed=0x0a1f0;for(let i=0;i<len&&start+i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const p=i/len,env=Math.sin(Math.PI*p)**1.4,phase=i/rate,f=150+900*p;const noise=(seed/4294967296-.5)*.7;const tone=Math.sin(2*Math.PI*f*phase)*.3;samples[start+i]+=(noise+tone)*gain*env;}}
 // Original logo reveal: soft rising air, four tactile ticks and a restrained low/high logo hit.
 whoosh(.02,1.12,.12);
 for(let i=0;i<4;i++)pulse(.18+i*.26,.055,1050+i*90,.075,true);
 pulse(1.12,.38,132,.12);pulse(1.14,.30,740,.055);
 for(const s of info.scenes.slice(1))whoosh(s.start+.02,.34,.055);
 const pcm=Buffer.alloc(samples.length*2);for(let i=0;i<samples.length;i++)pcm.writeInt16LE(Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),i*2);
 return wavFromPcm(pcm);
}
export async function audioArgs({project,info,duration,voice,folder,silent=false}){
 if(silent)return {inputs:[],map:[],hasAudio:false};
 const inputs=[],tracks=[];let index=1;const sound=project.sound||{};
 if(voice){inputs.push('-i',voice);tracks.push({kind:'voice',index:index++});}
 if(sound.musicEnabled!==false){
  if(typeof sound.music==='string'&&sound.music.length<=17000000&&/^data:audio\/(?:mpeg|wav|mp4|aac|ogg|webm|flac);base64,[A-Za-z0-9+/=]+$/.test(sound.music)){
   const music=join(folder,'music-input');await writeFile(music,Buffer.from(sound.music.split(',')[1],'base64'));inputs.push('-stream_loop','-1','-i',music);tracks.push({kind:'music',index:index++});
  }else{
   const music=join(folder,'music-0xai-original.wav');await writeFile(music,builtInMusicWav(sound.preset));inputs.push('-stream_loop','-1','-i',music);tracks.push({kind:'music',index:index++});
  }
 }
 if(sound.effects!==false){const sfx=join(folder,'effects.wav');await writeFile(sfx,effectsWav(info,duration));inputs.push('-i',sfx);tracks.push({kind:'effects',index:index++});}
 if(!tracks.length)return {inputs,map:[],hasAudio:false};
 const filters=[],outputs=[],fmt='aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
 const hasVoice=tracks.some(x=>x.kind==='voice'),hasMusic=tracks.some(x=>x.kind==='music');
 for(const t of tracks){
  if(t.kind==='voice'){
   filters.push('['+t.index+':a:0]'+fmt+',apad,atrim=duration='+duration+'[v]');
   filters.push(hasMusic?'[v]asplit=2[voice][side]':'[v]anull[voice]');outputs.push('[voice]');
  }else if(t.kind==='music'){
   const vol=typeof sound.volume==='number'&&Number.isFinite(sound.volume)?Math.max(0,Math.min(.35,sound.volume)):.28;
   filters.push('['+t.index+':a:0]'+fmt+',volume='+vol+',atrim=duration='+duration+',afade=t=in:st=0:d=0.9,afade=t=out:st='+Math.max(0,duration-1.8)+':d=1.8[musicbase]');
   // Let the bed return between sentences while keeping the voice in front.
   filters.push(hasVoice?'[musicbase][side]sidechaincompress=threshold=0.05:ratio=6:attack=15:release=300[music]':'[musicbase]anull[music]');outputs.push('[music]');
  }else{filters.push('['+t.index+':a:0]'+fmt+',apad,atrim=duration='+duration+'[effects]');outputs.push('[effects]');}
 }
 filters.push(outputs.join('')+'amix=inputs='+outputs.length+':duration=longest:normalize=0,alimiter=limit=0.95,atrim=duration='+duration+'[mixed]');
 return {inputs,map:['-filter_complex',filters.join(';'),'-map','[mixed]','-c:a','aac','-b:a','192k'],hasAudio:true,tracks:tracks.map(x=>x.kind)};
}
