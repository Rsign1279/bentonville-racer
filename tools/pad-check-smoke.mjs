import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

const url=new URL('/pad-check.html',process.env.VERIFY_URL||'http://127.0.0.1:4173');
const browser=await launch();
try{
  const context=await browser.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
  await context.addInitScript(()=>{
    const state={connected:false,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0})),vibrationCalls:0};
    const pad={id:'Mock Xbox Wireless Controller · Playwright fixture',index:0,mapping:'standard',connected:true,axes:state.axes,buttons:state.buttons,vibrationActuator:{playEffect:async()=>{state.vibrationCalls++;return 'complete'}}};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[state.connected?pad:null]});
    window.probe={state};
  });
  const page=await context.newPage(),errors=[],external=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(new URL(r.url()).protocol.startsWith('http')&&new URL(r.url()).origin!==url.origin)external.push(r.url())});
  await page.goto(url.href);
  await page.getByRole('heading',{name:'Xbox controller check'}).waitFor();
  await page.locator('#device').filter({hasText:'Waiting'}).waitFor();
  await page.evaluate(()=>{window.probe.state.connected=true});
  await page.locator('#device').filter({hasText:'transport not exposed'}).waitFor();
  for(let i=0;i<4;i++)for(const value of [-1,1]){
    await page.evaluate(([i,v])=>{window.probe.state.axes[i]=v},[i,value]);
    const input=[['lsLeft','lsRight'],['lsUp','lsDown'],['rsLeft','rsRight'],['rsUp','rsDown']][i][value<0?0:1];
    await page.locator(`[data-input="${input}"].seen`).waitFor();
    await page.evaluate(i=>{window.probe.state.axes[i]=0},i);
  }
  for(const i of [6,7]){
    await page.evaluate(i=>{window.probe.state.buttons[i].value=.14},i);
    await page.waitForTimeout(190);
    await page.evaluate(i=>{window.probe.state.buttons[i].value=1},i);
    await page.locator(`[data-input="${i===6?'lt':'rt'}"].seen`).waitFor();
  }
  await page.evaluate(()=>{for(let i=0;i<17;i++)if(i!==6&&i!==7)window.probe.state.buttons[i].value=1});
  await page.locator('[data-input="b16"]').count().then(n=>assert.equal(n,0));
  await page.locator('#progress').filter({hasText:'24 / 25'}).waitFor();
  await page.getByRole('button',{name:'Test rumble'}).click();
  await page.getByRole('button',{name:'I felt it',exact:true}).click();
  await page.locator('#progress.complete').waitFor();
  assert.equal(await page.evaluate(()=>window.probe.state.vibrationCalls),1);
  await page.evaluate(()=>{window.probe.state.connected=false});
  await page.locator('#device').filter({hasText:'Controller disconnected'}).waitFor();
  await page.reload();
  await page.locator('#progress.complete').waitFor();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('ozark-after-hours.pad-check.v1')));
  assert.equal(stored.devices[0].mapping,'standard');
  assert.equal(stored.devices[0].transport,null);
  assert.equal(stored.devices[0].inputs.lsUp.peak,-1);
  assert.equal(stored.devices[0].inputs.rt.high,1);
  assert.equal(stored.devices[0].inputs.rt.mid,true);
  assert.deepEqual(stored.connections.map(c=>c.type),['connect','disconnect']);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download JSON'}).click()]);
  assert.equal(download.suggestedFilename(),'ozark-pad-check.json');
  await page.getByRole('button',{name:'Copy JSON'}).click();
  await page.locator('#action').filter({hasText:'JSON copied.'}).waitFor();
  assert.equal(await page.evaluate(async()=>JSON.parse(await navigator.clipboard.readText()).devices[0].inputs.rsUp.peak),-1);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(`PASS 25/25 mocked input, rumble acknowledgement, disconnect, reload persistence, JSON download and clipboard at ${url.href}. Zero console errors or external requests. Not physical verification.`);
}finally{await browser.close()}
