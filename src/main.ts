import './style.css';
const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`<section class="cover"><div class="strap">NORTHWEST ARKANSAS • 36.37° N</div><div class="splash"><p class="eyebrow">Downtown circuit / 01</p><h1>SQUARE <em>RACER</em></h1><p>Bentonville, Arkansas. A street circuit built from the real Square.</p><div class="launch"><button type="button" class="primary" id="launch">Start driving</button></div><p id="load" role="status"></p></div></section><section id="game" hidden></section>`;
const launch=document.querySelector<HTMLButtonElement>('#launch')!,load=document.querySelector<HTMLElement>('#load')!;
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
