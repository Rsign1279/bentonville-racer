import { chromium } from 'playwright';
import assert from 'node:assert/strict';
export const url=process.env.VERIFY_URL||'http://127.0.0.1:4173';
const cookieValue=process.env.VERCEL_PREVIEW_SESSION;
const previewOrigin=new URL(url).origin;
if(cookieValue&&!/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(previewOrigin))throw Error('Preview session requires a Vercel deployment URL');
export const previewHeaders=cookieValue?{Cookie:`_vercel_jwt=${cookieValue}`}:{};
export async function launch(mode='hardware'){
  const hardware=mode!=='swiftshader',headed=mode==='headed';
  const browser=await chromium.launch({
    channel:hardware?'chromium':undefined,headless:!headed,
    args:[...(hardware?['--use-angle=d3d11','--enable-gpu','--disable-software-rasterizer',...(!headed?['--headless=new']:[])]:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']),
      '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']
  });
  if(cookieValue){
    const grant=context=>context.addCookies([{name:'_vercel_jwt',value:cookieValue,url:previewOrigin,secure:true,httpOnly:true,sameSite:'Lax'}]);
    const newContext=browser.newContext.bind(browser),newPage=browser.newPage.bind(browser);
    browser.newContext=async options=>{const context=await newContext(options);await grant(context);return context};
    browser.newPage=async options=>{const page=await newPage(options);await grant(page.context());return page};
  }
  return browser;
}
export function observe(page){
  const errors=[],externalRequests=[];
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error('BROWSER',m.text())}});
  page.on('pageerror',e=>{errors.push(String(e));console.error('UNCAUGHT',String(e))});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(url).origin)externalRequests.push(r.url())});
  return {errors,externalRequests,assertClean:()=>{assert.deepEqual(errors,[],'browser errors');assert.deepEqual(externalRequests,[],'external requests')}};
}
export const adapter=page=>page.evaluate(()=>{
  const gl=document.getElementById('world').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
});
export const state=page=>page.evaluate(()=>window.__game.debug());
export async function frames(page,n){
  const a=(await state(page)).frames;await page.waitForFunction(f=>window.__game.debug().frames>=f,a+n);
}
export async function start(page,query=''){
  await page.goto(url+'/'+query,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Start new game'}).click();
}
export async function settings(page,{resolution,shadows,distance}){
  await page.keyboard.press('p');
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  for(const [k,v] of Object.entries({resolution,shadows,distance}))if(v!==undefined)await page.locator(`[data-setting="${k}"]`).selectOption(String(v));
  await page.getByRole('button',{name:/back/i}).click();
  await page.getByRole('button',{name:'Resume game'}).click();
}
export const sample=(page,n)=>page.evaluate(n=>new Promise(done=>{
  const samples=[];let last=0;
  function next(t){
    if(last)samples.push(t-last);last=t;
    if(samples.length<n)requestAnimationFrame(next);
    else {const sorted=[...samples].sort((a,b)=>a-b);done({frames:n,averageMs:samples.reduce((a,b)=>a+b,0)/n,p95Ms:sorted[Math.ceil(n*.95)-1],maxMs:sorted[n-1]})}
  }
  requestAnimationFrame(next);
}),n);
