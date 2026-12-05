import { spawn } from 'node:child_process';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import {launch,previewHeaders} from './browser.mjs';

const root=resolve(import.meta.dirname,'..'),out=resolve(root,process.env.OUTPUT_DIR||'artifacts');
const url=process.env.VERIFY_URL||'http://127.0.0.1:4173',width=Number(process.env.VIEW_WIDTH||1920),height=Number(process.env.VIEW_HEIGHT||1080);
const mode=process.env.VERIFY_RENDERER||(process.platform==='win32'?'hardware':'swiftshader');
await mkdir(out,{recursive:true});
let server,browser,page;const errors=[],external=[],summary={mode,viewport:`${width}×${height}`,shots:[],checks:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ready=async()=>{try{return (await fetch(url,{signal:AbortSignal.timeout(3000),redirect:'manual',headers:previewHeaders})).ok}catch{return false}};
const ok=(v,msg)=>{assert.ok(v,msg);summary.checks.push(msg);console.log('PASS',msg)};
try{
  if(!await ready()){
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname),'Hosted candidate was not reachable with the configured preview session');
    server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',new URL(url).port,'--strictPort'],{cwd:root,stdio:'inherit',windowsHide:true});
    for(let i=0;i<60&&!await ready();i++)await sleep(250);
    assert(await ready(),'Build first: npm run build');
  }
  browser=await launch(mode);
  page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});page.setDefaultTimeout(30000);
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error('BROWSER',m.text())}});
  page.on('pageerror',e=>{errors.push(String(e));console.error('UNCAUGHT',String(e))});
  page.on('request',r=>{if(r.url().startsWith('http')&&new URL(r.url()).origin!==new URL(url).origin)external.push(r.url())});
  await page.goto(url+'/?verify',{waitUntil:'networkidle',timeout:90000});
  await page.waitForFunction(()=>window.__game?.debug().frames>4,null,{timeout:90000});
  const state=()=>page.evaluate(()=>window.__game.debug());
  const shot=async name=>{await page.screenshot({path:resolve(out,name+'.png'),timeout:60000});summary.shots.push(name);console.log('SHOT',name)};
  const waitFrames=async n=>{const f=(await state()).frames;await page.waitForFunction(f=>window.__game.debug().frames>=f,f+n,{timeout:120000})};
  await shot('00-title');
  const start=page.getByRole('button',{name:/new game|new session|start exploring|begin journey|start game|new run|enter bentonville|start.*field|begin.*run/i}).first();
  if(await start.count())await start.click();else await page.locator('[data-action="new"],[data-act="new"]').first().click();
  await page.waitForFunction(()=>window.__game.debug().screen==='playing');const before=await state();
  if(mode==='swiftshader')ok(before.softwareRenderer,'SwiftShader was identified as a software renderer');
  if(before.softwareRenderer)ok(!before.autoResolution&&before.resolution===.4&&!before.shadows&&before.drawDistance===180,'Software boot selected Low: fixed 40%, shadows off, 180 m draw distance');
  else ok(before.quality==='balanced'&&!before.autoResolution&&before.resolution===1&&before.shadows,'Hardware boot selects Balanced: fixed native internal resolution with shadows on');
  summary.defaultQuality={software:before.softwareRenderer,auto:before.autoResolution,scale:before.resolution,shadows:before.shadows,distance:before.drawDistance};
  await page.keyboard.down('w');await page.waitForTimeout(530);await page.keyboard.up('w');const walked=await state();
  ok(Math.hypot(walked.x-before.x,walked.z-before.z)>.35,'W moved the player on foot');
  await page.keyboard.press('e');await page.waitForFunction(()=>window.__game.debug().inVehicle);
  const parked=await state();await page.keyboard.down('w');await page.waitForTimeout(3000);await page.keyboard.up('w');const moving=await state();
  ok(moving.inVehicle&&moving.odometer>parked.odometer+1&&moving.frames>parked.frames,'Entered via E and travelled under three seconds of throttle');
  summary.drive={vehicle:moving.vehicle,metres:moving.odometer-parked.odometer,speedMps:moving.speed,frames:moving.frames-parked.frames};
  await page.keyboard.press('c');await waitFrames(2);ok((await state()).cockpit&&Math.abs((await state()).speed)>0,'Driver camera is inside a moving car');await shot('03-driver');
  for(const [view,name] of [['square','01-square'],['museum','02-pond'],['chase','04-night-chase']]){
    await page.evaluate(v=>window.__game.vantage(v),view);await waitFrames(5);if(view==='chase'){const s=await state();ok(s.stars===2&&s.police>=2&&s.night>.9,'Night chase has two active police units and two stars')}
    await shot(name);
  }
  await page.evaluate(()=>window.__game.reset());await waitFrames(10);
  const s=await state();ok(s.traffic>0&&s.peds>0,'Traffic and pedestrian pools populated');summary.pools={traffic:s.traffic,peds:s.peds};
  summary.trafficAudit=await page.evaluate(()=>window.__game.auditTraffic());
  const a=summary.trafficAudit;
  console.log('TRAFFIC',JSON.stringify(a.cases));
  ok(a.terminalNodes.length>0&&a.excludedEdges>0&&a.throughHighwayEdges>0&&a.cases.every(c=>!c.terminalRouting&&c.smallestPool===12),'Traffic stays on through lanes at the default 12-car density');
  ok(a.cases.every(c=>c.violationAt===null&&c.worstSeconds<=a.maxSeconds),`No cluster of ${a.minCluster}+ cars stationary over ${a.maxSeconds}s in four ${a.seconds}s simulations`);
  await page.keyboard.press('m');ok((await state()).screen==='map','M opened the city atlas');await shot('05-atlas');await page.keyboard.press('m');
  await page.evaluate(()=>window.__game.travel(window.__game.doors.shop.x+1.5,window.__game.doors.shop.z));await waitFrames(3);await page.keyboard.press('f');await waitFrames(3);ok((await state()).interior==='shop','F entered the shop trigger');await shot('06-shop');
  await page.evaluate(()=>{window.__game.reset();window.__game.travel(8,27,-Math.PI/2)});
  await page.keyboard.press('f');await waitFrames(2);ok((await state()).mission.job==='delivery','Dispatch marker accepted a delivery contract');
  await page.evaluate(()=>{const {x,z}=window.__game.debug().target;window.__game.travel(x,z,Math.PI/2)});
  await page.keyboard.press('e');await page.waitForFunction(()=>window.__game.debug().mission.phase==='route');
  await page.keyboard.press('p');const saved=await state();
  await page.reload({waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Continue game'}).click();
  await waitFrames(3);const loaded=await state();
  ok(loaded.vehicle==='Courier'&&loaded.mission.job==='delivery'&&loaded.mission.phase==='route'
    &&Math.hypot(loaded.x-saved.x,loaded.z-saved.z)<.5&&loaded.cash===saved.cash,'Continue restored the mounted Courier, dispatch phase, position, and cash');
  await page.evaluate(()=>window.__game.reset());await waitFrames(15);
  const glInfo=await page.evaluate(()=>{const gl=document.getElementById('world').getContext('webgl2');const ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)});
  const timing=await page.evaluate(()=>new Promise(done=>{const samples=[];let last=0;function next(t){if(last)samples.push(t-last);last=t;if(samples.length<120)requestAnimationFrame(next);else {const sorted=[...samples].sort((a,b)=>a-b);done({frames:samples.length,averageMs:samples.reduce((a,b)=>a+b,0)/samples.length,p95Ms:sorted[113],maxMs:sorted[119]})}}requestAnimationFrame(next)}));
  summary.performance={...timing,renderer:glInfo,state:await state()};console.log('PERF',JSON.stringify({viewport:summary.viewport,renderer:glInfo,...timing}));
  if(before.softwareRenderer)ok(summary.performance.state.resolution===.4&&!summary.performance.state.shadows,'Software stayed at the fixed Low preset');
  else ok(!summary.performance.state.autoResolution&&summary.performance.state.resolution===1,'Balanced held native resolution throughout the hardware test');
  ok(errors.length===0,'No page or console errors');ok(external.length===0,'No external requests');
  summary.performanceGate={applied:!before.softwareRenderer,limitMs:33,passed:before.softwareRenderer?null:timing.averageMs<=33};
  if(before.softwareRenderer)console.log(`INFO Software 120-frame mean ${timing.averageMs.toFixed(2)} ms; the 33 ms timing gate applies to hardware only`);
  else ok(summary.performanceGate.passed,`120-frame mean ${timing.averageMs.toFixed(2)} ms <= 33 ms on hardware`);
}catch(e){summary.failure=String(e);process.exitCode=1;console.error(e);if(page)await page.screenshot({path:resolve(out,'failure.png'),timeout:10000}).catch(()=>{})}
finally{summary.errors=errors;summary.externalRequests=external;await writeFile(resolve(out,'verification.json'),JSON.stringify(summary,null,2));await browser?.close();server?.kill()}
