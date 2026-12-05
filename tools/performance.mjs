import {mkdir,writeFile} from 'node:fs/promises';

const arg=(name,fallback)=>{const hit=process.argv.find(x=>x.startsWith(`--${name}=`));return hit?hit.slice(name.length+3):fallback};
const flag=name=>process.argv.includes(`--${name}`);
if(arg('url',''))process.env.VERIFY_URL=arg('url','');
const {drive,launch,observe,sample,state,url}=await import('./browser.mjs');
const FRAMES=Number(arg('frames',flag('quick')?90:240))||240,OUT=arg('out','artifacts'),TOLERANCE=0.5;
const WEATHER=arg('weather',''),HOUR=arg('hour',''),ASSERTS=!flag('no-assert'),SHOTS=`${OUT}/performance`;
const PRESETS=['performance','balanced','cinematic'];
const PROFILES=[
  {id:'desktop-1080p',label:'Desktop 1920×1080 · hardware GPU',width:1920,height:1080,dpr:1,cpu:1,mobile:false,touch:false},
  {id:'pixel-6',label:'Pixel 6 class 915×412 · DPR 2.625 · touch · 4× CPU',width:915,height:412,dpr:2.625,cpu:4,mobile:true,touch:true},
  {id:'iphone-12',label:'iPhone 12 class 844×390 · DPR 3 · touch · 4× CPU',width:844,height:390,dpr:3,cpu:4,mobile:true,touch:true},
  {id:'chromebook',label:'Chromebook 1280×720 · 4× CPU',width:1280,height:720,dpr:1,cpu:4,mobile:false,touch:false},
];
const BUDGETS={'desktop-1080p':{performance:60,balanced:60,cinematic:45},'pixel-6':{performance:60,balanced:60,cinematic:45},'iphone-12':{performance:60,balanced:60,cinematic:45},chromebook:{}};
const qualityName=q=>typeof q==='string'?q:q?.preset??q?.name??null;

