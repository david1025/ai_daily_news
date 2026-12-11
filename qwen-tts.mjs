export const QWEN_TTS_ENDPOINT='https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer';
export const QWEN_VOICE='longanhuan_v3.6';
export const QWEN_PAY_ENDPOINT='https://maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer';
export function qwenToken(token,mode='plan'){
 const clean=value=>String(value??'').replace(/[\u200B-\u200D\uFEFF]/g,'').trim().replace(/^(['"])([\s\S]*)\1$/,'$2').trim().replace(/^Bearer\s+/i,'').trim();
 return clean(token)||clean(mode==='pay'?process.env.QWEN_PAY_API_KEY:process.env.QWEN_TTS_API_KEY);
}
export function validateQwenToken(token,mode='plan'){
 if(!['plan','pay'].includes(mode))throw Error('无效千问计费模式');
 const key=qwenToken(token,mode);
 if(!key)throw Error('未收到千问 API Key，请在配音设置重新输入（或配置对应 Host 环境变量）');
 if(/[\s\x00-\x1f\x7f*…]/u.test(key))throw Error('API Key 含空白、控制符或掩码，请复制完整原始 Key');
 if(mode==='plan'&&!key.startsWith('sk-sp-'))throw Error('当前为 Token Plan 套餐模式，需要 sk-sp- Key；若持有 sk-ws- 或旧版 sk- Key，请手动选择千问按量模式（可能收费）');
 if(mode==='pay'&&(!key.startsWith('sk-')||key.startsWith('sk-sp-')))throw Error('当前为按量模式，需要 sk-ws- 或旧版 sk- Key；套餐 Key 请使用 Token Plan 模式');
 if(key==='sk-'||key==='sk-ws-'||key==='sk-sp-')throw Error('API Key 不完整，请复制完整原始 Key');
 if(!/^[\x21-\x7e]+$/.test(key))throw Error('API Key 含非 ASCII 字符，请复制原始 Key');
 return key;
}
export function qwenVoice(value){
 const voice=typeof value==='string'&&value.trim()?value.trim():QWEN_VOICE;
 if(/^qwen-audio-/i.test(voice))throw Error('音色栏填写的是模型名称，不是音色。请清空使用默认音色 longanhuan_v3.6，或填写有效音色。');
 if(!/^[\p{L}\p{N} _.-]{1,80}$/u.test(voice)||voice.startsWith('-'))throw Error('无效音色名称');
 return voice;
}
export function speechMime(bytes){
 if(bytes.length>=44&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WAVE')return 'audio/wav';
 if(bytes.length>=10&&(bytes.subarray(0,3).toString()==='ID3'||(bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0&&(bytes[1]&0x18)!==0x08&&(bytes[1]&6)!==0)))return 'audio/mpeg';
 throw Error('千问返回的音频不是可识别的 MP3/WAV 格式，无法试听。');
}
export async function qwenSpeech(text,{token,mode='plan',voice=QWEN_VOICE,signal,fetcher=fetch}={}){
 voice=qwenVoice(voice);
 const key=validateQwenToken(token,mode),endpoint=mode==='pay'?QWEN_PAY_ENDPOINT:QWEN_TTS_ENDPOINT;
 const timeout=AbortSignal.timeout(90000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
 let response;try{response=await fetcher(endpoint,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:'qwen-audio-3.0-tts-plus',input:{text,voice,format:'mp3',sample_rate:22050}}),signal:combined});}catch{throw Error('千问 TTS 请求失败或超时，请检查网络');}
 if(!response.ok){
  let detail='',code='',requestId='';
  try{const payload=await response.json();detail=String(payload.message||payload.error?.message||payload.error||'').slice(0,700);code=String(payload.code||payload.error?.code||'').slice(0,100);requestId=String(payload.request_id||payload.requestId||'').slice(0,100);}catch{}
  const hint=response.status===400?'；请求参数或音色不符合接口要求':response.status===401||response.status===403?'；请检查 Key、套餐权限或 IP 白名单':response.status===429?'；请求限流或套餐额度不足':'';
  throw Error(('千问 TTS HTTP '+response.status+hint+(code?' ['+code+']':'')+(detail?'：'+detail:'')+(requestId?'（request_id: '+requestId+'）':'')).split(key).join('[已隐藏]'));
}
 const data=await response.json();let url=data?.output?.audio?.url;
 if(typeof url==='string'&&url.startsWith('http://')){const u=new URL(url);if(u.hostname.endsWith('.aliyuncs.com')){u.protocol='https:';url=u.href;}}
 if(typeof url!=='string'||!url.startsWith('https://'))throw Error('千问 TTS 未返回可用 HTTPS 音频，检查模型、音色与额度');
 const audio=await fetcher(url,{signal:combined,redirect:'error'});if(!audio.ok)throw Error('千问音频下载失败：HTTP '+audio.status);
 const reader=audio.body?.getReader();if(!reader)throw Error('千问音频为空');
 const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16*1024*1024)throw Error('千问音频超过16MB');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 if(!size)throw Error('千问音频为空');return Buffer.concat(chunks);
}
