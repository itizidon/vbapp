import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
const frontend=fileURLToPath(new URL('../../',import.meta.url));
const here=fileURLToPath(new URL('./',import.meta.url));
const server=await createServer({configFile:false,root:frontend,esbuild:{jsx:'automatic'},plugins:[{
 name:'next-static-images',
 enforce:'pre',
 resolveId(source){if(source.includes('/public/')&&source.endsWith('.png'))return '\0static-image:'+source.split('/public/')[1];},
 load(id){if(id.startsWith('\0static-image:'))return `export default {src:${JSON.stringify('/'+id.slice(14))},width:1024,height:1024};`;},
}],resolve:{alias:[
 {find:/^@\/lib\/hooks$/,replacement:here+'hooks.ts'},
 {find:'@clerk/nextjs',replacement:here+'clerk.ts'},
 {find:'next/navigation',replacement:here+'navigation.ts'},
 {find:'next/link',replacement:here+'link.tsx'},
 {find:'next/image',replacement:here+'image.tsx'},
 {find:'@',replacement:frontend+'src'},
]},server:{host:'127.0.0.1',port:3019,strictPort:true}});
await server.listen();
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{await server.close();process.exit(0);});
