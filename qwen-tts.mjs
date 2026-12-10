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
export async function qwenSpeech(text,{token,mode='plan',voice=QWEN_VOICE,signal,fetcher=fetch}={}){
 const key=validateQwenToken(token,mode),endpoint=mode==='pay'?QWEN_PAY_ENDPOINT:QWEN_TTS_ENDPOINT;
 const timeout=AbortSignal.timeout(90000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
 let response;try{response=await fetcher(endpoint,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:'qwen-audio-3.0-tts-plus',input:{text,voice,format:'wav',sample_rate:24000,instruction:'以自然、清晰、专业的中文科技新闻播报风格朗读，语速适中，避免机械腔。'}}),signal:combined});}catch{throw Error('千问 TTS 请求失败或超时，请检查网络');}
 if(!response.ok)throw Error(response.status===401||response.status===403?'千问鉴权失败（HTTP '+response.status+'）：请检查 Key、计费模式、权限或 IP 白名单':response.status===429?'千问请求限流或额度不足（HTTP 429）':'千问 TTS HTTP '+response.status+'；请检查模型、音色或额度');
 const data=await response.json();let url=data?.output?.audio?.url;
 if(typeof url==='string'&&url.startsWith('http://')){const u=new URL(url);if(u.hostname.endsWith('.aliyuncs.com')){u.protocol='https:';url=u.href;}}
 if(typeof url!=='string'||!url.startsWith('https://'))throw Error('千问 TTS 未返回可用 HTTPS 音频，检查模型、音色与额度');
 const audio=await fetcher(url,{signal:combined,redirect:'error'});if(!audio.ok)throw Error('千问音频下载失败：HTTP '+audio.status);
 const reader=audio.body?.getReader();if(!reader)throw Error('千问音频为空');
 const chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16*1024*1024)throw Error('千问音频超过16MB');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 if(!size)throw Error('千问音频为空');return Buffer.concat(chunks);
}
