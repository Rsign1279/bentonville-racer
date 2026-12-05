import * as T from 'three';
import {Input} from './core/input';
import {Loop} from './core/loop';
import {graphicsDefaults,presets,type Quality} from './core/graphics';
import {applyExposure,WetPuddles} from './core/remasterRendering';
import {angleDelta,clamp} from './core/time';
import {SpatialHash} from './core/spatial';
import type {ScreenMode} from './core/events';
import {Player} from './entities/player';
import {Models} from './entities/models';
import {Vehicle} from './entities/vehicle';
import {RemasterVehiclePhysics} from './entities/remasterVehiclePhysics';
import {RoadGraph} from './world/roadGraph';
import {districtAt,views,doors} from './world/mapData';
import {verifyGraft} from './world/osmGraft';
import {City} from './world/city';
import {addStorefronts} from './world/remasterStorefronts';
import {installOzarkFoliage} from './world/remasterFoliage';
import {Weather} from './systems/weather';
import {AudioSystem} from './systems/audio';
import {Traffic} from './systems/traffic';
import {auditTraffic} from './systems/trafficAudit';
import {Peds} from './systems/peds';
import {Wanted} from './systems/wanted';
import {Activities,type ActivityAPI} from './systems/missions';
import {Races,raceModes,type RaceMode} from './systems/remasterRaces';
import {readSave,saveGame} from './systems/save';
import {UI,type HudState} from './ui';

