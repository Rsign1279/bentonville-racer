import {mkdir,writeFile} from 'node:fs/promises';
import {launch,drive,observe,state} from './browser.mjs';

const browser=await launch(),out='artifacts/after';
const scenes=[
  {name:'square-day',query:'?view=square&hour=14'},
  {name:'square-night',query:'?view=square&hour=22',night:true},
  {name:'square-dusk',query:'?view=night&hour=16.75'},
  {name:'wet-night-chase',query:'?hour=22&weather=rain',night:true,wet:true},
  {name:'cockpit-speed',query:'?hour=16',cockpit:true},
  {name:'street-level',query:'?view=street&hour=14'},
  {name:'reference-day',query:'?view=refday&hour=14',viewport:{width:800,height:900}},
  {name:'reference-night',query:'?view=refnight&hour=22&seasonal=1',night:true,viewport:{width:880,height:660}},
];
await mkdir(out,{recursive:true});
async function sample(scene){
  const page=await browser.newPage({viewport:scene.viewport??{width:1600,height:900}});
  const log=observe(page);
  await drive(page,`${scene.query}&quality=cinematic`);
  if(scene.night)await page.waitForFunction(()=>window.__racer.debug().duty.night>.85);
  if(scene.wet)await page.waitForFunction(()=>window.__racer.debug().wet>.72);
  if(scene.cockpit){await page.keyboard.press('c');await page.keyboard.press('c')}
  if(scene.wet||scene.cockpit){
    await page.keyboard.down('ArrowUp');await page.waitForFunction(()=>window.__racer.debug().speed>9);
  }
  await page.addStyleTag({content:'.photo-exit,.fps,.pause-button,.toast{visibility:hidden!important}'});
  const path=`${out}/${scene.name}.png`;await page.screenshot({path});await page.keyboard.up('ArrowUp');
  log.clean();const result=await state(page);await page.close();return {name:scene.name,path,...result};
}
try{
  const outputs=[];for(const scene of scenes)outputs.push(await sample(scene));
  await writeFile(`${out}/shots.json`,JSON.stringify(outputs,null,2));
  if(process.argv.includes('--public')){
    const page=await browser.newPage({viewport:{width:1200,height:630}});
    const fs=await import('node:fs/promises'),raw=(await fs.readFile(`${out}/square-dusk.png`)).toString('base64');
    const uri=`data:image/png;base64,${raw}`;
    const webp=await page.evaluate(async src=>{
      const image=new Image();image.src=src;await image.decode();
      const c=document.createElement('canvas');c.width=1280;c.height=720;c.getContext('2d').drawImage(image,0,0,1280,720);
      return c.toDataURL('image/webp',.86).split(',')[1];
    },uri);
    await writeFile('public/square.webp',Buffer.from(webp,'base64'));
    await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;color:#f5f0de;background:linear-gradient(90deg,#142021 9%,#142021e8 31%,#14202155 70%),url("${uri}") center/cover;font-family:system-ui,sans-serif;height:100vh;display:grid;align-items:center;padding:64px}.mark{font:700 17px monospace;color:#e5ff72;text-transform:uppercase;letter-spacing:.19em}b{font-size:136px;letter-spacing:-.091em;line-height:.8;display:block;margin:26px 0}em{color:#e5ff72;display:block;font-style:normal}p{max-width:430px;line-height:1.4;font-size:22px}</style><main><div class="mark">Bentonville, Arkansas • 36.37° N</div><b>SQUARE<em>RACER</em></b><p>A street circuit built around the real Bentonville Square.</p></main>`);
    await page.screenshot({path:'public/share.png'});await page.close();
  }
}finally{await browser.close()}
