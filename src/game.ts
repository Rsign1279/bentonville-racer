import * as T from 'three';
import {Controls} from './input';
import {City} from './world/city';
import {groundHeight,map,spawn} from './world/layout';
import {buildCar} from './cars/model';
import {cars} from './cars/specs';
import {createPhysics,DriveCar,step} from './physics';
import {Atmosphere,type Tier,type Weather} from './atmosphere';
import {Race,eventNames,type EventMode} from './race';
import {Motor} from './audio';
import {glyph} from './pad-ui';
import {StreetLife} from './world/life';
import {puddle} from './world/puddle';
import {seasonalLights} from './world/seasonal';

const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
export async function game(root:HTMLElement, progress:(text:string)=>void){
  root.innerHTML=`<canvas id="road" aria-label="3D racing game"></canvas><div class="hud"><div class="hud-top"><small>BENTONVILLE, AR / 01</small><b data-ui="run">Free drive · Downtown Square</b></div><div class="fps" data-ui="fps"></div><div class="dash"><span class="speed" data-ui="speed">0</span> <b data-ui="units">MPH</b><div class="tach"><i data-ui="rpm"></i></div><small data-ui="scheme">KEYBOARD</small> · <b data-ui="gear">1</b></div></div><div class="toast" data-ui="toast" role="status" hidden></div><section class="overlay" data-ui="pause" hidden><div class="panel"><p class="eyebrow">Bentonville / Field console</p><h2>Paused</h2><p>WASD or arrows · Space handbrake · Shift nitro<br>C camera · R reset · Esc or P pause</p><div class="rows"><label>Detected controls <b data-ui="detect">Keyboard</b></label><label>Input <select data-ui="mode"><option value="auto">Auto</option><option value="keyboard">Keyboard</option><option value="touch">Touch zones</option><option value="tilt">Tilt</option><option value="controller">Xbox</option></select></label><label>Steering assist <input data-ui="steering" type="checkbox" checked></label><label>Traction assist <input data-ui="traction" type="checkbox" checked></label><label>Braking assist <input data-ui="braking" type="checkbox" checked></label></div><nav><button type="button" data-ui="resume" class="primary">Resume</button><button type="button" data-ui="reset">Reset car</button><button type="button" data-ui="tilt">Calibrate tilt</button></nav></div></section><button type="button" class="pause-button" data-ui="menu" aria-label="Pause">Ⅱ</button><div class="rotate" role="status"><h2>Rotate to landscape</h2><p>The road is ready.</p></div>`;
  const el=<E extends HTMLElement=HTMLElement>(id:string)=>root.querySelector<E>(`[data-ui="${id}"]`)!;
  const canvas=root.querySelector<HTMLCanvasElement>('#road')!,gl=canvas.getContext('webgl2',{alpha:false,powerPreference:'high-performance',antialias:false});
  if(!gl)throw Error('WebGL 2 is unavailable. Enable hardware acceleration or try a recent browser.');
  const r=new T.WebGLRenderer({canvas,context:gl,powerPreference:'high-performance',antialias:false});
  const mobile=matchMedia('(pointer:coarse)').matches,ext=gl.getExtension('WEBGL_debug_renderer_info');
  const adapter=String(gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)),software=/swiftshader|llvmpipe|software|warp|basic render/i.test(adapter);
  const params=new URLSearchParams(location.search),tiers:Tier[]=['performance','balanced','cinematic'],weathers:Weather[]=['clear','overcast','fog','rain','storm'];
  const stored=(name:string)=>{try{return localStorage.getItem(`square.${name}`)}catch{return null}};
  const save=(name:string,value:string)=>{try{localStorage.setItem(`square.${name}`,value)}catch{}};
  const pick=<K extends string>(values:K[],given:string|null,fallback:K)=>values.includes(given as K)?given as K:fallback;
  let quality=pick(tiers,params.get('quality')??stored('quality'),software?'performance':'balanced');
  r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.15;
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(61,1,.16,1800);
  const atmosphere=new Atmosphere(scene,r);
  atmosphere.hour=params.has('hour')?clamp(Number(params.get('hour'))||0,0,23.99):15.3;
  atmosphere.weather=pick(weathers,params.get('weather'),'clear');
  let cycling=false,metric=stored('units')==='kmh';
  progress('Building the downtown blocks…');const city=new City(scene,mobile?0:1);
  progress('Starting raycast suspension…');const world=await createPhysics(city.colliders,!!map.elevation.length);
  let spec=cars[0],car=buildCar(spec);scene.add(car.root);
  let vehicle=new DriveCar(world,spec,car.radius,spawn.x,spawn.z,spawn.yaw);
  const active={steering:true,traction:true,braking:true};
  let paused=false,view=0,last=0,acc=0,frames=0,ticks=0,sum=0,nextUI=0,staticFrame=0,toastTimer=0,closed=false,lost=false,photo=false;
  const motor=new Motor();
  const mini=document.createElement('canvas');mini.width=172;mini.height=102;mini.className='minimap';mini.setAttribute('aria-label','Downtown route map');root.querySelector('.hud')!.append(mini);
  const race=new Race(scene,mini,toast);
  const life=new StreetLife(scene),wetRoad=puddle(scene),festival=seasonalLights(scene);
  let seasonal=params.get('seasonal')==='1';
  const headlight=new T.SpotLight(0xffebd4,0,75,.55,.58,1.65);scene.add(headlight,headlight.target);
  const photoViews:Record<string,number[]>={square:[-42,3.2,24,9,7,-7,52],street:[-29,1.65,-12,15,2.7,1,66],museum:[-24,2,14,-43,7,-8,51],night:[-37,2.5,-31,12,6,11,59],refday:[-25,1.59,-5.6,48,1.7,-3.1,43],refnight:[15,1.67,10,-45,4.8,-14,58]};
  const inspect=params.get('view')||'';
  let fixed:number[]|undefined=photoViews[inspect];
  if(fixed)root.classList.add('photo-mode');
  const buf=new Float64Array(120),aim=new T.Vector3(),eye=new T.Vector3(),forward=new T.Vector3(),look=new T.Vector3(),worldPos=new T.Vector3(),tempQ=new T.Quaternion(),camSide=new T.Vector3();
  function toast(text:string){el('toast').textContent=text;el('toast').hidden=false;window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>el('toast').hidden=true,3000)}
  const input=new Controls(root,a=>{
    if(a==='pause'){if(photo)exitPhoto();else toggle()}
    if(a==='camera'&&!paused){view=(view+1)%4;fixed=undefined;root.classList.remove('photo-mode')}
    if(a==='reset'&&!paused)reset();
    if(a==='map'&&!paused)mini.hidden=!mini.hidden;
  },toast);
  function reset(){
    const driving=race.mode==='drive';vehicle.reset(driving?spawn.x:-47.5,driving?spawn.z:29.25,Math.PI/2);
    staticFrame=0;if(!driving)race.set(race.mode);
    toast(driving?'Recovered at the Square':'Event restarted');
  }
  function selectCar(id:string){
    const next=cars.find(c=>c.id===id);if(!next||next===spec)return;
    vehicle.destroy();scene.remove(car.root);car.paint.dispose();car.brake.dispose();car.body.geometry.dispose();car.cabin.geometry.dispose();car.steering.geometry.dispose();
    spec=next;car=buildCar(spec);scene.add(car.root);vehicle=new DriveCar(world,spec,car.radius,spawn.x,spawn.z,spawn.yaw);staticFrame=0;
    if(race.mode!=='drive')reset();toast(spec.name);
  }
  function toggle(to=!paused){paused=to;el('pause').hidden=!paused;input.clear();if(paused)el('resume').focus();else canvas.focus()}
  const resize=()=>{
    const w=root.clientWidth||innerWidth,h=root.clientHeight||innerHeight,cap=software?.63:mobile?(quality==='performance'?.91:quality==='balanced'?1.08:1.15):quality==='cinematic'?1.5:1;
    r.setPixelRatio(Math.min(devicePixelRatio,cap));r.setSize(w,h,false);camera.aspect=w/Math.max(1,h);camera.updateProjectionMatrix();
  };
  window.addEventListener('resize',resize);
  el('resume').onclick=()=>toggle(false);el('menu').onclick=()=>toggle();el('reset').onclick=()=>{reset();toggle(false)};
  el<HTMLSelectElement>('mode').onchange=async e=>{const v=(e.currentTarget as HTMLSelectElement);if(v.value==='tilt'&&!(await input.requestTilt()))v.value='touch';input.mode=v.value as typeof input.mode};
  el('tilt').onclick=async()=>toast(await input.requestTilt()?'Tilt calibrated':'Tilt unavailable; use touch controls');
  for(const k of ['steering','traction','braking'] as const)el<HTMLInputElement>(k).onchange=e=>{active[k]=(e.currentTarget as HTMLInputElement).checked};
  const carLabel=document.createElement('label'),selector=document.createElement('select');
  carLabel.append('Vehicle ',selector);
  for(const c of cars){const op=document.createElement('option');op.textContent=c.name;op.value=c.id;selector.append(op)}
  selector.onchange=()=>selectCar(selector.value);el('pause').querySelector('.rows')!.prepend(carLabel);
  const controls=el('pause').querySelector('.rows')!;
  const field=<E extends HTMLElement>(name:string,control:E)=>{const l=document.createElement('label');l.append(name,control);controls.append(l);return control};
  function options<K extends string>(name:string,values:K[],current:K,titles:(k:K)=>string,apply:(v:K)=>void){
    const s=document.createElement('select');for(const k of values)s.add(new Option(titles(k),k,k===current,k===current));
    field(name,s).onchange=()=>apply(s.value as K);return s;
  }
  const events=options('Event',Object.keys(eventNames) as EventMode[],'drive',k=>eventNames[k],v=>{race.set(v);if(v!=='drive')vehicle.reset(-47.5,29.25,Math.PI/2);staticFrame=0});
  events.dataset.ui='event';
  options('Quality',tiers,quality,k=>k[0].toUpperCase()+k.slice(1),v=>{quality=v;save('quality',v);resize()}).dataset.ui='quality';
  options('Weather',weathers,atmosphere.weather,k=>k[0].toUpperCase()+k.slice(1),v=>{atmosphere.weather=v}).dataset.ui='weather';
  options('Time', ['day','golden','night'] as const,atmosphere.hour>19?'night':'day',k=>({day:'Daylight',golden:'Golden hour',night:'Night'}[k]),v=>{atmosphere.hour={day:14.2,golden:16.75,night:22}[v]}).dataset.ui='time';
  const timeCycle=document.createElement('input');timeCycle.type='checkbox';
  field('Advance time while driving',timeCycle).onchange=()=>{cycling=timeCycle.checked};
  options('Speed units',['mph','kmh'],metric?'kmh':'mph',k=>k==='mph'?'MPH':'KM/H',v=>{metric=v==='kmh';el('units').textContent=metric?'KM/H':'MPH';save('units',v)});
  el('units').textContent=metric?'KM/H':'MPH';
  const holiday=document.createElement('input');holiday.type='checkbox';holiday.checked=seasonal;
  field('Seasonal lights at night',holiday).onchange=()=>{seasonal=holiday.checked};
  const sound=document.createElement('input');sound.type='range';sound.min='0';sound.max='1';sound.step='.05';sound.value=stored('volume')??String(motor.volume);motor.volume=Number(sound.value);
  field('Engine volume',sound).oninput=()=>{motor.start();motor.volume=Number(sound.value);save('volume',sound.value)};
  const paint=document.createElement('input');paint.type='color';paint.value='#'+car.paint.color.getHexString();
  field('Paint',paint).oninput=()=>car.paint.color.set(paint.value);selector.addEventListener('change',()=>{paint.value='#'+car.paint.color.getHexString()});
  const nav=el('pause').querySelector('nav')!;
  const attribution=document.createElement('a');attribution.href='https://www.openstreetmap.org/copyright';attribution.textContent='© OpenStreetMap contributors';attribution.target='_blank';attribution.rel='noreferrer';attribution.className='map-credit';el('pause').querySelector('.panel')!.append(attribution);
  function button(text:string,f:()=>void){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=f;nav.append(b);return b}
  button('Camera',()=>{view=(view+1)%4;staticFrame=0;toggle(false)});
  button('Photo mode',()=>{photo=true;el('pause').hidden=true;root.classList.add('photo-mode');input.clear();exit.focus()});
  button('Fullscreen',()=>{if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});else if(root.requestFullscreen)void root.requestFullscreen().catch(()=>toast('Fullscreen unavailable'));else toast('Fullscreen unavailable')});
  const exit=document.createElement('button');exit.className='photo-exit';exit.textContent='Exit photo mode';exit.onclick=exitPhoto;root.append(exit);
  function exitPhoto(){photo=false;fixed=undefined;root.classList.remove('photo-mode');toggle(true)}
  const hints=el('pause').querySelectorAll('.panel p')[1];
  const idle={steer:0,throttle:0,brake:0,handbrake:false,nitro:false};
  root.addEventListener('pointerdown',()=>motor.start(),{once:true});
  window.addEventListener('keydown',()=>motor.start(),{once:true});
  let awake:WakeLockSentinel|undefined,pendingWake=false;
  const wake=async()=>{
    if(!mobile||paused||document.hidden||awake||pendingWake||!navigator.wakeLock)return;
    pendingWake=true;
    try{const next=await navigator.wakeLock.request('screen');awake=next;next.addEventListener('release',()=>{if(awake===next)awake=undefined},{once:true})}
    catch{}finally{pendingWake=false}
  };
  root.addEventListener('pointerdown',()=>{void wake()},{once:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void wake()});
  let rumbleAt=0;
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;toggle(true);toast('Graphics context lost. Waiting for browser recovery.')});
  canvas.addEventListener('webglcontextrestored',()=>{lost=false;resize();toast('Graphics restored · Resume to continue')});
  root.hidden=false;resize();canvas.tabIndex=0;canvas.focus();progress('Ready');
  function frame(t:number){
    if(closed)return;requestAnimationFrame(frame);const ms=last?t-last:16.67;last=t;
    if(lost)return;
    const i=frames++%120;sum+=ms-buf[i];buf[i]=ms;const dt=Math.min(ms*.001,.13);
    input.update(dt);
    if(!paused){
      acc+=dt;while(acc>=step){vehicle.update(race.countdown>0?idle:input,active,atmosphere.wet);world.step();acc-=step;ticks++}
      if(vehicle.contact>2.4&&vehicle.contact>vehicle.speed*.06)input.rumble(clamp(vehicle.contact*.075,0,.7));
    }
    const p=vehicle.body.translation(),q=vehicle.body.rotation();worldPos.set(p.x,p.y,p.z);tempQ.set(q.x,q.y,q.z,q.w);
    if(Math.hypot(p.x,p.z)>map.radius+100||p.y< -8){reset();return}
    if(cycling&&!paused)atmosphere.hour=(atmosphere.hour+dt*.025)%24;
    atmosphere.update(dt,p.x,p.z,quality);city.wet(atmosphere.wet);city.night(atmosphere.darkness);
    festival(seasonal&&quality!=='performance',atmosphere.darkness,canvas.height);
    if(!paused)race.update(dt,p.x,p.z,vehicle.speed,vehicle.lateral);
    motor.update(vehicle.rpm,vehicle.speed,input.throttle,spec.id==='ds'||spec.id==='cyber',paused);
    if(!paused&&t>rumbleAt&&input.throttle>.7&&vehicle.speed>8){input.rumble(input.nitro?.19:.06);rumbleAt=t+460}
    car.root.position.copy(worldPos);car.root.quaternion.copy(tempQ);car.brake.emissiveIntensity=input.brake>.12||input.handbrake?2.2:.25;
    for(let j=0;j<4;j++){
      const w=car.wheels[j];w.position.y=.035-(vehicle.controller.wheelSuspensionLength(j)??.28);
      w.rotation.y=vehicle.controller.wheelSteering(j)??0;w.userData.spin.rotation.x=vehicle.controller.wheelRotation(j)??0;
    }
    car.cockpit.visible=view===2;car.cabin.visible=view!==2;car.cap.visible=view!==2;car.steering.rotation.z=vehicle.steer*1.2;
    forward.set(0,0,1).applyQuaternion(tempQ);forward.y=0;forward.normalize();camSide.set(forward.z,0,-forward.x);
    headlight.position.copy(worldPos).addScaledVector(forward,2.28);headlight.position.y+=.43;
    headlight.target.position.copy(worldPos).addScaledVector(forward,36);headlight.target.position.y-=1.7;headlight.intensity=atmosphere.darkness*(quality==='performance'?24:62);
    wetRoad(atmosphere.wet,mobile?'balanced':quality,p.x,p.z);
    life.update(paused?0:dt,p.x,p.z,vehicle.speed,vehicle.lateral,forward.x,forward.z,race.mode==='drive',quality,atmosphere.wet);
    aim.copy(worldPos).addScaledVector(forward,view===2?25:3.1);
    if(view===2){eye.copy(worldPos).addScaledVector(forward,1.0).addScaledVector(camSide,-.28);eye.y+=1.02;aim.y+=.72}
    else if(view===3){const a=t*.00038;eye.copy(worldPos).add(new T.Vector3(Math.sin(a)*7.5,3.4,Math.cos(a)*7.5));aim.copy(worldPos);aim.y+=.55}
    else {const d=(view===1?4.4:6.65)+Math.min(4,vehicle.speed*.064),a=input.lookX*1.45;eye.copy(worldPos).addScaledVector(forward,-d*Math.cos(a)).addScaledVector(camSide,d*Math.sin(a));eye.y+=(view===1?1.85:2.68)-input.lookY*1.55;aim.y+=.65}
    if(fixed){eye.set(fixed[0],groundHeight(fixed[0],fixed[2])+fixed[1],fixed[2]);aim.set(fixed[3],fixed[4],fixed[5])}
    const k=fixed||!staticFrame||view===2?1:1-Math.exp(-dt*10.6);camera.position.lerp(eye,k);look.lerp(aim,k);camera.lookAt(look);
    staticFrame+=dt;if(frames%18===0||staticFrame===dt)city.stream(p.x,p.z,quality==='performance'?(mobile?185:205):quality==='balanced'?(mobile?265:330):mobile?335:510);
    const fov=fixed?fixed[6]:(view===2?66:61)+(reduced?0:Math.min(10,vehicle.speed*.18));if(Math.abs(camera.fov-fov)>.15){camera.fov=fov;camera.updateProjectionMatrix()}
    r.render(scene,camera);
    nextUI+=dt;if(nextUI>.085){
      nextUI=0;el('speed').textContent=String(Math.round(vehicle.speed*(metric?3.6:2.23694)));el('gear').textContent=vehicle.signed<-.6?'R':String(vehicle.gear);
      el('rpm').style.transform=`scaleX(${vehicle.rpm/7100})`;el('scheme').textContent=input.scheme.toUpperCase();el('detect').textContent=input.scheme;
      el('fps').textContent=`${Math.round(Math.min(frames,120)*1000/sum)} FPS`;
      el('run').textContent=race.status;race.draw(p.x,p.z,Math.atan2(forward.x,forward.z));
      if(paused&&hints)hints.textContent=input.scheme==='controller'?`LS steer · RT throttle · LT brake · ${glyph('A')} handbrake · ${glyph('X')} nitro · ${glyph('Y')} camera · ${glyph('B')} reset`:'WASD or arrows · Space handbrake · Shift nitro · C camera · R reset · Esc / P pause';
    }
  }
  const debug=()=>({
    frames,ticks,ms:sum/Math.min(frames,120),adapter,width:canvas.width,height:canvas.height,phase:paused?'pause':'driving',
    x:vehicle.body.translation().x,y:vehicle.body.translation().y,z:vehicle.body.translation().z,speed:vehicle.speed,signed:vehicle.signed,car:spec.id,
    yaw:Math.atan2(forward.x,forward.z),
    input:{steer:input.steer,throttle:input.throttle,brake:input.brake,nitro:input.nitro,handbrake:input.handbrake,scheme:input.scheme},view,
    calls:r.info.render.calls,triangles:r.info.render.triangles,geometries:r.info.memory.geometries,textures:r.info.memory.textures,
    quality,weather:atmosphere.weather,hour:atmosphere.hour,wet:atmosphere.wet,duty:atmosphere.signals(),race:{mode:race.mode,index:race.index,lap:race.lap,finished:race.finished,elapsed:race.elapsed,points:race.points,countdown:race.countdown},
  });
  Object.assign(window,{__racer:{debug}});
  requestAnimationFrame(frame);
  window.addEventListener('pagehide',()=>{closed=true},{once:true});
}
