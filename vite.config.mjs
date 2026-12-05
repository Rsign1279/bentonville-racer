import {defineConfig} from 'vite';
import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export default defineConfig({
  build:{
    rollupOptions:{output:{manualChunks(id){
      if(id.includes('/@dimforge/'))return 'physics';
      if(id.includes('/node_modules/three/'))return 'three';
      if(id.endsWith('/src/world/map.json'))return 'downtown';
    }}},
  },
  plugins:[{
    name:'square-offline',
    transformIndexHtml(html){
      const host=process.env.VERCEL_PROJECT_PRODUCTION_URL;
      return host&&/^[a-z0-9.-]+$/i.test(host)?html.replaceAll('content="/share.png"',`content="https://${host}/share.png"`):html;
    },
    async closeBundle(){
      const root=resolve('dist');
      const entries=(await readdir(root,{recursive:true,withFileTypes:true})).filter(x=>x.isFile()).map(x=>resolve(x.parentPath??x.path,x.name).slice(root.length).replaceAll('\\','/')).sort();
      const sum=createHash('sha256');
      for(const file of entries)sum.update(file).update(await readFile(`${root}${file}`));
      const worker=await readFile('tools/offline.js','utf8');
      await writeFile(`${root}/sw.js`,worker.replace('"__RELEASE__"',JSON.stringify(sum.digest('hex').slice(0,15))).replace('"__PRECACHE__"',JSON.stringify(['/',...entries])));
    },
  }],
});
