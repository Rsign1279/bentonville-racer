import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {build} from 'esbuild';

const root=path.resolve(import.meta.dirname,'..');
const bundle=await build({stdin:{contents:`export {RemasterVehiclePhysics,remasterKinds} from './src/entities/remasterVehiclePhysics'`,resolveDir:root,loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false});
const {RemasterVehiclePhysics,remasterKinds}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

class FixtureCar{
  x=0;z=0;yaw=0;vx=0;vz=0;speed=0;steer=0;roll=0;odometer=0;damage=0;impact=0;active=false;occupied=false;police=false;cooldown=0;
  kind='Courier';color=0xe8aa50;traffic=false;
  constructor(id=0){this.id=id}
  crash(intensity){if(intensity>3&&this.cooldown<=0){this.damage=Math.min(100,this.damage+(intensity-2)*1.65);this.impact=intensity;this.cooldown=.8}}
}
const idle={throttle:0,brake:0,steer:0,handbrake:false};
const run=(rig,car,frames,input,wet=0)=>{let last=null;for(let i=0;i<frames;i++)last=rig.step(1/60,{...idle,...input},wet);return last};
const lateralOf=(car)=>car.vx*Math.cos(car.yaw)-car.vz*Math.sin(car.yaw);
const rows=[];

{
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  assert.deepEqual([...remasterKinds],['Courier','Wagon','Sprint','GT','Patrol']);
  const bike=new FixtureCar();bike.kind='Bike';
  assert.equal(rig.mount(bike),false,'Bike must keep legacy physics');
  assert.equal(rig.mounted,false);
  rig.dispose();
  rows.push({gate:'kinds',result:'five remastered cars, Bike refused'});
}

{
  const saved=new FixtureCar();
  Object.assign(saved,{kind:'GT',x:31.5,z:-8.25,yaw:1.23,damage:42,odometer:1207.5,color:0x123456});
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  assert.equal(rig.mount(saved),true);
  assert.ok(Math.abs(saved.x-31.5)<1e-6&&Math.abs(saved.z+8.25)<1e-6&&Math.abs(saved.yaw-1.23)<1e-6,'mount must keep the saved pose');
  assert.deepEqual({damage:saved.damage,odometer:saved.odometer,kind:saved.kind,color:saved.color},{damage:42,odometer:1207.5,kind:'GT',color:0x123456},'mount must not reset save fields');
  run(rig,saved,120,{});
  assert.equal(saved.damage,42);assert.equal(saved.kind,'GT');assert.equal(saved.color,0x123456);
  assert.ok(Math.abs(saved.x-31.5)<.2&&Math.abs(saved.z+8.25)<.2,'mount must hold saved position');
  assert.ok(saved.odometer>=1207.5&&saved.odometer<1210,'odometer continues from the save');
  rig.dispose();
  rows.push({gate:'save',result:'kind, colour, damage, odometer and pose preserved'});
}

{
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]}),peaks={};
  for(const kind of remasterKinds){
    const car=new FixtureCar();car.kind=kind;
    assert.equal(rig.mount(car),true,`${kind} refused`);
    run(rig,car,60,{});
    assert.equal(rig.grounded,4,`${kind} rests on ${rig.grounded} wheels`);
    let peak=0;
    for(let i=0;i<300;i++){rig.step(1/60,{...idle,throttle:1});peak=Math.max(peak,car.speed);assert.ok(rig.grounded>=3,`${kind} left the ground mid-run`)}
    assert.ok(peak>15,`${kind} only reached ${peak.toFixed(1)} m/s`);
    peaks[kind]=peak;rig.detach();
  }
  assert.ok(peaks.GT>peaks.Wagon+5,`GT ${peaks.GT.toFixed(1)} vs Wagon ${peaks.Wagon.toFixed(1)}`);
  assert.ok(peaks.Sprint>peaks.Courier+3,`Sprint ${peaks.Sprint.toFixed(1)} vs Courier ${peaks.Courier.toFixed(1)}`);
  rows.push({gate:'fleet',result:Object.entries(peaks).map(([k,v])=>`${k} ${v.toFixed(1)}`).join(', ')+' m/s in 5 s'});
  rig.dispose();
}
{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,60,{});
  const z0=car.z,o0=car.odometer;let peak=0;
  for(let i=0;i<420;i++){rig.step(1/60,{...idle,throttle:1});peak=Math.max(peak,car.speed)}
  assert.ok(peak>16,`Courier never accelerated: ${peak.toFixed(2)}`);
  assert.ok(car.z-z0>60,`Courier travelled ${(car.z-z0).toFixed(1)} m`);
  assert.ok(Math.abs(car.x)<2,'straight run drifted sideways');
  assert.ok(car.odometer-o0>60,'odometer did not follow the drive');
  assert.ok(Math.abs(car.speed-(car.vx*Math.sin(car.yaw)+car.vz*Math.cos(car.yaw)))<.02,'speed must stay the signed forward component');
  rows.push({gate:'courier',result:`peak ${peak.toFixed(2)} m/s, ${(car.z-z0).toFixed(1)} m in 7 s`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,60,{});
  run(rig,car,1800,{throttle:1});
  assert.ok(car.speed<33,`Courier topped ${car.speed.toFixed(2)} m/s above its 31 m/s limit`);
  assert.ok(car.speed>27,'Courier did not approach its limit');
  rows.push({gate:'topspeed',result:`${car.speed.toFixed(2)} m/s against a 31 m/s limit`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,60,{});
  while(car.speed<20)rig.step(1/60,{...idle,throttle:1});
  const z0=car.z;let frames=0;
  while(car.speed>.3&&frames<360){rig.step(1/60,{...idle,brake:1});frames++}
  const distance=Math.abs(car.z-z0);
  assert.ok(car.speed<.6,`braking left ${car.speed.toFixed(2)} m/s`);
  assert.ok(distance<45,`braking distance ${distance.toFixed(1)} m`);
  rows.push({gate:'brake',result:`${distance.toFixed(1)} m from ${(20*2.23694).toFixed(0)} mph in ${(frames/60).toFixed(2)} s`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,60,{});
  run(rig,car,240,{brake:1});
  assert.ok(car.speed<-1.5,`reverse never engaged: ${car.speed.toFixed(2)}`);
  run(rig,car,900,{brake:1});
  assert.ok(car.speed<=-6.4&&car.speed>=-7.6,`reverse cap ${car.speed.toFixed(2)}`);
  rows.push({gate:'reverse',result:`${car.speed.toFixed(2)} m/s capped at -7`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,60,{});
  run(rig,car,180,{throttle:1});
  const yaw0=car.yaw;let slip=0;
  for(let i=0;i<100;i++){rig.step(1/60,{...idle,steer:.9,handbrake:true});slip=Math.max(slip,Math.abs(lateralOf(car)))}
  assert.ok(Math.abs(car.yaw-yaw0)>.4,`handbrake yaw ${Math.abs(car.yaw-yaw0).toFixed(2)} rad`);
  assert.ok(slip>1,`handbrake slip ${slip.toFixed(2)} m/s`);
  assert.ok(Math.abs(car.speed)>.8,'handbrake stopped the car outright');
  rows.push({gate:'handbrake',result:`${Math.abs(car.yaw-yaw0).toFixed(2)} rad yaw, ${slip.toFixed(2)} m/s lateral slip`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[{x:0,z:20,w:12,d:2}]});
  rig.mount(car);run(rig,car,60,{});
  let hit=null,peak=0;
  for(let i=0;i<360;i++){const r=rig.step(1/60,{...idle,throttle:1});peak=Math.max(peak,car.speed);if(r.impact)hit=hit??{...r.impact,frame:i,z:car.z}}
  assert.ok(hit&&hit.kind==='wall',`no wall impact: ${JSON.stringify(hit)}`);
  assert.ok(hit.velocityChange>3,`wall impact ${hit.velocityChange.toFixed(2)}`);
  assert.ok(car.z<18.2,`chassis reached z=${car.z.toFixed(2)} through the wall face at 19`);
  assert.ok(car.damage>0,'wall impact did not damage the car');
  assert.ok(peak>10,`vehicle only reached ${peak.toFixed(1)} m/s before the wall`);
  rows.push({gate:'wall',result:`${hit.velocityChange.toFixed(1)} m/s change, chassis held at z=${car.z.toFixed(2)}, damage ${car.damage.toFixed(0)}`});
  rig.dispose();
}

{
  const car=new FixtureCar(),traffic=new FixtureCar(1);
  Object.assign(traffic,{x:0,z:14,kind:'Wagon',active:true,traffic:true,speed:10});
  const rig=await RemasterVehiclePhysics.boot({obstacles:[],traffic:[traffic]});
  rig.mount(car);run(rig,car,60,{});
  let hit=null;
  for(let i=0;i<300;i++){const r=rig.step(1/60,{...idle,throttle:1});if(r.impact&&r.impact.kind==='traffic')hit=hit??{...r.impact,trafficSpeed:traffic.speed,z:car.z}}
  assert.ok(hit,`no traffic impact: ${JSON.stringify(hit)}`);
  assert.equal(hit.other,traffic,'impact must identify the traffic car');
  assert.ok(hit.trafficSpeed<6.3,`traffic speed ${hit.trafficSpeed.toFixed(2)} was not reduced`);
  assert.ok(car.z<10.5,`player passed through solid traffic to z=${car.z.toFixed(2)}`);
  assert.equal(car.kind,'Courier');
  assert.ok(Math.abs(car.speed-(car.vx*Math.sin(car.yaw)+car.vz*Math.cos(car.yaw)))<.05,'speed stays mission-readable');
  rows.push({gate:'traffic',result:`solid at z=${car.z.toFixed(2)}, traffic slowed ${hit.trafficSpeed.toFixed(1)} m/s, kind and speed intact`});
  rig.dispose();
}

{
  const car=new FixtureCar();
  const rig=await RemasterVehiclePhysics.boot({obstacles:[]});
  rig.mount(car);run(rig,car,30,{});
  rig.detach();
  assert.equal(rig.mounted,false);
  assert.equal(rig.mount(car),true,'remount after detach');
  run(rig,car,30,{});
  rig.dispose();
  rows.push({gate:'lifecycle',result:'mount, detach and remount keep the same vehicle object'});
}

const out=path.join(root,'artifacts/ozark-suspension.json');
fs.mkdirSync(path.dirname(out),{recursive:true});
fs.writeFileSync(out,JSON.stringify({fixture:'isolated Rapier world; flat ground, one wall box, one kinematic traffic car. No Ozark save or scene touched.',rapier:'0.19.3',rows},null,2));
console.table(rows);
console.log(`PASS ${rows.length} suspension gates · ${out}`);
