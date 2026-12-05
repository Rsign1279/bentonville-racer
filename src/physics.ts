import R from '@dimforge/rapier3d-compat';
import type {CarSpec} from './cars/specs';
import {groundHeight} from './world/layout';
export type Pedals={steer:number;throttle:number;brake:number;handbrake:boolean;nitro:boolean};
export type Assists={steering:boolean;traction:boolean;braking:boolean};
export const step=1/60;
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const mag=(x:number,y:number)=>Math.hypot(x,y);
export async function createPhysics(colliders:number[],terrain:boolean){
  await R.init();const world=new R.World({x:0,y:-9.81,z:0});world.timestep=step;
  if(terrain){
    const n=100,total=(n+1)*(n+1),positions=new Float32Array(total*3),indices=new Uint32Array(n*n*6);
    for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){const x=i*32-1600,z=j*32-1600,k=(i*(n+1)+j)*3;positions.set([x,groundHeight(x,z),z],k)}
    let at=0;for(let i=0;i<n;i++)for(let j=0;j<n;j++){const a=i*(n+1)+j,b=a+n+1;indices.set([a,a+1,b,b,a+1,b+1],at);at+=6}
    world.createCollider(R.ColliderDesc.trimesh(positions,indices).setFriction(.9));
  }else world.createCollider(R.ColliderDesc.cuboid(1700,.25,1700).setTranslation(0,-.25,0).setFriction(.9));
  if(colliders.length){
    const pts=new Float32Array(colliders),ids=new Uint32Array(pts.length/3);
    for(let i=0;i<ids.length;i++)ids[i]=i;
    world.createCollider(R.ColliderDesc.trimesh(pts,ids).setFriction(.42).setRestitution(.16));
  }
  return world;
}
export class DriveCar {
  readonly body:R.RigidBody;
  readonly controller:R.DynamicRayCastVehicleController;
  speed=0; signed=0; steer=0; lateral=0; rpm=850; nitro=1; gear=1; contact=0;
  private lastSpeed=0;
  private groundOnly:(c:R.Collider)=>boolean;
  constructor(readonly world:R.World,readonly spec:CarSpec,readonly radius:number,x:number,z:number,yaw:number){
    const halfLength=spec.length*.44,halfWidth=spec.width*.45,truck=spec.shape==='truck';
    this.body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,groundHeight(x,z)+radius+.34,z)
      .setRotation({x:0,y:Math.sin(yaw*.5),z:0,w:Math.cos(yaw*.5)}).setCcdEnabled(true).setCanSleep(false).setAngularDamping(2.6).setLinearDamping(.046));
    const shape=world.createCollider(R.ColliderDesc.roundCuboid(halfWidth-.07,truck?.38:.26,halfLength-.06,.065)
      .setTranslation(0,truck?.25:.13,0).setMass(spec.mass).setFriction(.15).setRestitution(.12),this.body);
    this.groundOnly=c=>c.handle!==shape.handle;
    this.controller=world.createVehicleController(this.body);
    const v=this.controller;v.indexUpAxis=1;v.setIndexForwardAxis=2;
    for(const front of [true,false])for(const sign of [-1,1]){
      v.addWheel({x:sign*spec.width*.467,y:.035,z:(front?1:-1)*spec.wheelbase*.5},{x:0,y:-1,z:0},{x:-1,y:0,z:0},truck?.36:.29,radius);
      const i=v.numWheels()-1;v.setWheelSuspensionStiffness(i,truck?24:32);
      v.setWheelSuspensionCompression(i,4.8);v.setWheelSuspensionRelaxation(i,5.9);v.setWheelMaxSuspensionTravel(i,.24);v.setWheelMaxSuspensionForce(i,spec.mass*9.81*1.4);
      v.setWheelFrictionSlip(i,spec.grip);v.setWheelSideFrictionStiffness(i,.95);
    }
  }
  reset(x:number,z:number,yaw:number){
    this.body.setTranslation({x,y:groundHeight(x,z)+this.radius+.37,z},true);this.body.setRotation({x:0,y:Math.sin(yaw*.5),z:0,w:Math.cos(yaw*.5)},true);
    this.body.setLinvel({x:0,y:0,z:0},true);this.body.setAngvel({x:0,y:0,z:0},true);this.speed=this.signed=this.lateral=this.lastSpeed=this.steer=0;this.nitro=1;
  }
  destroy(){this.world.removeVehicleController(this.controller);this.world.removeRigidBody(this.body)}
  update(input:Pedals,assist:Assists,wet:number){
    const q=this.body.rotation(),vel=this.body.linvel(),fx=2*(q.x*q.z+q.w*q.y),fz=1-2*(q.x*q.x+q.y*q.y);
    const upX=2*(q.x*q.y-q.w*q.z),upY=1-2*(q.x*q.x+q.z*q.z),upZ=2*(q.y*q.z+q.w*q.x);
    this.speed=mag(vel.x,vel.z);this.signed=vel.x*fx+vel.z*fz;this.lateral=vel.x*fz-vel.z*fx;
    const reverse=input.brake>.1&&input.throttle<.05&&this.signed<.95,boost=input.nitro&&input.throttle>.1&&this.nitro>.02&&!reverse;
    this.nitro=clamp(this.nitro+(boost?-.35:.088)*step,0,1);
    const a=this.spec;this.steer+=(input.steer-this.steer)*Math.min(1,step*(assist.steering?9:15));
    const targetSteer=this.steer*a.steering*(assist.steering?1/(1+this.speed*.042):1/(1+this.speed*.023));
    const driven=a.drive==='AWD'?4:2,fall=1-.82*clamp(this.speed/(boost?a.top*1.15:a.top),0,1);
    const thrust=a.mass*a.acceleration*fall/driven*(reverse?-Math.min(.65,input.brake):input.throttle)*(boost?1.37:1);
    const brakeForce=!reverse?input.brake*(assist.braking?1:.87)*a.braking*a.mass*.0073:0;
    for(let i=0;i<4;i++){
      const rear=i>=2;
      this.controller.setWheelSteering(i,rear?0:targetSteer);
      this.controller.setWheelEngineForce(i,a.drive==='AWD'||(a.drive==='RWD')===rear?thrust:0);
      this.controller.setWheelBrake(i,brakeForce+(input.handbrake&&rear?190:0)+(reverse&&this.speed>9?42:0));
      this.controller.setWheelFrictionSlip(i,a.grip*(1-wet*.22)*(input.handbrake&&rear?.40:1));
      this.controller.setWheelSideFrictionStiffness(i,(input.handbrake&&rear?.48:assist.traction?1.18:.86)*(1-wet*.18));
    }
    this.controller.updateVehicle(step,R.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,this.groundOnly);
    if(upY<.93)this.body.applyTorqueImpulse({x:-upZ*a.mass*.042,y:0,z:upX*a.mass*.042},true);
    if(assist.traction&&!input.handbrake&&Math.abs(this.lateral)>1.2){
      const dv=clamp(this.lateral,-5,5)*.030*a.mass;
      this.body.applyImpulse({x:-fz*dv,y:0,z:fx*dv},true);
    }
    if(this.speed>(boost?a.top*1.15:a.top)){
      const excess=this.speed-(boost?a.top*1.15:a.top),k=Math.min(.11,excess*.006);
      this.body.setLinvel({x:vel.x*(1-k),y:vel.y,z:vel.z*(1-k)},true);
    }
    this.contact=Math.max(0,this.lastSpeed-this.speed-.55);this.lastSpeed=this.speed;
    this.gear=clamp(1+Math.floor(this.speed/11.5),1,6);
    this.rpm=clamp(900+(this.speed%11.5)*340+input.throttle*1450,780,7100);
  }
}
