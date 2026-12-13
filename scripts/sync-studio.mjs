import {readFile,writeFile} from 'node:fs/promises';

const clientPath=new URL('../client.js',import.meta.url);
const [client,html]=await Promise.all([
 readFile(clientPath,'utf8'),readFile(new URL('../index.html',import.meta.url),'utf8')
]);
const declaration=/^    const studio=.*;$/m;
if(!declaration.test(client))throw Error('找不到 client.js 内嵌编辑器声明');
const updated=client.replace(declaration,()=>`    const studio=${JSON.stringify(html)};`);
if(updated!==client)await writeFile(clientPath,updated,'utf8');
