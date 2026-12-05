import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from 'esbuild';
const output=await build({stdin:{contents:`export {createPhysics,DriveCar,step} from './src/physics';export {cars} from './src/cars/specs'`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const lib=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const {createPhysics,DriveCar,cars,step}=lib;
const world=await createPhysics([],false),rows=[];
const assist={steering:true,traction:true,braking:true};
const pedals={steer:0,throttle:0,brake:0,handbrake:false,nitro:false},m60=26.8224;
for(const spec of cars){
  const radius=spec.shape==='truck'?.435:spec.shape==='roadster'?.293:spec.shape==='hatch'?.327:.349;
  const car=new DriveCar(world,spec,radius,0,0,0);
  function tick(n){for(let i=0;i<n;i++){car.update(pedals,assist,0);world.step()}}
  Object.assign(pedals,{steer:0,throttle:0,brake:0});tick(70);pedals.throttle=1;
  let t=0;while(t<900&&car.signed<m60){tick(1);t++}
  assert.ok(t<900,`${spec.id} failed to reach 60 mph`);
  const a=car.body.translation();pedals.throttle=0;pedals.brake=1;
  let bt=0;while(bt<300&&car.signed>.8){tick(1);bt++}
  assert.ok(bt<300,`${spec.id} failed to brake`);
  const b=car.body.translation(),brakeDistance=Math.hypot(a.x-b.x,a.z-b.z);
  car.reset(0,0,0);Object.assign(pedals,{steer:0,throttle:0,brake:0});tick(70);
  let turned=0,previous=0,minUp=1,wheels=0,speeds=0;
  for(let i=0;i<600;i++){
    pedals.steer=i>145?.60:0;
    pedals.throttle=car.speed<14?.94:car.speed>15?0:.32;tick(1);
    const q=car.body.rotation(),yaw=Math.atan2(2*(q.x*q.z+q.w*q.y),1-2*(q.x*q.x+q.y*q.y));
    if(i>=300){turned+=Math.abs(Math.atan2(Math.sin(yaw-previous),Math.cos(yaw-previous)));minUp=Math.min(minUp,1-2*(q.x*q.x+q.z*q.z));speeds+=car.speed;for(let w=0;w<4;w++)wheels+=+car.controller.wheelIsInContact(w);}
    previous=yaw;
  }
  const radiusM=(speeds/300)/(turned/(300*step)),row={id:spec.id,zero60Seconds:t*step,brakingM:brakeDistance,brakeSeconds:bt*step,turnRadiusM:radiusM,minChassisUp:minUp,wheelContactFraction:wheels/1200};
  assert.ok(brakeDistance>8&&brakeDistance<120,JSON.stringify(row));assert.ok(radiusM>5&&radiusM<95&&minUp>.62,JSON.stringify(row));rows.push(row);
  car.destroy();
}
assert.equal(rows.length,5);assert.equal(new Set(rows.map(a=>a.zero60Seconds.toFixed(1))).size,5);
assert.ok(rows.find(a=>a.id==='truck')===undefined);
assert.ok(rows.find(a=>a.id==='cyber').turnRadiusM>rows.find(a=>a.id==='mr2').turnRadiusM);
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/physics.json',JSON.stringify({step,track:'level Rapier test surface, traction assist, braking assist and steering assist enabled; arcade tuning only',cars:rows},null,2));
console.table(rows);
