import {chromium} from 'playwright';
import assert from 'node:assert/strict';
export const url=process.env.VERIFY_URL||'http://127.0.0.1:4175';
export const launch=()=>chromium.launch({channel:'chromium',headless:true,args:process.platform==='win32'?['--headless=new','--use-angle=d3d11','--enable-gpu','--disable-software-rasterizer']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
export const state=page=>page.evaluate(()=>window.__racer.debug());
export async function drive(page,suffix=''){
  await page.goto(url+'/'+suffix,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Start driving'}).click();
  await page.waitForFunction(()=>window.__racer?.debug().ticks>25);
}
export function observe(p){
  const errors=[],external=[],httpErrors=[];
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('request',q=>{if(q.url().startsWith('http')&&new URL(q.url()).origin!==new URL(url).origin)external.push(q.url())});
  p.on('response',q=>{if(q.status()>=400)httpErrors.push(`${q.status()} ${q.url()}`)});
  return {errors,external,httpErrors,clean(){assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(httpErrors,[])}};
}
export const sample=(page,count)=>page.evaluate(count=>new Promise(done=>{
  const ms=[],long=[];let prev=0;
  const observer=new PerformanceObserver(list=>long.push(...list.getEntries().map(x=>x.duration)));
  if(PerformanceObserver.supportedEntryTypes.includes('longtask'))observer.observe({type:'longtask'});
  function frame(t){if(prev)ms.push(t-prev);prev=t;
    if(ms.length<count)requestAnimationFrame(frame);
    else{
      observer.disconnect();const sorted=ms.slice().sort((a,b)=>a-b),mean=ms.reduce((s,x)=>s+x,0)/count,tail=sorted.slice(-Math.ceil(count*.01));
      done({frames:count,meanMs:mean,fps:1000/mean,p95Ms:sorted[Math.ceil(count*.95)-1],onePctLow:1000/(tail.reduce((s,x)=>s+x,0)/tail.length),longTasks:long,jsHeapBytes:performance.memory?.usedJSHeapSize??null});
    }}
  requestAnimationFrame(frame);
}),count);
