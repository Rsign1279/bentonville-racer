/// <reference types="vite/client" />
import './style.css';
import {attachPadMenus} from './pad-ui';
const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`<section class="cover"><div class="strap">NORTHWEST ARKANSAS • 36.37° N</div><div class="splash"><p class="eyebrow">Bentonville, Arkansas / Downtown circuit 01</p><h1>SQUARE <em>RACER</em></h1><p>Drive the real streets around Bentonville Square. Run a timed sprint, chase your best lap, or learn the corners at your own pace.</p><div class="launch"><button type="button" class="primary" id="launch">Start driving</button></div><p id="load" role="status"></p></div><footer><a href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">© OpenStreetMap contributors</a><span> · Fictional, closed-course arcade driving</span></footer></section><section id="game" hidden></section>`;
const launch=document.querySelector<HTMLButtonElement>('#launch')!,load=document.querySelector<HTMLElement>('#load')!;
const poll=attachPadMenus(app);
let padFrame=0;const menuFrame=()=>{poll();padFrame=requestAnimationFrame(menuFrame)};menuFrame();
window.addEventListener('pagehide',()=>{cancelAnimationFrame(padFrame);poll.detach()},{once:true});
if(import.meta.env.PROD&&'serviceWorker' in navigator)window.addEventListener('load',()=>{void navigator.serviceWorker.register('/sw.js').catch(()=>{})},{once:true});
launch.addEventListener('click',async()=>{
  launch.disabled=true;load.textContent='Loading renderer and physics…';
  try{
    const {game}=await import('./game');
    await game(document.querySelector<HTMLElement>('#game')!,s=>load.textContent=s);
    (app.querySelector('.cover') as HTMLElement).hidden=true;
  }catch(e){
    load.textContent=e instanceof Error?e.message:'The driving scene could not be started.';launch.disabled=false;
  }
});
