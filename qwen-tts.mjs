export const QWEN_TTS_ENDPOINT='https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer';
export const QWEN_VOICE='longanhuan_v3.6';
export function qwenToken(token){return String(token||process.env.QWEN_TTS_API_KEY||'').trim();}
export async function qwenSpeech(text,{token,voice=QWEN_VOICE,signal,fetcher=fetch}={}){
 const key=qwenToken(token);if(!/^sk-sp-[A-Za-z0-9_-]{8,}$/.test(key))throw Error('请输入千问 Token Plan 的 sk-sp- API Key');
 const timeout=AbortSignal.timeout(90000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
 let response;try{response=await fetcher(QWEN_TTS_ENDPOINT,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:'qwen-audio-3.0-tts-plus',input:{text,voice,format:'wav',sample_rate:24000,instruction:'以自然、清晰、专业的中文科技新闻播报风格朗读，语速适中，避免机械腔。'}}),signal:combined});}catch{throw Error('千问 TTS 请求失败或超时，请检查网络');}
 if(!response.ok)throw Error('千问 TTS HTTP '+response.status+'；请检查套餐、Key、音色或额度');
 const data=await response.json(),url=data?.output?.audio?.url;
 if(typeof url!=='string'||!url.startsWith('https://'))throw Error('千问 TTS 未返回音频，检查音色与套餐');
 const audio=await fetcher(url,{signal:combined,redirect:'error'});if(!audio.ok)throw Error('千问音频下载失败：HTTP '+audio.status);
 const reader=audio.body?.getReader();if(!reader)throw Error('千问音频为空');
 const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16*1024*1024)throw Error('千问音频超过16MB');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 if(!size)throw Error('千问音频为空');return Buffer.concat(chunks);
}
