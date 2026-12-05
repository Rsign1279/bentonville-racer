import assert from 'node:assert/strict';
import {launch,url,observe} from './browser.mjs';

const results=[];
async function test(name,fn){
  try{await fn();results.push({name,ok:true});console.log(`  ok   ${name}`);}
  catch(error){results.push({name,ok:false,error});console.log(`  FAIL ${name}\n       ${String(error?.message??error).split('\n')[0]}`);}
}
const near=(actual,expected,tolerance,label)=>{
  assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: expected ${expected} ±${tolerance}, got ${actual}`);
};
const debug=page=>page.evaluate(()=>window.__racer.debug());
const until=async(page,fn,label,timeout=15000,arg)=>{
  try{await page.waitForFunction(fn,arg,{timeout});}
  catch{throw Error(`timed out waiting for ${label}`);}
};

const {results:evidenced,evidence}=await new Promise(async resolve=>{
  const browser=await launch();
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  const mockPad=async()=>context.addInitScript(()=>{
    const state={connected:false,axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    const pad={id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',index:0,connected:true,mapping:'standard',timestamp:0,axes:state.axes,buttons:state.buttons,vibrationActuator:{playEffect:async()=>'complete'},hapticActuators:[]};
    window.__pad={state,connect(on){state.connected=on;const event=new Event(on?'gamepadconnected':'gamepaddisconnected');Object.defineProperty(event,'gamepad',{value:pad});window.dispatchEvent(event);},press(index,value){state.buttons[index]={pressed:value>0.5,value};},move(axis,value){state.axes[axis]=value;}};
    navigator.getGamepads=()=>[state.connected?pad:null];
  });
  await mockPad();
  const page=await context.newPage();
  const net=observe(page);
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(String(error)));
  const html=await context.request.get(url+'/');
  const index=await html.text();
  const sw=await context.request.get(url+'/sw.js');
  const manifest=await context.request.get(url+'/manifest.webmanifest');
  const icon=await context.request.get(url+'/icon-512.png');

  await test('release index is the built bundle, not dev sources',async()=>{
    assert.equal(html.status(),200);
    assert.match(index,/\/assets\/index-[A-Za-z0-9_-]+\.js/);
    assert.doesNotMatch(index,/\/src\/main\.ts/);
  });

  await test('service worker is emitted as real JavaScript with a release precache',async()=>{
    assert.equal(sw.status(),200);
    assert.match(sw.headers()['content-type'],/javascript/);
    const body=await sw.text();
    assert.match(body,/square-racer-['"]\s*\+\s*"[a-f0-9]{15}"/);
    assert.doesNotMatch(body,/__RELEASE__|__PRECACHE__/);
    const precache=JSON.parse(body.match(/const PRECACHE=(\[[^\]]*\])/)[1]);
    assert.ok(precache.includes('/'),'precache must include the app shell');
    const assets=precache.filter(path=>path.startsWith('/assets/'));
    assert.ok(assets.length>=5,`expected built asset entries, got ${assets.length}`);
    for(const entry of ['/manifest.webmanifest','/icon-192.png','/icon-512.png'])assert.ok(precache.includes(entry),`missing ${entry}`);
    assert.ok(index.includes(assets.find(asset=>/index-[^/]+\.js$/.test(asset))),'entry script not in the HTML shell');
    assert.ok(assets.some(asset=>/\/assets\/three-[^/]+\.js$/.test(asset)),'three chunk not precached');
    assert.ok(assets.some(asset=>/\/assets\/physics-[^/]+\.js$/.test(asset)),'physics chunk not precached');
  });

  await test('web app manifest and install icons are served',async()=>{
    assert.equal(manifest.status(),200);
    const data=JSON.parse(await manifest.text());
    assert.equal(data.start_url,'/');
    assert.equal(data.display,'standalone');
    assert.ok(data.icons.some(icon=>icon.sizes==='512x512'),'512 icon missing');
    assert.ok(data.icons.some(icon=>icon.purpose?.includes('maskable')),'no maskable icon declared');
    assert.equal(icon.status(),200);
    const bytes=await icon.body();
    assert.deepEqual([...bytes.subarray(0,4)],[0x89,0x50,0x4e,0x47]);
    assert.equal(bytes.readUInt32BE(16),512);
    assert.equal(bytes.readUInt32BE(20),512);
  });

  await page.goto(url+'/',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Start driving'}).click();
  await until(page,()=>window.__racer?.debug().ticks>25,'first frame batch');
  await until(page,()=>window.__racer.debug().frames>40,'renderer warm-up');
  const start=await debug(page);

  await test('debug surface reports quality and a live hardware renderer',async()=>{
    assert.equal(typeof start.quality,'string');
    assert.ok(['performance','balanced','cinematic'].includes(start.quality));
    assert.ok(start.width>0&&start.height>0);
    assert.doesNotMatch(start.adapter,/swiftshader|llvmpipe/i);
    assert.ok(start.calls>0&&start.triangles>1000);
  });

  await page.keyboard.down('ArrowUp');
  await until(page,()=>window.__racer.debug().input.throttle===1,'throttle from ArrowUp');
  await until(page,()=>window.__racer.debug().speed>4,'speed from ArrowUp');
  await until(page,start=>Math.hypot(window.__racer.debug().x-start.x,window.__racer.debug().z-start.z)>2,'travel from ArrowUp',5000,start);
  const afterUp=await debug(page);
  await test('ArrowUp accelerates with a real keyboard event',async()=>{
    assert.equal(afterUp.input.throttle,1);
    assert.equal(afterUp.input.scheme,'keyboard');
    assert.ok(afterUp.speed>afterUp.input.throttle*4);
  });

  await page.keyboard.down('ArrowRight');
  await until(page,page=>window.__racer.debug().input.steer===1,'right steer',5000);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowLeft');
  await until(page,()=>window.__racer.debug().input.steer===-1,'left steer',5000);
  await page.keyboard.up('ArrowLeft');
  await test('ArrowRight and ArrowLeft steer both directions',()=>{});
  await page.keyboard.up('ArrowUp');

  await page.keyboard.down('KeyW');
  await until(page,()=>window.__racer.debug().input.throttle===1,'throttle from KeyW');
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyD');
  await until(page,()=>window.__racer.debug().input.steer===1,'steer from KeyD');
  await page.keyboard.up('KeyD');
  await page.keyboard.down('KeyA');
  await until(page,()=>window.__racer.debug().input.steer===-1,'steer from KeyA');
  await page.keyboard.up('KeyA');
  await test('WASD mirrors arrows for throttle and steering',()=>{});

  await page.keyboard.down('KeyS');
  await until(page,()=>window.__racer.debug().input.brake===1,'brake from KeyS');
  await page.keyboard.up('KeyS');
  await page.keyboard.down('ArrowDown');
  await until(page,()=>window.__racer.debug().input.brake===1,'brake from ArrowDown');
  await page.keyboard.up('ArrowDown');
  await test('KeyS and ArrowDown both brake',()=>{});

  await page.keyboard.down('Space');
  await until(page,()=>window.__racer.debug().input.handbrake===true,'handbrake from Space');
  await page.keyboard.up('Space');
  await page.keyboard.down('ShiftLeft');
  await until(page,()=>window.__racer.debug().input.nitro===true,'nitro from ShiftLeft');
  await page.keyboard.up('ShiftLeft');
  await test('Space is handbrake and Shift is nitro',()=>{});

  const viewStart=(await debug(page)).view;
  await page.keyboard.press('KeyC');
  await until(page,start=>window.__racer.debug().view===(start+1)%4,'camera cycle',5000,viewStart);
  await test('C cycles the camera view',()=>{});

  await page.keyboard.down('KeyW');
  await until(page,()=>window.__racer.debug().speed>3,'drive before reset');
  await page.keyboard.up('KeyW');
  const beforeReset=await debug(page);
  await page.keyboard.press('KeyR');
  await until(page,()=>window.__racer.debug().speed<1&&Math.abs(window.__racer.debug().x+46)<3,'reset to spawn',5000);
  const afterReset=await debug(page);
  await test('R resets the car to the Square',async()=>{
    assert.ok(Math.hypot(afterReset.x-beforeReset.x,afterReset.z-beforeReset.z)>1);
    near(afterReset.z,30,1.5,'spawn z');
    near(afterReset.x,-46,1.5,'spawn x');
  });

  await page.keyboard.press('KeyP');
  await until(page,()=>window.__racer.debug().phase==='pause','pause from KeyP');
  assert.equal(await page.locator('[data-ui="pause"]').isVisible(),true);
  const ticksBeforePause=(await debug(page)).ticks;
  await page.waitForTimeout(400);
  const pausedTicks=(await debug(page)).ticks;
  await page.keyboard.press('KeyP');
  await until(page,()=>window.__racer.debug().phase==='driving','resume from KeyP');
  await page.keyboard.press('Escape');
  await until(page,()=>window.__racer.debug().phase==='pause','pause from Escape');
  await page.keyboard.press('Escape');
  await until(page,()=>window.__racer.debug().phase==='driving','resume from Escape');
  await test('P and Escape pause and resume without advancing physics',async()=>{
    assert.equal(pausedTicks,ticksBeforePause);
    assert.equal(await page.locator('[data-ui="pause"]').isVisible(),false);
  });

  await page.evaluate(()=>window.__pad.connect(true));
  await until(page,()=>!document.querySelector('[data-ui="toast"]').hidden,'controller connected toast');
  const connectedToast=await page.locator('[data-ui="toast"]').textContent();
  await page.evaluate(()=>window.__pad.press(7,1));
  await until(page,()=>window.__racer.debug().input.scheme==='controller','controller scheme');
  await until(page,()=>window.__racer.debug().input.throttle===1,'RT throttle');
  await until(page,()=>window.__racer.debug().speed>3,'RT speed');
  await page.evaluate(()=>window.__pad.press(7,0));
  await page.evaluate(()=>window.__pad.press(6,1));
  await until(page,()=>window.__racer.debug().input.brake===1,'LT brake');
  await page.evaluate(()=>window.__pad.press(6,0));
  await test('mocked standard Xbox RT throttles and LT brakes',async()=>{
    assert.match(connectedToast,/Controller connected/);
  });

  await page.evaluate(()=>window.__pad.press(0,1));
  await until(page,()=>window.__racer.debug().input.handbrake===true,'A handbrake');
  await page.evaluate(()=>window.__pad.press(0,0));
  await page.evaluate(()=>window.__pad.press(2,1));
  await until(page,()=>window.__racer.debug().input.nitro===true,'X nitro');
  await page.evaluate(()=>window.__pad.press(2,0));
  await test('Xbox A is handbrake and X is nitro',()=>{});

  const padView=(await debug(page)).view;
  await page.evaluate(()=>window.__pad.press(3,1));
  await until(page,start=>window.__racer.debug().view===(start+1)%4,'Y camera',5000,padView);
  await page.evaluate(()=>window.__pad.press(3,0));
  await test('Xbox Y cycles the camera',()=>{});

  await page.evaluate(()=>window.__pad.press(7,1));
  await until(page,()=>window.__racer.debug().speed>4,'drive before pad reset');
  await page.waitForTimeout(500);
  await page.evaluate(()=>window.__pad.press(7,0));
  const padBefore=await debug(page);
  await page.evaluate(()=>window.__pad.press(1,1));
  await until(page,()=>window.__racer.debug().speed<1&&Math.abs(window.__racer.debug().x+46)<3,'B reset',5000);
  const padAfter=await debug(page);
  await page.evaluate(()=>window.__pad.press(1,0));
  await test('Xbox B resets the car',async()=>{
    assert.ok(Math.hypot(padAfter.x-padBefore.x,padAfter.z-padBefore.z)>0.5);
    near(padAfter.x,-46,1.5,'pad reset x');
  });

  await page.evaluate(()=>window.__pad.press(9,1));
  await until(page,()=>window.__racer.debug().phase==='pause','Start pause',5000);
  await page.evaluate(()=>window.__pad.press(9,0));
  await page.waitForTimeout(120);
  await page.evaluate(()=>window.__pad.press(9,1));
  await until(page,()=>window.__racer.debug().phase==='driving','Start resume',5000);
  await page.evaluate(()=>window.__pad.press(9,0));
  await test('Xbox Start / Menu pauses and resumes',()=>{});

  await page.evaluate(()=>window.__pad.connect(false));
  await until(page,()=>window.__racer.debug().input.scheme==='keyboard','scheme fallback after unplug',5000);
  const unplugged=await page.locator('[data-ui="toast"]').textContent();
  await test('controller hot-unplug falls back to keyboard with a notice',()=>{
    assert.match(unplugged,/Controller disconnected/);
  });

  await page.evaluate(()=>{const gl=document.querySelector('#road').getContext('webgl2');window.__lose=gl.getExtension('WEBGL_lose_context');window.__lose.loseContext();});
  await until(page,()=>window.__racer.debug().phase==='pause','pause on context loss',5000);
  const lostToast=await page.locator('[data-ui="toast"]').textContent();
  const lostTicks=(await debug(page)).ticks;
  await page.waitForTimeout(400);
  await test('lost WebGL context pauses the game and explains itself',async()=>{
    assert.match(lostToast,/context lost/i);
    assert.equal((await debug(page)).ticks,lostTicks);
  });

  await page.evaluate(()=>window.__lose.restoreContext());
  await until(page,()=>!/context lost/i.test(document.querySelector('[data-ui="toast"]').textContent),'restored notice',8000);
  const restoredToast=await page.locator('[data-ui="toast"]').textContent();
  await page.locator('[data-ui="resume"]').click();
  await until(page,()=>window.__racer.debug().phase==='driving','resume after restore',5000);
  const ticksAfterRestore=(await debug(page)).ticks;
  await until(page,start=>window.__racer.debug().ticks>start+2,'ticks after restore',5000,ticksAfterRestore);
  await test('restored context resumes rendering and simulation',async()=>{
    assert.match(restoredToast,/restored/i);
  });

  const registration=await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready;
    for(let attempt=0;attempt<60&&!navigator.serviceWorker.controller;attempt++)await new Promise(resolve=>setTimeout(resolve,100));
    await new Promise(resolve=>setTimeout(resolve,600));
    const keys=await caches.keys();
    const cache=await caches.open(keys.find(key=>key.startsWith('square-racer-'))??keys[0]);
    return {scope:reg.scope,state:reg.active?.state,controlled:!!navigator.serviceWorker.controller,keys,entries:(await cache.keys()).map(request=>new URL(request.url).pathname)};
  });
  await test('service worker activates and precaches the release',async()=>{
    assert.equal(registration.state,'activated');
    assert.equal(registration.controlled,true);
    assert.ok(registration.keys.some(key=>/^square-racer-[a-f0-9]{15}$/.test(key)));
    assert.ok(registration.entries.includes('/'));
    assert.ok(registration.entries.some(path=>path.startsWith('/assets/three-')));
    assert.ok(registration.entries.length>=8,`only ${registration.entries.length} cached entries`);
  });

  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  const offlineTitle=await page.title();
  await page.getByRole('button',{name:'Start driving'}).click();
  await until(page,()=>window.__racer?.debug().ticks>25,'offline boot',60000);
  const offlineState=await debug(page);
  await test('production build boots offline from the activated service worker',async()=>{
    assert.equal(offlineTitle,'Bentonville Square Racer');
    assert.equal(typeof offlineState.quality,'string');
    assert.ok(offlineState.ticks>25);
  });
  await context.setOffline(false);

  const mobile=await browser.newContext({viewport:{width:880,height:410},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const thumb=await mobile.newPage();
  const mobileNet=observe(thumb);
  await thumb.goto(url+'/',{waitUntil:'domcontentloaded'});
  const mobileBoot=await thumb.evaluate(()=>({touchPoints:navigator.maxTouchPoints,scheme:matchMedia('(any-pointer: coarse)').matches}));
  await thumb.getByRole('button',{name:'Start driving'}).click();
  await until(thumb,()=>window.__racer?.debug().ticks>25,'mobile boot',60000);
  const touchLayer=await thumb.locator('.racer-touch').isVisible();
  await test('touch device boots into touch controls',async()=>{
    assert.ok(mobileBoot.touchPoints>0);
    assert.equal(touchLayer,true);
    assert.equal((await thumb.evaluate(()=>window.__racer.debug().input.scheme)),'touch');
  });

  const boxes={};
  for(const control of ['steer','pedals','handbrake','nitro']){
    boxes[control]=await thumb.locator(`[data-drive="${control}"]`).boundingBox();
    assert.ok(boxes[control],`${control} zone missing`);
  }
  const point=(box,fx,fy,id)=>({x:Math.round(box.x+box.width*fx),y:Math.round(box.y+box.height*fy),id});
  const cdps=await mobile.newCDPSession(thumb);
  const send=(type,touchPoints)=>cdps.send('Input.dispatchTouchEvent',{type,touchPoints});
  const steerPoint=point(boxes.steer,.85,.5,1), pedalPoint=point(boxes.pedals,.5,.04,2);
  const driftPoint=point(boxes.handbrake,.5,.5,3), nitroPoint=point(boxes.nitro,.5,.5,4);
  await send('touchStart',[steerPoint,pedalPoint]);
  await send('touchStart',[steerPoint,pedalPoint,driftPoint]);
  await send('touchStart',[steerPoint,pedalPoint,driftPoint,nitroPoint]);
  await until(thumb,()=>{const input=window.__racer.debug().input;return input.steer>.6&&input.throttle>.9&&input.handbrake&&input.nitro;},'four-touch chord');
  const chord=await thumb.evaluate(()=>window.__racer.debug());
  await test('four simultaneous touches steer, throttle, drift and nitro',async()=>{
    assert.equal(chord.input.scheme,'touch');
    assert.ok(chord.input.throttle>0.9);
    assert.ok(chord.input.handbrake&&chord.input.nitro);
  });

  await send('touchMove',[{...steerPoint,x:Math.round(boxes.steer.x+boxes.steer.width*.15)},pedalPoint,driftPoint,nitroPoint]);
  await until(thumb,()=>window.__racer.debug().input.steer<-.5,'touch steer left');
  await send('touchEnd',[]);
  await until(thumb,()=>{const input=window.__racer.debug().input;return input.steer===0&&input.throttle===0&&!input.handbrake&&!input.nitro;},'touch release');
  await test('dragging the steer zone flips direction and release clears every input',()=>{});

  const brakePoint=point(boxes.pedals,.5,.96,5);
  await send('touchStart',[brakePoint]);
  await until(thumb,()=>window.__racer.debug().input.brake>.9,'touch brake');
  const braked=await thumb.evaluate(()=>window.__racer.debug().input);
  await send('touchEnd',[]);
  await until(thumb,()=>window.__racer.debug().input.brake===0,'touch brake release');
  await test('lowering the pedal touch brakes',()=>{
    assert.equal(braked.throttle,0);
  });

  await test('desktop and mobile sessions had no console errors or external requests',()=>{
    net.clean();
    mobileNet.clean();
    assert.deepEqual(pageErrors,[]);
    assert.equal(net.httpErrors.length,0);
  });

  const evidence={
    adapter:start.adapter,quality:start.quality,swCache:registration.keys,precache:registration.entries.length,
    offlineTicks:offlineState.ticks,touchChord:{...chord.input},car:offlineState.car,
  };
  await browser.close();
  resolve({results,evidence});
});

const failed=results.filter(result=>!result.ok);
console.log(`\nrelease smoke: ${results.length-failed.length}/${results.length} checks passed`);
if(evidence)console.log(JSON.stringify(evidence,null,1));
if(failed.length){for(const {name,error} of failed)console.log(`\n${name}\n${error?.stack??error}`);process.exitCode=1;}
