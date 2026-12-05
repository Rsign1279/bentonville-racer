import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {adapter,frames,launch,observe,sample,start,state,url} from './browser.mjs';

const dir=resolve(process.env.OUTPUT_DIR||'artifacts');
await mkdir(dir,{recursive:true});
const mode=process.env.VERIFY_RENDERER||'hardware', report={target:url,mode,viewport:[1920,1080],presets:{}};
const presets={
  performance:{width:1344,height:756,resolution:.7,shadows:false,distance:180,minimumFps:60},
  balanced:{width:1920,height:1080,resolution:1,shadows:true,distance:265,minimumFps:60},
  cinematic:{width:1920,height:1080,resolution:1,shadows:true,distance:385,minimumFps:45},
};
const selected=(process.env.PERF_PRESETS|| (mode==='swiftshader'?'performance':'performance,balanced,cinematic')).split(',');
let browser;
try {
  browser=await launch(mode);
  for(const quality of selected){
    const preset=presets[quality];
    assert.ok(preset,`Unknown preset ${quality}`);
    const expected=mode==='swiftshader'?{width:768,height:432,resolution:.4,shadows:false,distance:180}:preset;
    const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
    const observer=observe(page),entry=report.presets[quality]={scenes:{}};
    try{
      await start(page,`?verify&quality=${quality}`);
      report.adapter=await adapter(page);
      if(mode!=='swiftshader')assert.match(report.adapter,/Direct3D11/i,'The hardware probe requires a D3D11 adapter');
      if(mode!=='swiftshader')assert.doesNotMatch(report.adapter,/SwiftShader|Microsoft Basic|WARP/i);
      const pin=s=>{
        assert.equal(s.quality,quality);assert.equal(s.width,expected.width);assert.equal(s.height,expected.height);
        assert.equal(s.resolution,expected.resolution);assert.equal(s.shadows,expected.shadows);
        assert.equal(s.drawDistance,expected.distance);assert.equal(s.autoResolution,false);
      };
      const record=async name=>{
        const before=await state(page);pin(before);
        if(name==='heavy')assert.ok(before.wet>.95&&before.night>.95&&before.stars===2&&before.police>=2&&before.nearbyTraffic>=9,JSON.stringify(before));
        const timing=await sample(page,480),after=await state(page);pin(after);
        if(name==='heavy')assert.ok(after.wet>.95&&after.night>.95&&after.stars>=2&&after.nearbyTraffic>=8,JSON.stringify(after));
        const fps=1000/timing.averageMs;
        entry.scenes[name]={...timing,fps,before,after};
        console.log(quality,name,JSON.stringify(timing),`${fps.toFixed(1)} fps, ${before.draws} calls`);
        if(mode!=='swiftshader')assert.ok(fps>=preset.minimumFps,`${quality} ${name}: ${fps.toFixed(1)} FPS below ${preset.minimumFps}`);
      };
      await frames(page,80);await record('quiet');
      await page.keyboard.down('w');await page.evaluate(()=>window.__game.stress());
      await frames(page,12);await record('heavy');
      await page.keyboard.up('w');await page.screenshot({path:resolve(dir,`stress-${quality}.png`)});
      observer.assertClean();
    }finally{
      entry.errors=observer.errors;entry.externalRequests=observer.externalRequests;await page.close();
    }
  }
  console.log('Adapter:',report.adapter);
} catch(e) {
  process.exitCode=1;report.failure=String(e);console.error(e);
} finally {
  await writeFile(resolve(dir,'hardware-performance.json'),JSON.stringify(report,null,2));
  await browser?.close();
}
