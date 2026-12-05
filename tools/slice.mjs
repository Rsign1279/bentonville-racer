import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {drive,launch,observe,sample,state} from './browser.mjs';
await mkdir('artifacts',{recursive:true});
const b=await launch(),summary={profile:'Pixel 6 class: 915×412 CSS, DPR 2.625, touch, 4× CPU slowdown; desktop GPU',budgetFps:60};
let page,log;
try{
  page=await b.newPage({viewport:{width:915,height:412},deviceScaleFactor:2.625,isMobile:true,hasTouch:true});
  log=observe(page);const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await page.addInitScript(()=>{
    window.racerTestPad=null;Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.racerTestPad]});
  });
  await drive(page);
  const initial=await state(page);
  await page.keyboard.down('ArrowUp');await page.waitForTimeout(1450);await page.keyboard.up('ArrowUp');
  let s=await state(page);assert.ok(Math.hypot(s.x-initial.x,s.z-initial.z)>1,JSON.stringify(s));summary.keyboard={metres:Math.hypot(s.x-initial.x,s.z-initial.z),initial,end:s};
  const x=await page.locator('[data-drive="steer"]').boundingBox(),y=await page.locator('[data-drive="pedals"]').boundingBox(),n=await page.locator('[data-drive="nitro"]').boundingBox();
  assert.ok(x&&y&&n,'touch controls shown');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x.x+x.width*.79,y:x.y+x.height*.5,id:1},{x:y.x+y.width*.5,y:y.y+y.height*.2,id:2},{x:n.x+n.width*.5,y:n.y+n.height*.5,id:3}]});
  await page.waitForFunction(()=>{const i=window.__racer.debug().input;return Math.abs(i.steer)>.2&&i.throttle>.2&&i.nitro});
  summary.touch=(await state(page)).input;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.evaluate(()=>{const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));buttons[7]={pressed:true,touched:true,value:.70};window.racerTestPad={id:'QA Xbox standard',mapping:'standard',index:0,connected:true,axes:[.5,0,0,0],buttons,timestamp:performance.now()};});
  await page.waitForFunction(()=>{const i=window.__racer.debug().input;return i.scheme==='controller'&&i.throttle>.6&&i.steer>.1});
  summary.controller=(await state(page)).input;await page.evaluate(()=>{window.racerTestPad=null});
  await page.keyboard.press('r');await page.waitForTimeout(350);
  await page.keyboard.down('ArrowUp');summary.performance=await sample(page,180);await page.keyboard.up('ArrowUp');
  summary.scene=await state(page);
  await page.screenshot({path:'artifacts/slice-mobile.png'});log.clean();
  assert.ok(summary.performance.meanMs<=16.75,`Mean ${summary.performance.meanMs.toFixed(2)}ms missed the 60Hz slice budget`);
  console.log(JSON.stringify({profile:summary.profile,performance:summary.performance,scene:summary.scene,keyboard:summary.keyboard.metres,touch:summary.touch,controller:summary.controller},null,2));
}catch(e){summary.failure=String(e);process.exitCode=1;console.error(e);await page?.screenshot({path:'artifacts/slice-failed.png'}).catch(()=>{})}
finally{summary.errors=log?.errors;summary.external=log?.external;summary.httpErrors=log?.httpErrors;await writeFile('artifacts/slice.json',JSON.stringify(summary,null,2));await b.close()}
