import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {frames,launch,observe,state,url} from './browser.mjs';

const key='ozark-after-hours.slot.1';
const fixture=JSON.parse(await readFile(new URL('./fixtures/pre-remaster-save.json',import.meta.url),'utf8'));
const out=resolve(process.env.OUTPUT_DIR||'artifacts/consolidated-smoke');
await mkdir(out,{recursive:true});
const browser=await launch(process.env.VERIFY_RENDERER||'hardware');
const report={target:url,checks:[],controller:'synthetic Web Gamepad API; no physical hardware'};
const check=(pass,description)=>{assert.ok(pass,description);report.checks.push(description);console.log('PASS',description)};
try{
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  await context.addInitScript(({key,fixture})=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem(key,JSON.stringify(fixture));sessionStorage.setItem('seeded','1');
    }
    const state={connected:false,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0})),rumble:[]};
    const pad={id:'Xbox 360 Controller (XInput STANDARD GAMEPAD)',mapping:'standard',connected:true,index:0,axes:state.axes,buttons:state.buttons,
      vibrationActuator:{playEffect:async(type,params)=>{state.rumble.push({type,params});return 'complete'}}};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[state.connected?pad:null]});
    window.mockPad=state;
  },{key,fixture});
  const page=await context.newPage(),observer=observe(page);
  const button=name=>page.getByRole('button',{name,exact:true});
  const slot=()=>page.evaluate(k=>localStorage.getItem(k),key);
  const stage=()=>page.evaluate(()=>window.__game.race());
  const pad=()=>page.evaluate(()=>window.__padProof());
  const resumeFixture=async (caseId,override)=>{
    await page.addInitScript(({key,fixture,caseId})=>{
      if(!sessionStorage.getItem(caseId)){
        localStorage.setItem(key,JSON.stringify(fixture));sessionStorage.setItem(caseId,'1');
      }
    },{key,caseId,fixture:{...fixture,...override}});
    await page.reload({waitUntil:'networkidle'});await frames(page,3);await button('Continue game').click();
  };
  const analog=(kind,index,val)=>page.evaluate(([kind,index,val])=>{
    const p=window.mockPad;p.connected=true;
    if(kind==='axes')p.axes[index]=val;else Object.assign(p.buttons[index],{value:val,pressed:val>.5});
  },[kind,index,val]);
  await page.goto(`${url}/?verify&padverify`,{waitUntil:'networkidle'});
  await frames(page,3);
  const osm=await page.evaluate(()=>window.__game.auditOsm());
  check(osm.length>=12&&osm.every(x=>x.ok),'OSM runtime registration and legacy graph invariants passed');
  report.osm=osm;
  await button('Continue game').click();
  await page.keyboard.press('p');
  for(const [id,name,vehicle] of [
    ['sprint','Greenway Trail Sprint','Bike'],['circuit','Downtown Circuit','Sprint'],['drift','Square Drift','GT'],
  ]){
    const before=await state(page),stored=await slot();
    await button('Exhibition races').click();
    await page.locator(`[data-action="race-${id}"]`).click();
    await page.waitForFunction(id=>window.__game.race().mode===id,id);
    await frames(page,22);
    const r=await stage(),s=await state(page);
    check(r.status==='running'&&r.name===name&&r.time>0&&s.vehicle===vehicle,`${name} starts with its loaner and live clock`);
    check(s.mission.left===before.mission.left&&s.cash===before.cash&&await slot()===stored,`${name} freezes the contract and does not write the save`);
    await page.keyboard.press('p');await button('Leave race').click();await page.keyboard.press('p');
    const restored=await state(page);
    check(restored.vehicle===before.vehicle&&restored.stars===before.stars&&Math.hypot(restored.x-before.x,restored.z-before.z)<.25,`${name} returns to the existing car, location, and wanted level`);
  }
  await resumeFixture('wall-fixture',{x:82,z:47,yaw:Math.PI,stars:0});
  await page.waitForFunction(()=>window.__game.suspension().grounded===4);
  check((await page.evaluate(()=>window.__game.suspension())).vehicle==='Courier','Mounted story Courier settles onto four Rapier wheel contacts');
  await analog('axes',2,.73);await frames(page,8);
  const facing=await pad();
  check(facing.input.lookX>.2,'Right stick moves the product camera via the standard axis');
  await analog('axes',2,0);await analog('buttons',7,.02);await frames(page,5);
  check((await pad()).input.throttle===0,'RT stays zero below the 0.025 floor');
  await analog('buttons',7,.18);await frames(page,5);
  const partial=await pad();
  check(partial.product==='ozark-after-hours'&&partial.input.throttle>.12&&partial.input.throttle<.18,'Partial RT reaches the actual product as analog throttle');
  await analog('buttons',7,1);
  await page.waitForFunction(()=>window.__padProof().speed>3);
  await analog('buttons',7,0);await analog('buttons',6,.8);await frames(page,7);
  check((await pad()).input.brake>.7,'LT reaches the actual product as analog brake');
  await analog('buttons',6,0);await analog('buttons',7,1);
  await page.waitForFunction(()=>window.__padProof().rumble?.reason==='wall'&&window.__padProof().rumble.result==='complete',null,{timeout:11000});
  report.impact=(await pad()).impact;report.rumble=await page.evaluate(()=>window.mockPad.rumble);
  check(report.impact.reason==='wall'&&report.impact.strength>3&&report.rumble.at(-1).type==='dual-rumble','Live wall contact requests rumble on the mocked actuator');
  await page.evaluate(()=>{window.mockPad.connected=false});await frames(page,6);
  check((await pad()).input.scheme==='keyboard','Disconnect returns input to keyboard');
  await resumeFixture('overlap-fixture',{x:81.7,z:4,yaw:Math.PI,stars:0});
  await frames(page,650);
  const recovered=await state(page);
  report.overlapRecovery={x:recovered.x,z:recovered.z,cash:recovered.cash,health:recovered.health,vehicle:recovered.vehicle,damage:recovered.damage};
  check(recovered.vehicle==='Courier'&&recovered.cash===fixture.cash&&recovered.health===fixture.health&&recovered.damage===fixture.vehicle.damage
    &&recovered.mission.job==='delivery'&&recovered.mission.phase==='route','A save inside the moved courthouse resumes outside without hospital, fees, or contract loss');
  check(Math.hypot(recovered.x-81.7,recovered.z-4)>20&&Math.hypot(recovered.x-81.7,recovered.z-4)<33,'An overlapping save moves only to nearby clearance');
  observer.assertClean();report.errors=observer.errors;report.externalRequests=observer.externalRequests;
  console.log(`${report.checks.length} consolidated checks passed`);
}catch(error){report.failure=String(error);console.error(error);process.exitCode=1}
finally{await writeFile(resolve(out,'runtime.json'),JSON.stringify(report,null,2));await browser.close()}
