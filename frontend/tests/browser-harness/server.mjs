import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
const frontend=fileURLToPath(new URL('../../',import.meta.url));
const here=fileURLToPath(new URL('./',import.meta.url));
const server=await createServer({configFile:false,root:frontend,esbuild:{jsx:'automatic'},resolve:{alias:[
 {find:/^@\/lib\/hooks$/,replacement:here+'hooks.ts'},
 {find:'@clerk/nextjs',replacement:here+'clerk.ts'},
 {find:'next/navigation',replacement:here+'navigation.ts'},
 {find:'next/link',replacement:here+'link.tsx'},
 {find:'@',replacement:frontend+'src'},
]},server:{host:'127.0.0.1',port:3019,strictPort:true}});
await server.listen();
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{await server.close();process.exit(0);});
