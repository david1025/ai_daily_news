import {test} from 'node:test';
import assert from 'node:assert/strict';
import {environmentCommands,checkEnvironment} from '../environment.mjs';

test('environment commands are available for Windows, macOS and Linux',()=>{
 const win=environmentCommands('win32'),mac=environmentCommands('darwin'),linux=environmentCommands('linux');
 assert.match(win.node,/winget/);assert.match(mac.node,/brew/);assert.match(linux.node,/nvm/);
 assert.match(win.ffmpeg,/winget/);assert.match(mac.ffmpeg,/brew install ffmpeg/);assert.match(linux.ffmpeg,/apt-get/);
 assert.match(win.edgeTts,/py -m pip/);assert.match(mac.edgeTts,/python3 -m pip/);
 assert.match(linux.fonts,/fonts-noto-cjk/);assert.equal(win.chromium,'npx playwright install chromium');
});

test('environment diagnostic lists every required and optional dependency without exposing secrets',async()=>{
 const result=await checkEnvironment(),ids=new Set(result.items.map(x=>x.id));
 for(const id of ['node','npm','playwright','chromium','ffmpeg','fonts','python','edge-tts','macos-tts','qwen-plan','qwen-pay','ant-ling','storage'])assert.ok(ids.has(id),'missing environment item '+id);
 assert.equal(result.platform,process.platform);assert.ok(result.checkedAt);assert.ok(result.summary.total>=12);
 for(const item of result.items){assert.ok(['ok','configured','configurable','missing','warning','not_applicable'].includes(item.status));assert.equal(typeof item.required,'boolean');assert.ok(item.name);assert.ok(item.group);}
 if(process.env.QWEN_TTS_API_KEY)assert.ok(!JSON.stringify(result).includes(process.env.QWEN_TTS_API_KEY));
});
