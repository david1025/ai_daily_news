// Ant Ling audio/speech API: https://developer.ant-ling.com/zh-CN/docs/api-reference/audio/tts/
export const ANT_LING_ENDPOINT='https://api.ant-ling.com/v1/audio/speech';
export const ANT_LING_MODEL='Ming-3.0-tts-0.5B';
export const ANT_LING_VOICE='灵小雅';
export function validateAntLingToken(token){
 const clean=value=>String(value??'').replace(/[\u200B-\u200D\uFEFF]/g,'').trim().replace(/^(['"])([\s\S]*)\1$/,'$2').trim().replace(/^Bearer\s+/i,'').trim();
 const key=clean(token)||clean(process.env.ANT_LING_API_KEY);
 if(!key)throw Error('未收到蚂蚁百灵 API Key，请在设置中输入或配置 ANT_LING_API_KEY');
 if(!/^[\x21-\x7e]+$/.test(key)||/\*/.test(key))throw Error('百灵 API Key 含空白、控制符、非 ASCII 字符或掩码，请复制完整原始 Key');
 return key;
}
export function antLingVoice(value){
 const voice=typeof value==='string'&&value.trim()?value.trim():ANT_LING_VOICE;
 if(/^Ming-/i.test(voice)||! /^[\p{L}\p{N} _.-]{1,80}$/u.test(voice)||voice.startsWith('-'))throw Error('请填写有效百灵音色，而不是模型名（例如 灵小雅）');
 return voice;
}
export async function antLingSpeech(text,{token,voice,signal,fetcher=fetch}={}){
 const key=validateAntLingToken(token);
 voice=antLingVoice(voice);
 if(typeof text!=='string'||!text.trim()||Array.from(text).length>2048)throw Error('百灵 TTS 文本不能为空或超过2048字符');
 const combined=signal?AbortSignal.any([signal,AbortSignal.timeout(90000)]):AbortSignal.timeout(90000);
 let response;
 try{response=await fetcher(ANT_LING_ENDPOINT,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model:ANT_LING_MODEL,input:text,voice,response_format:'wav',sample_rate:24000}),signal:combined});}
 catch{throw Error('百灵 TTS 请求失败或超时，请检查网络');}
 if(!response.ok){
  let detail='';
  try{const p=await response.json();detail=String(p.error?.message||p.message||p.error?.code||p.code||'').slice(0,700);}catch{}
  const hint=response.status===401||response.status===403?'；请检查百灵 Key 或权限':response.status===429?'；请求限流或额度不足':response.status===400?'；请检查音色或请求参数':'';
  throw Error(('百灵 TTS HTTP '+response.status+hint+(detail?'：'+detail:'')).split(key).join('[已隐藏]'));
 }
 const reader=response.body?.getReader();
 if(!reader)throw Error('百灵 TTS 返回空音频');
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024)throw Error('百灵音频超过32MB');chunks.push(Buffer.from(value));}}
 finally{await reader.cancel().catch(()=>{});}
 const bytes=Buffer.concat(chunks);
 if(bytes.length<=44||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw Error('百灵 TTS 未返回有效 WAV 音频，请检查接口响应');
 return bytes;
}
