import * as T from 'three';
import {Controls} from './input';
import {City} from './world/city';
import {groundHeight,map,spawn} from './world/layout';
import {buildCar} from './cars/model';
import {cars} from './cars/specs';
import {createPhysics,DriveCar,step} from './physics';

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
  r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.15;
  const scene=new T.Scene();scene.background=new T.Color(0xaac4c8);scene.fog=new T.FogExp2(0xbccac4,.0025);
  const camera=new T.PerspectiveCamera(61,1,.16,1800);
  const sun=new T.DirectionalLight(0xffddb2,2.3);sun.position.set(-65,88,27);
  const hemi=new T.HemisphereLight(0xc5deed,0x89865d,1.48);
  scene.add(sun,hemi);
  progress('Building the downtown blocks…');const city=new City(scene,mobile?0:1);
  progress('Starting raycast suspension…');const world=await createPhysics(city.colliders,!!map.elevation.length);
  const car=buildCar(cars[0]);scene.add(car.root);
  const vehicle=new DriveCar(world,cars[0],car.radius,spawn.x,spawn.z,spawn.yaw);
  const active={steering:true,traction:true,braking:true};
  let paused=false,view=0,last=0,acc=0,frames=0,ticks=0,sum=0,nextUI=0,staticFrame=0,toastTimer=0,closed=false,lost=false;
  const buf=new Float64Array(120),aim=new T.Vector3(),eye=new T.Vector3(),forward=new T.Vector3(),look=new T.Vector3(),worldPos=new T.Vector3(),tempQ=new T.Quaternion(),camSide=new T.Vector3();
  function toast(text:string){el('toast').textContent=text;el('toast').hidden=false;window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>el('toast').hidden=true,3000)}
  const input=new Controls(root,a=>{if(a==='pause')toggle();if(a==='camera')view=(view+1)%4;if(a==='reset')reset()},toast);
  function reset(){vehicle.reset(spawn.x,spawn.z,spawn.yaw);staticFrame=0;toast('Recovered at the Square')}
  function toggle(to=!paused){paused=to;el('pause').hidden=!paused;input.clear();if(paused)el('resume').focus();else canvas.focus()}
  const resize=()=>{const scale=software?.62:mobile?.90:1;r.setPixelRatio(Math.min(devicePixelRatio,mobile?1.2:1.25)*scale);r.setSize(root.clientWidth||innerWidth,root.clientHeight||innerHeight,false);camera.aspect=innerWidth/Math.max(1,innerHeight);camera.updateProjectionMatrix()};
  window.addEventListener('resize',resize);
  el('resume').onclick=()=>toggle(false);el('menu').onclick=()=>toggle();el('reset').onclick=()=>{reset();toggle(false)};
  el<HTMLSelectElement>('mode').onchange=async e=>{const v=(e.currentTarget as HTMLSelectElement);if(v.value==='tilt'&&!(await input.requestTilt()))v.value='touch';input.mode=v.value as typeof input.mode};
  el('tilt').onclick=async()=>toast(await input.requestTilt()?'Tilt calibrated':'Tilt unavailable; use touch controls');
  for(const k of ['steering','traction','braking'] as const)el<HTMLInputElement>(k).onchange=e=>{active[k]=(e.currentTarget as HTMLInputElement).checked};
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;toggle(true);toast('Graphics context lost. Waiting for browser recovery.')});
  canvas.addEventListener('webglcontextrestored',()=>{lost=false;resize();toast('Graphics restored · Resume to continue')});
  root.hidden=false;resize();canvas.tabIndex=0;canvas.focus();progress('Ready');
  function frame(t:number){
    if(closed)return;requestAnimationFrame(frame);const ms=last?t-last:16.67;last=t;
    if(lost)return;
    const i=frames++%120;sum+=ms-buf[i];buf[i]=ms;const dt=Math.min(ms*.001,.13);
    input.update(dt);
    if(!paused){
      acc+=dt;while(acc>=step){vehicle.update(input,active,0);world.step();acc-=step;ticks++}
      if(vehicle.contact>2.4&&vehicle.contact>vehicle.speed*.06)input.rumble(clamp(vehicle.contact*.075,0,.7));
    }
    const p=vehicle.body.translation(),q=vehicle.body.rotation();worldPos.set(p.x,p.y,p.z);tempQ.set(q.x,q.y,q.z,q.w);
    if(Math.hypot(p.x,p.z)>map.radius+100||p.y< -8){reset();return}
    car.root.position.copy(worldPos);car.root.quaternion.copy(tempQ);car.brake.emissiveIntensity=input.brake>.12||input.handbrake?2.2:.25;
    for(let j=0;j<4;j++){
      const w=car.wheels[j];w.position.y=.035-(vehicle.controller.wheelSuspensionLength(j)??.28);
      w.rotation.y=vehicle.controller.wheelSteering(j)??0;w.userData.spin.rotation.x=vehicle.controller.wheelRotation(j)??0;
    }
    car.cockpit.visible=view===2;car.cabin.visible=view!==2;car.cap.visible=view!==2;car.steering.rotation.z=vehicle.steer*1.2;
    forward.set(0,0,1).applyQuaternion(tempQ);forward.y=0;forward.normalize();camSide.set(forward.z,0,-forward.x);
    aim.copy(worldPos).addScaledVector(forward,view===2?25:3.1);
    if(view===2){eye.copy(worldPos).addScaledVector(forward,1.0).addScaledVector(camSide,-.28);eye.y+=1.02;aim.y+=.72}
    else if(view===3){const a=t*.00038;eye.copy(worldPos).add(new T.Vector3(Math.sin(a)*7.5,3.4,Math.cos(a)*7.5));aim.copy(worldPos);aim.y+=.55}
    else {const d=(view===1?4.4:6.65)+Math.min(4,vehicle.speed*.064);eye.copy(worldPos).addScaledVector(forward,-d);eye.y+=view===1?1.85:2.68;aim.y+=.65}
    const k=!staticFrame||view===2?1:1-Math.exp(-dt*10.6);camera.position.lerp(eye,k);look.lerp(aim,k);camera.lookAt(look);
    staticFrame+=dt;if(frames%18===0||staticFrame===dt)city.stream(p.x,p.z,mobile?260:390);
    const fov=(view===2?66:61)+(reduced?0:Math.min(10,vehicle.speed*.18));if(Math.abs(camera.fov-fov)>.15){camera.fov=fov;camera.updateProjectionMatrix()}
    r.render(scene,camera);
    nextUI+=dt;if(nextUI>.085){
      nextUI=0;el('speed').textContent=String(Math.round(vehicle.speed*2.23694));el('gear').textContent=vehicle.signed<-.6?'R':String(vehicle.gear);
      el('rpm').style.transform=`scaleX(${vehicle.rpm/7100})`;el('scheme').textContent=input.scheme.toUpperCase();el('detect').textContent=input.scheme;
      el('fps').textContent=`${Math.round(Math.min(frames,120)*1000/sum)} FPS`;
    }
  }
  const debug=()=>({
    frames,ticks,ms:sum/Math.min(frames,120),adapter,width:canvas.width,height:canvas.height,phase:paused?'pause':'driving',
    x:vehicle.body.translation().x,y:vehicle.body.translation().y,z:vehicle.body.translation().z,speed:vehicle.speed,signed:vehicle.signed,
    input:{steer:input.steer,throttle:input.throttle,brake:input.brake,nitro:input.nitro,handbrake:input.handbrake,scheme:input.scheme},view,
    calls:r.info.render.calls,triangles:r.info.render.triangles,geometries:r.info.memory.geometries,textures:r.info.memory.textures,
  });
  Object.assign(window,{__racer:{debug}});
  requestAnimationFrame(frame);
  window.addEventListener('pagehide',()=>{closed=true},{once:true});
}