await mkdir(SHOTS,{recursive:true});
const browser=await launch();
const summary={generatedAt:new Date().toISOString(),url,browser:'Chromium (Playwright channel chromium, ANGLE D3D11)',framesPerProbe:FRAMES,fpsTolerance:TOLERANCE,weather:WEATHER||'clear',hour:HOUR||'default',profiles:[],assertions:[],status:'running'};
let page;
try{
  for(const profile of PROFILES){
    const row={id:profile.id,label:profile.label,viewport:`${profile.width}×${profile.height}`,deviceScaleFactor:profile.dpr,cpuThrottle:profile.cpu,runs:[]};
    for(const preset of PRESETS){
      if(flag('quick')&&profile.id!=='desktop-1080p'&&!(profile.id==='pixel-6'&&preset==='balanced'))continue;
      const context=await browser.newContext({viewport:{width:profile.width,height:profile.height},deviceScaleFactor:profile.dpr,isMobile:profile.mobile,hasTouch:profile.touch});
      page=await context.newPage();
      const log=observe(page),cdp=await context.newCDPSession(page),shot=`${SHOTS}/${profile.id}-${preset}.png`;
      const run={profile:profile.id,preset,budget:BUDGETS[profile.id]?.[preset]??null,screenshot:shot,expectedBuffer:`${Math.round(profile.width*profile.dpr)}×${Math.round(profile.height*profile.dpr)}`};
      if(profile.cpu>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:profile.cpu});
      try{
        await drive(page,`?quality=${preset}${WEATHER?`&weather=${WEATHER}`:''}${HOUR?`&hour=${HOUR}`:''}`);
        await page.keyboard.press('r');
        if(WEATHER==='rain'||WEATHER==='storm')await page.waitForFunction(()=>window.__racer.debug().wet>.60);
        if(Number(HOUR)>20)await page.waitForFunction(()=>window.__racer.debug().duty.night>.80);
        await page.keyboard.down('ArrowUp');
        await page.waitForTimeout(900);
        Object.assign(run,await sample(page,FRAMES));
        const scene=await state(page);
        Object.assign(run,{quality:qualityName(scene.quality??scene.tier),weather:scene.weather??null,duty:scene.duty??null,debugFps:scene.fps??null,debugMs:scene.ms??null,
          drawCalls:scene.calls??null,triangles:scene.triangles??null,geometries:scene.geometries??null,textures:scene.textures??null,
          adapter:scene.adapter,resolution:scene.width&&scene.height?`${scene.width}×${scene.height}`:null,ua:await page.evaluate(()=>navigator.userAgent)});
        await page.screenshot({path:shot});
        await page.keyboard.up('ArrowUp');
        log.clean();
      }catch(error){
        run.failure=String(error);
        await page?.screenshot({path:shot.replace(/\.png$/,'-failed.png')}).catch(()=>{});
      }finally{
        run.errors=log.errors;run.external=log.external;run.httpErrors=log.httpErrors;
        row.runs.push(run);
        await context.close().catch(()=>{});
      }
    }
    summary.profiles.push(row);
  }
  const runs=summary.profiles.flatMap(p=>p.runs),measured=runs.filter(r=>!r.failure);
  if(!measured.length){summary.status='fail';summary.reason='Every probe failed before it could be measured.';process.exitCode=1}
  else if(!measured.some(r=>r.quality!==null)){summary.status='blocked';summary.reason='Performance integration is not ready: debug().quality is absent, so ?quality= cannot be verified.';process.exitCode=3}
  else{
    const mismatch=measured.find(r=>r.quality!==r.preset);
    if(mismatch){summary.status='integration-mismatch';summary.reason=`Requested ?quality=${mismatch.preset} but debug().quality reported ${JSON.stringify(mismatch.quality)}.`;process.exitCode=2}
    else{
      for(const run of runs){
        const scope=`${run.preset} @ ${run.profile}`;
        const check=(ok,text,detail)=>summary.assertions.push({scope,check:text,ok,detail});
        if(run.failure){check(false,'probe completes',run.failure);continue}
        check(!run.errors?.length,'no console or page errors',JSON.stringify(run.errors));
        check(!run.external?.length,'no external requests',JSON.stringify(run.external));
        check(!run.httpErrors?.length,'no HTTP >=400 responses',JSON.stringify(run.httpErrors));
        check(!/swiftshader|llvmpipe|software|warp|basic render/i.test(String(run.adapter)),'hardware adapter, not software',run.adapter);
        check(/Chrom(e|ium)\//.test(run.ua)&&!/Firefox\//.test(run.ua),'Chromium engine, not Safari',run.ua);
        if(run.profile==='desktop-1080p')check(run.resolution==='1920×1080','desktop drawing buffer is 1920×1080',run.resolution);
        if(run.budget!=null)check(run.fps>=run.budget-TOLERANCE,`${run.budget} fps budget (±${TOLERANCE})`,run.fps.toFixed(2));
      }
      const balanced=runs.find(r=>r.profile==='desktop-1080p'&&r.preset==='balanced'),cinematic=runs.find(r=>r.profile==='desktop-1080p'&&r.preset==='cinematic');
      if(balanced?.triangles!=null&&cinematic?.triangles!=null&&balanced.triangles===cinematic.triangles&&Math.abs(balanced.fps-cinematic.fps)<1)summary.warning='Balanced and Cinematic render the same triangle count at the same frame rate; the quality presets may be inert.';
      summary.status=summary.assertions.every(a=>a.ok)?'pass':'fail';
      if(summary.status==='fail'&&ASSERTS)process.exitCode=1;
      for(const a of summary.assertions.filter(x=>!x.ok))console.error(`FAIL ${a.scope}: ${a.check}${a.detail?` — ${a.detail}`:''}`);
    }
  }
}finally{
  summary.noErrors=summary.profiles.every(p=>p.runs.every(r=>!r.errors?.length&&!r.external?.length&&!r.httpErrors?.length));
  await writeFile(`${OUT}/performance.json`,JSON.stringify(summary,null,2));
  await browser.close().catch(()=>{});
}
console.table(summary.profiles.flatMap(p=>p.runs.map(r=>({profile:p.id,preset:r.preset,fps:r.fps?.toFixed(1),budget:r.budget,ms:r.meanMs?.toFixed(2),p95:r.p95Ms?.toFixed(2),calls:r.drawCalls,triangles:r.triangles,geometries:r.geometries,textures:r.textures,quality:r.quality,resolution:r.resolution,pass:!r.failure&&(r.budget==null||r.fps>=r.budget)}))));
console.log(`${summary.status.toUpperCase()} ${OUT}/performance.json · ${summary.assertions.filter(a=>a.ok).length}/${summary.assertions.length} assertions`);