const canvas=document.querySelector<HTMLCanvasElement>('#world')!;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(59,1,.07,2400);
const renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance'});
const graphics=graphicsDefaults(renderer.getContext());
renderer.shadowMap.type=T.PCFShadowMap;
renderer.shadowMap.enabled=!!graphics.shadows;
const weather=new Weather(scene);
const city=new City(scene),grid=new SpatialHash(city.obstacles),graph=new RoadGraph(),traffic=new Traffic(graph),peds=new Peds(graph),wanted=new Wanted(traffic.cars,grid);
const physicsReady=RemasterVehiclePhysics.boot({obstacles:city.obstacles,traffic:traffic.cars});
let physics:RemasterVehiclePhysics;
const storefronts=addStorefronts(scene,{include:b=>Math.abs(b.x)<170&&Math.abs(b.z)<175});
const foliage=installOzarkFoliage(scene);
const puddles=new WetPuddles(scene,[{x:-19,z:34.9,w:2.3,d:13.4,yaw:Math.PI/2},{x:14,z:37.9,w:2.2,d:11.1,yaw:Math.PI/2},{x:-37,z:-12,w:1.8,d:9.3}]);
weather.shadows(!!graphics.shadows);city.shadows(!!graphics.shadows);
const models=new Models(scene),player=new Player(),audio=new AudioSystem();
let screen:ScreenMode='main',car:Vehicle|null=null,cash=225,t=0,uiTimer=0,saveTimer=0,viewYaw=-Math.PI/2,pitch=.19,cockpit=false;
let distance=graphics.distance,resolution=graphics.resolution||1,modal='',hasSession=false,snap=true,manual=0,fixedView:''|'square'|'museum'|'chase'='',savedInterior='';
let quality:Quality=graphics.quality;
let autoResolution=graphics.resolution===0,qualityFrames=0,qualityTime=0,fastWindows=0;
let padImpact:{reason:'wall'|'traffic';strength:number;at:number}|null=null,padImpactCount=0;
let needsDraw=true;
const desired=new T.Vector3(),aim=new T.Vector3(),look=new T.Vector3(),temp=new T.Vector3();
const frustum=new T.Frustum(), viewProjection=new T.Matrix4(), sphere=new T.Sphere(new T.Vector3(),3);
function visible(x:number,z:number){sphere.center.set(x,1,z);return frustum.intersectsSphere(sphere)}
const foot=(x:number,z:number,yaw?:number)=>{physics.detach();if(car){car.occupied=false;car.speed=car.vx=car.vz=0;car=null}player.x=x;player.z=z;player.y=player.vy=0;player.yaw=yaw??player.yaw;viewYaw=player.yaw;cockpit=false;player.rider=false;snap=true;};
const ride=(v:Vehicle)=>{physics.detach();if(car)car.occupied=false;car=v;v.occupied=true;v.traffic=false;physics.mount(v);viewYaw=v.yaw;player.x=v.x;player.z=v.z;player.yaw=v.yaw;player.y=0;player.rider=v.kind==='Bike';snap=true};
function unlock(){if(document.pointerLockElement)document.exitPointerLock();input.clear()}
function playing(lock=true){screen='playing';modal='';ui.map(false);ui.menu('playing',hasSession);audio.pause(false);if(lock)input.lock(canvas);uiTimer=1}
function modalOpen(name:string){screen='modal';modal=name;unlock();audio.pause(true)}
const api:ActivityAPI={
  get x(){return player.x},get z(){return player.z},get yaw(){return player.yaw},get vehicle(){return car?.kind??''},get speed(){return Math.abs(car?.speed??player.speed)},
  get stars(){return wanted.stars},get cash(){return cash},get sneaking(){return player.crouch},
  teleport:foot,offerVehicle:(k,x,z,yaw)=>{traffic.offer(k,x,z,yaw)},changeCash:n=>{cash=Math.max(0,cash+n)},wanted:n=>wanted.set(n),
  toast:s=>ui.toast(s),result:(a,b,c)=>{modalOpen('result');ui.result(a,b,c)},garage:()=>{modalOpen('garage');ui.garage(cash)},autosave:()=>store()
};
const ui=new UI(action,graphics),activities=new Activities(scene,api);
const input=new Input(canvas,key,()=>screen==='playing');
const raceCar=new Vehicle(traffic.cars.length);
traffic.cars.push(raceCar);
let raceReturn:{fromTown:boolean;x:number;y:number;z:number;yaw:number;viewYaw:number;pitch:number;cockpit:boolean;health:number;hour:number;car:Vehicle|null;vx:number;vz:number;speed:number;active:Vehicle[]}|null=null;
const races=new Races(scene,{
  teleport:foot,
  offerVehicle:(kind,x,z,yaw)=>{const v=raceCar.place(kind,x,z,yaw);ride(v);return v},
  releaseVehicle:()=>{if(car===raceCar)foot(player.x,player.z,player.yaw);raceCar.active=false},
  toast:s=>ui.toast(s),
  result:(title,body,success)=>{modalOpen('raceResult');ui.raceResult(title,body,success)},
});
function startRace(mode:RaceMode){
  if(raceReturn||activities.interior){ui.toast('Return outside to enter an exhibition race');return}
  raceReturn={fromTown:screen!=='main',x:player.x,y:player.y,z:player.z,yaw:player.yaw,viewYaw,pitch,cockpit,health:player.health,hour:weather.hour,
    car,vx:car?.vx??0,vz:car?.vz??0,speed:car?.speed??0,active:traffic.cars.filter(v=>v.active)};
  for(const v of raceReturn.active)v.active=false;
  player.health=100;fixedView='';manual=0;pitch=.19;audio.unlock();
  races.start(mode,undefined,{teleport:true,vehicles:true});playing();
}
function endRace(){
  const prior=raceReturn;if(!prior)return;
  races.abort(true);raceReturn=null;
  for(const v of prior.active)v.active=true;
  foot(prior.x,prior.z,prior.yaw);
  if(prior.car){Object.assign(prior.car,{vx:prior.vx,vz:prior.vz,speed:prior.speed});ride(prior.car)}
  player.y=prior.y;player.health=prior.health;viewYaw=prior.viewYaw;pitch=prior.pitch;cockpit=prior.cockpit;weather.hour=prior.hour;
  if(prior.fromTown)playing();
  else{screen='main';modal='';unlock();ui.menu('main',!!readSave());needsDraw=true}
}
const hud:HudState={x:0,z:0,yaw:0,district:'Downtown Square',cash:225,health:100,stars:0,speed:0,vehicle:'',hour:16.15,objective:'',prompt:'',station:'',target:null};
function resize(){renderer.setPixelRatio(Math.min(1.5,devicePixelRatio)*resolution);renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/Math.max(1,innerHeight);camera.updateProjectionMatrix();needsDraw=true}
window.addEventListener('resize',resize);resize();
function store(){if(!hasSession||raceReturn)return;
  saveGame({version:1,x:player.x,z:player.z,yaw:player.yaw,cash,health:player.health,hour:weather.hour,stars:wanted.stars,activities:activities.save(),vehicle:car?{kind:car.kind,color:car.color,damage:car.damage,odometer:car.odometer}:null});
}
function clearResumePose(x:number,z:number,yaw:number,kind?:string){
  const radius=kind==='Bike'?.49:kind?1.06:.31,ends=kind==='Bike'?.65:kind?1.16:0;
  const dx=Math.sin(yaw)*ends,dz=Math.cos(yaw)*ends;
  for(let pass=0;pass<4;pass++){
    if(!grid.resolve(x,z,radius).hit&&!grid.resolve(x-dx,z-dz,radius).hit&&!grid.resolve(x+dx,z+dz,radius).hit)break;
    const q=grid.resolve(x,z,radius+ends+.06);
    x=q.x;z=q.z;
  }
  return {x,z};
}
function start(load:boolean,lock=true){const data=load?readSave():null;wanted.set(0);activities.reset();foot(7,33,-Math.PI/2);player.reset();traffic.reset(data?.x??7,data?.z??33);peds.reset(data?.x??7,data?.z??33);cash=225;saveTimer=0;t=0;weather.hour=16.15;fixedView='';pitch=.19;viewYaw=player.yaw;manual=0;
  padImpact=null;padImpactCount=0;
  if(data){cash=data.cash;weather.hour=data.hour;player.health=data.health;foot(data.x,data.z,data.yaw);wanted.set(data.stars);activities.load(data.activities);
    if(!activities.interior){
      const {x,z}=clearResumePose(data.x,data.z,data.yaw,data.vehicle?.kind);
      if(x!==data.x||z!==data.z)foot(x,z,data.yaw);
      if(data.vehicle){const v=traffic.offer(data.vehicle.kind,x,z,data.yaw);Object.assign(v,data.vehicle);ride(v)}
    }
  }
  hasSession=true;if(lock)audio.unlock();playing(lock);ui.toast(data?'Field notes restored':'Central Avenue · E to take the teal Courier');store();
}
function pause(){if(!hasSession&&!raceReturn)return;store();screen='pause';unlock();audio.pause(true);ui.menu('pause',hasSession,!!raceReturn)}
function action(a:string,v?:number|string){
  if(!physics)return;
  if(a==='endRace'){endRace();return}
  const mode=raceModes.find(r=>a===`race-${r.id}`);
  if(mode){startRace(mode.id);return}
  if(a==='new'||a==='continue'){start(a==='continue');return}
  if(a==='resume'||a==='mapClose'){playing();return}
  if(a==='quality'&&typeof v==='string'&&Object.hasOwn(presets,v)){
    quality=v as Quality;const p=presets[quality],enabled=!!p.shadows&&!graphics.software;
    autoResolution=false;resolution=graphics.software?.4:p.resolution;distance=p.distance;
    renderer.shadowMap.enabled=enabled;weather.shadows(enabled);city.shadows(enabled);resize();return
  }
  if(a==='shadows'){const on=Boolean(Number(v));renderer.shadowMap.enabled=on;weather.shadows(on);city.shadows(on);needsDraw=true;return}
  if(a==='resolution'){const scale=Number(v);autoResolution=scale===0;qualityFrames=qualityTime=fastWindows=0;resolution=autoResolution ? 1 : scale===.4 ? .4 : clamp(scale,.70,1.25);resize();return}
  if(a==='distance'){distance=clamp(Number(v),140,800);needsDraw=true;return}
  if(a==='quit'){store();screen='main';unlock();audio.pause(true);ui.menu('main',!!readSave());snap=needsDraw=true;return}
  if(a==='buy'){playing();activities.buy(Number(v));return}
  if(a==='retry'){playing();activities.retry();return}
  if(a==='dismiss'){playing();activities.dismiss();return}
}
function key(code:string){
  if(code==='Escape'||code==='KeyP'){if(screen==='playing')pause();else if(screen==='map'||screen==='pause')playing();else if(screen==='modal'){if(modal==='raceResult')endRace();else{playing();activities.dismiss()}}return}
  if(code==='KeyM'&&hasSession&&(screen==='map'||screen==='playing')){if(screen==='map'){playing();return}screen='map';unlock();ui.map(true);audio.pause(true);return}
  if(screen!=='playing')return;
  fixedView='';
  if(raceReturn&&(code==='KeyE'||code==='KeyF'))return;
  if(code==='KeyE'){
    if(car){if(Math.abs(car.speed)>8){ui.toast('Slow down to step out');return}const v=car,px=v.x+Math.cos(v.yaw)*2.1,pz=v.z-Math.sin(v.yaw)*2.1;const q=grid.resolve(px,pz,.34);foot(q.x,q.z,v.yaw);return}
    const v=!activities.interior&&traffic.closest(player.x,player.z);if(v){ride(v);audio.unlock();ui.toast(v.kind==='Bike'?'Trail bike · W to pedal':`${v.kind} · C for driver view`)}
  }else if(code==='KeyF'){activities.interact();uiTimer=1}
  else if(code==='Space'&&!car)player.jump();
  else if(code==='KeyR'){audio.unlock();audio.cycle();ui.toast(audio.station)}
  else if(code==='KeyC'&&car&&car.kind!=='Bike'){cockpit=!cockpit;viewYaw=car.yaw;snap=true}
}
function respawn(reason:string){
  const busted=reason==='Busted';const fee=busted?100:65;activities.fail(reason);const keep=activities.save();
  if(activities.interior){activities.reset();activities.load(keep)}
  wanted.set(0);foot(busted?7:-103,busted?33:103,-Math.PI/2);cash=Math.max(0,cash-fee);player.health=100;
  ui.toast(`${reason} · ${busted?'Released at the square':'Discharged from the clinic'} · −$${fee}`);store();
}
function contact(v:Vehicle){
  for(let i=0;i<traffic.cars.length;i++){const o=traffic.cars[i];if(!o.active||o===v)continue;
    const dx=v.x-o.x,dz=v.z-o.z;if(Math.abs(dx)>4.7||Math.abs(dz)>4.7)continue;
    const sn=Math.sin(o.yaw),cs=Math.cos(o.yaw),lon=clamp(dx*sn+dz*cs,-1.19,1.19),ex=dx-sn*lon,ez=dz-cs*lon,len=Math.hypot(ex,ez),min=v.radius+o.radius;
    if(len>=min)continue;const nx=len>.01?ex/len:cs,nz=len>.01?ez/len:-sn;v.x+=nx*(min-len);v.z+=nz*(min-len);const imp=(o.vx-v.vx)*nx+(o.vz-v.vz)*nz;
    if(imp>0){v.crash(imp);v.vx+=nx*imp*.73;v.vz+=nz*imp*.73;o.speed*=.62;if(imp>4&&!o.police)wanted.crime();if(o.police)player.health-=Math.min(.7,imp*.035)}
  }
}
function pedestrianContact(v:Vehicle){
  for(const p of peds.list){if(p.stun<=0&&Math.abs(v.speed)>3.5&&Math.hypot(p.x-v.x,p.z-v.z)<1.7){
    p.stun=3;wanted.crime();
    if(physics.attached===v)physics.slow(.85);else{v.vx*=.85;v.vz*=.85}
  }}
}
function tick(dt:number){
  if(screen!=='playing')return;
  t+=dt;manual=Math.max(0,manual-dt);
  if(input.dx||input.dy){viewYaw-=input.dx*.0026;pitch=clamp(pitch+input.dy*.00165,-.16,.77);input.dx=input.dy=0;manual=1.45}
  if(input.pad.lookX||input.pad.lookY){viewYaw-=input.pad.lookX*dt*1.9;pitch=clamp(pitch+input.pad.lookY*dt*.95,-.16,.77);manual=1.0}
  const interior=!!activities.interior;
  if(!interior&&!raceReturn){traffic.update(dt,player.x,player.z,t);peds.update(dt,player.x,player.z,t)}
  if(car){
    let wall=0;
    if(physics.attached===car){
      const hit=physics.step(dt,input.driving,weather.wet);wall=hit.wall;
      if(hit.impact?.other&&!raceReturn){
        const {other,velocityChange}=hit.impact;
        if(other.police)player.health-=Math.min(.7,velocityChange*.035);
        else if(velocityChange>4)wanted.crime();
      }
    }else{car.drive(dt,input,weather.wet);wall=car.collide(grid);contact(car)}
    if(!raceReturn)pedestrianContact(car);
    const strength=Math.max(wall,car.impact);
    if(strength>3){
      const reason=wall>=strength?'wall':'traffic';
      padImpact={reason,strength,at:performance.now()};padImpactCount++;input.pad.impact(strength,reason);
    }
    car.x=clamp(car.x,-1980,1980);car.z=clamp(car.z,-1980,1980);if(car.impact>6){player.health=Math.max(0,player.health-(car.impact-5)*.55);car.impact=0}
    player.x=car.x;player.z=car.z;player.yaw=car.yaw;player.y=car.kind==='Bike'?.24:0;player.animate(dt,Math.min(3.5,Math.abs(car.speed)*.5));player.crouch=false;
    if(!manual)viewYaw+=angleDelta(viewYaw,car.yaw)*Math.min(1,dt*(cockpit?16:3.8));
    if(!raceReturn&&Math.abs(car.speed)>25&&car.kind!=='Bike'&&wanted.grace<=0){wanted.crime();wanted.grace=16}
  }else{
    player.walk(dt,input,viewYaw);
    const q=interior?activities.clampInterior(player.x,player.z):grid.resolve(player.x,player.z,.31);player.x=q.x;player.z=q.z;
    if(!interior){player.x=clamp(player.x,-1980,1980);player.z=clamp(player.z,-1980,1980);
      for(const v of traffic.cars){if(!v.active)continue;const dx=player.x-v.x,dz=player.z-v.z,cs=Math.cos(v.yaw),sn=Math.sin(v.yaw),localX=dx*cs-dz*sn,localZ=dx*sn+dz*cs;
        if(Math.abs(localX)<1.29&&Math.abs(localZ)<2.37&&v.kind!=='Bike'){const n=(localX>=0?1:-1)*(1.30-Math.abs(localX));player.x+=cs*n;player.z-=sn*n;if(Math.abs(v.speed)>6){player.health=Math.max(0,player.health-Math.abs(v.speed)*.35);v.speed*=.65}}
      }
    }
  }
  if(raceReturn){
    if(player.health<=0){races.abort(true);modalOpen('raceResult');ui.raceResult('Race ended','The exhibition vehicle was wrecked. Your field journal is unchanged.',false);return}
    if(car)races.tick(dt,car.x,car.z,car.speed,car.vx*Math.cos(car.yaw)-car.vz*Math.sin(car.yaw));
    audio.update(dt,Math.abs(car?.speed??0),!!car&&car.kind!=='Bike',0);return;
  }
  if(wanted.update(dt,player.x,player.z,player.yaw,car?.speed??player.speed,!!car,interior)){respawn('Busted');return}
  if(player.health<=0){respawn('Hospital');return}
  activities.update(dt);if(savedInterior!==activities.interior){snap=true;savedInterior=activities.interior}
  weather.update(dt,player.x,player.z);audio.update(dt,Math.abs(car?.speed??0),!!car&&car.kind!=='Bike',wanted.stars);
  saveTimer+=dt;if(saveTimer>=60){store();saveTimer=0}
}
function cameraFrame(dt:number){
  if(screen==='main'||fixedView==='square'||fixedView==='museum'){
    const v=views[fixedView==='museum'?'museum':'square'];desired.fromArray(v.eye);aim.fromArray(v.look);
  }else if(fixedView==='chase'&&car){
    const cs=Math.cos(car.yaw),sn=Math.sin(car.yaw);desired.set(car.x+sn*8+cs*5,3.2,car.z+cs*8-sn*5);
    aim.set(car.x-sn*7,1.0,car.z-cs*7);
  }else{
    const sn=Math.sin(viewYaw),cs=Math.cos(viewYaw);
    if(car&&cockpit&&car.kind!=='Bike'){
      desired.set(car.x+Math.cos(car.yaw)*.46-Math.sin(car.yaw)*.31,car.kind==='GT'||car.kind==='Sprint'?1.255:1.385,car.z-Math.sin(car.yaw)*.46-Math.cos(car.yaw)*.31);
      aim.set(desired.x+sn*9,desired.y-.55,desired.z+cs*9);
    }else{
      const h=player.y+(car?1.28:player.crouch?1.08:1.49),dist=car?6.75+Math.min(5,Math.abs(car.speed)*.115):activities.interior?2.4:3.6,side=car?0:.61;
      aim.set(player.x+sn*(car?2.65:1.8)-cs*side,h+.17,player.z+cs*(car?2.65:1.8)+sn*side);
      desired.set(player.x-sn*dist-cs*side,h+.43+dist*Math.sin(pitch),player.z-cs*dist+sn*side);
      if(!activities.interior){for(let i=1;i<=8;i++){const f=i/8;temp.set(player.x+(desired.x-player.x)*f,0,player.z+(desired.z-player.z)*f);if(grid.resolve(temp.x,temp.z,.08).hit){const k=Math.max(.12,f-.14);desired.x=player.x+(desired.x-player.x)*k;desired.z=player.z+(desired.z-player.z)*k;break}}}
      else {const q=activities.clampInterior(desired.x,desired.z);desired.x=q.x;desired.z=q.z}
    }
  }
  const k=snap||cockpit?1:1-Math.exp(-dt*(car?12:17));camera.position.lerp(desired,k);look.lerp(aim,k);camera.lookAt(look);snap=false;
}
function refreshHud(){
  hud.x=player.x;hud.z=player.z;hud.yaw=viewYaw;hud.district=activities.interior||districtAt(player.x,player.z);hud.cash=cash;hud.health=Math.ceil(player.health);hud.stars=wanted.stars;hud.speed=Math.round(Math.abs(car?.speed??0)*2.23694);
  hud.vehicle=car?.kind??'';hud.hour=weather.hour;hud.target=activities.target;hud.station=audio.station;
  hud.objective=activities.objective||'Explore Bentonville';const near=!car&&!activities.interior&&traffic.closest(player.x,player.z);
  const interact=input.pad.scheme==='controller'?'B':'F',enter=input.pad.scheme==='controller'?'LB':'E';
  hud.prompt=activities.prompt?`${interact} · ${activities.prompt}`:near?`${enter} · ${near.kind==='Bike'?'Mount bike':'Enter '+near.kind}`:car?.damage===100?`Engine stalled · ${enter} to exit`:wanted.arrest>1?'Move away · arrest imminent':'';
  if(raceReturn){hud.stars=0;hud.target=races.target;hud.objective=races.objective;hud.prompt='Exhibition · pause to leave'}
  ui.update(hud);
}
function draw(dt:number){
  input.update();
  if(screen==='playing'||needsDraw){
    needsDraw=false;cameraFrame(dt);camera.updateMatrixWorld();
    const outdoor=!activities.interior||screen==='main';city.update(camera.position.x,camera.position.z,outdoor?distance:1,weather.night,weather.wet,t,camera,weather.groundLight);
    storefronts.update(weather.night,weather.wet);
    storefronts.group.visible=outdoor;
    foliage(dt,quality);
    applyExposure(renderer,weather.hour,weather.wet);
    puddles.update(weather.wet,camera.position,outdoor&&!graphics.software&&quality==='cinematic');
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    models.begin();if(outdoor){for(const v of traffic.cars){if(v.active&&(v===car||visible(v.x,v.z))&&Math.hypot(v.x-camera.position.x,v.z-camera.position.z)<150)v.draw(models,t,v===car&&cockpit)}
      if(!raceReturn){for(const p of peds.list)if(visible(p.x,p.z))p.draw(models);for(const u of wanted.units)if(visible(u.ped.x,u.ped.z))u.ped.draw(models)}}
    if(!car||car.kind==='Bike')player.draw(models);models.finish();
    renderer.render(scene,camera);
    if(autoResolution&&screen==='playing'){
      qualityTime+=dt;
      if(++qualityFrames>=45){
        const ms=qualityTime/qualityFrames*1000;qualityTime=qualityFrames=0;
        fastWindows=ms<17.75?fastWindows+1:0;
        const next=ms>20?Math.max(.70,resolution-.05):fastWindows>=3?Math.min(1,resolution+.05):resolution;
        if(next!==resolution){fastWindows=0;resolution=next;resize()}
      }
    }
  }
  uiTimer+=dt;if(uiTimer>=.10){uiTimer=0;refreshHud()}
}
const loop=new Loop(tick,draw);
function debug(){return {screen,modal,frames:loop.frames,avgFrameMs:loop.average,x:player.x,z:player.z,yaw:player.yaw,viewYaw,inVehicle:!!car,vehicle:car?.kind??'',odometer:car?.odometer??0,speed:car?.speed??0,damage:car?.damage??0,cash,health:player.health,stars:wanted.stars,clearTime:wanted.clearTime,arrest:wanted.arrest,police:wanted.units.filter(u=>u.car.police&&u.car.active).length,policeUnits:wanted.units.filter(u=>u.ped.active||u.car.police&&u.car.active).map(u=>({x:u.foot?u.ped.x:u.car.x,z:u.foot?u.ped.z:u.car.z,foot:u.foot})),traffic:traffic.cars.filter(c=>c.active&&c.traffic).length,nearbyTraffic:traffic.cars.filter(c=>c.active&&c.traffic&&Math.hypot(c.x-player.x,c.z-player.z)<130).length,peds:peds.list.length,interior:activities.interior,objective:activities.objective,prompt:activities.prompt,target:activities.target,mission:activities.save(),hour:weather.hour,night:weather.night,wet:weather.wet,cockpit,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,autoResolution,resolution,shadows:renderer.shadowMap.enabled,width:canvas.width,height:canvas.height}}
const inspect=new URLSearchParams(location.search).has('verify');
function vantage(name:'square'|'museum'|'chase'){
  if(name==='chase'){foot(14,33,-Math.PI/2);const v=traffic.offer('Courier',14,33,-Math.PI/2);v.speed=8;v.vx=-8;ride(v);weather.hour=22.1;weather.update(0,v.x,v.z);wanted.set(2);wanted.update(1/60,v.x,v.z,v.yaw,v.speed,true,false)}
  else {wanted.set(0);const v=views[name];foot(v.eye[0],v.eye[2]);weather.hour=15.2;weather.update(0,player.x,player.z)}
  fixedView=name;snap=true;uiTimer=1;
}
function stress(){
  vantage('chase');weather.captureRain(player.x,player.z);
  traffic.cars[12].active=false;
  const lane=graph.lanes.find(l=>l.from==='36:36'&&l.to==='175:36');
  if(!lane)throw new Error('Central Avenue stress-scene lane missing');
  for(let i=0;i<12;i++)traffic.stage(i,i%2?lane.reverse:lane,i%2?130-i*4:i*5+4);
}
function trafficAround(){
  const radius=30;
  return {
    vehicles:traffic.cars.filter(v=>v.active&&v!==car&&!v.police&&Math.hypot(v.x-player.x,v.z-player.z)<radius).map(v=>({x:v.x,z:v.z,vx:v.vx,vz:v.vz,yaw:v.yaw})),
    pedestrians:peds.list.filter(p=>p.stun<=0&&Math.hypot(p.x-player.x,p.z-player.z)<radius).map(p=>({x:p.x,z:p.z})),
  };
}
Object.assign(window,{__game:{debug:()=>({...debug(),quality,softwareRenderer:graphics.software,adapter:graphics.adapter,drawDistance:distance}),trafficAround,...(inspect?{vantage,stress,auditTraffic:()=>auditTraffic(graph),auditOsm:verifyGraft,travel:foot,doors,save:store,reset:()=>start(false,false),setHour:(h:number)=>{weather.hour=h},race:()=>races.hud,suspension:()=>({vehicle:physics.kind,grounded:physics.grounded})}: {})}});
if(new URLSearchParams(location.search).has('padverify'))Object.assign(window,{__padProof:()=>({
  product:'ozark-after-hours',screen,vehicle:car?.kind??'',x:player.x,z:player.z,yaw:player.yaw,speed:car?.speed??0,
  input:{...input.driving,scheme:input.pad.scheme,profile:input.pad.name,lookX:input.pad.lookX,lookY:input.pad.lookY},
  camera:{x:camera.position.x,y:camera.position.y,z:camera.position.z,yaw:viewYaw},
  impact:padImpact,impactCount:padImpactCount,rumble:input.pad.rumble,
})});
window.addEventListener('pagehide',store);
physicsReady.then(ready=>{physics=ready;ui.menu('main',!!readSave());loop.start()});
