import RAPIER from '@dimforge/rapier3d-compat';
import {STEP,clamp} from '../core/time';
import type {Box} from '../core/spatial';
import type {Vehicle} from './vehicle';

export const remasterKinds=['Courier','Wagon','Sprint','GT','Patrol'] as const;
export type RemasterKind=typeof remasterKinds[number];
export interface RemasterControls{throttle:number;brake:number;steer:number;handbrake:boolean}
export interface RemasterImpact{kind:'wall'|'traffic';velocityChange:number;other:Vehicle|null}
export interface RemasterStepState{impact:RemasterImpact|null;wall:number;traffic:number}
export interface RemasterPhysicsOptions{obstacles:readonly Box[];groundY?:number;traffic?:readonly Vehicle[]}

interface Profile{mass:number;length:number;width:number;wheelbase:number;radius:number;rest:number;acceleration:number;braking:number;steering:number;grip:number;top:number;drive:'FWD'|'RWD'|'AWD'}
const profiles:Record<RemasterKind,Profile>={
  Courier:{mass:1500,length:4.35,width:2.02,wheelbase:2.66,radius:.34,rest:.26,acceleration:8.4,braking:22,steering:.56,grip:1.90,top:31,drive:'FWD'},
  Wagon:{mass:1850,length:4.55,width:2.06,wheelbase:2.74,radius:.35,rest:.27,acceleration:7.5,braking:20,steering:.50,grip:1.86,top:36,drive:'AWD'},
  Sprint:{mass:1360,length:4.25,width:1.98,wheelbase:2.58,radius:.33,rest:.25,acceleration:11.2,braking:24,steering:.64,grip:2.02,top:45,drive:'RWD'},
  GT:{mass:1480,length:4.40,width:2.05,wheelbase:2.64,radius:.34,rest:.26,acceleration:13.4,braking:25,steering:.61,grip:2.12,top:56,drive:'RWD'},
  Patrol:{mass:1760,length:4.42,width:2.04,wheelbase:2.66,radius:.35,rest:.27,acceleration:12.0,braking:22,steering:.59,grip:1.94,top:45,drive:'AWD'}
};
const wallHeight=16,servo=.009,reverseTop=7,reverseAcceleration=5.2,handbrakeForce=190;
const ramp=(v:number,lo:number,hi:number)=>clamp(v,lo,hi);
const qRotation=(yaw:number)=>({x:0,y:Math.sin(yaw*.5),z:0,w:Math.cos(yaw*.5)});
const forwardOf=(q:{x:number;y:number;z:number;w:number})=>({x:2*(q.x*q.z+q.w*q.y),y:2*(q.y*q.z-q.w*q.x),z:1-2*(q.x*q.x+q.y*q.y)});
let init:Promise<void>|null=null;

export class RemasterVehiclePhysics{
  private readonly world:RAPIER.World;
  private readonly trafficBodies=new Map<Vehicle,{body:RAPIER.RigidBody,handle:number}>();
  private readonly trafficByCollider=new Map<number,Vehicle>();
  private readonly obstacleHandles=new Set<number>();
  private body:RAPIER.RigidBody|null=null;
  private chassis:RAPIER.Collider|null=null;
  private controller:RAPIER.DynamicRayCastVehicleController|null=null;
  private vehicle:Vehicle|null=null;
  private profile:Profile|null=null;
  private accumulator=0;
  private tracked:readonly Vehicle[]=[];
  private readonly groundY:number;

  private constructor(options:RemasterPhysicsOptions){
    this.groundY=options.groundY??0;this.tracked=options.traffic??[];
    this.world=new RAPIER.World({x:0,y:-9.81,z:0});this.world.timestep=STEP;
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(2400,.25,2400).setTranslation(0,this.groundY-.25,0).setFriction(.9));
    for(const b of options.obstacles){
      if(!(b.w>0&&b.d>0))continue;
      const collider=this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.w*.5,wallHeight*.5,b.d*.5)
        .setTranslation(b.x,this.groundY+wallHeight*.5,b.z).setFriction(.42).setRestitution(.16));
      this.obstacleHandles.add(collider.handle);
    }
  }

  static async boot(options:RemasterPhysicsOptions){
    init??=RAPIER.init();
    await init;
    return new RemasterVehiclePhysics(options);
  }

  static supports(kind:string):kind is RemasterKind{
    return (remasterKinds as readonly string[]).includes(kind);
  }

  get kind():RemasterKind|''{return this.vehicle&&RemasterVehiclePhysics.supports(this.vehicle.kind)?this.vehicle.kind:''}
  get mounted(){return this.vehicle!==null}
  get attached(){return this.vehicle}
  get grounded(){let n=0;if(this.controller)for(let i=0;i<this.controller.numWheels();i++)n+=this.controller.wheelIsInContact(i)?1:0;return n}

  mount(vehicle:Vehicle){
    if(!RemasterVehiclePhysics.supports(vehicle.kind))return false;
    if(this.vehicle===vehicle&&this.body)return true;
    this.detach();
    const spec=this.profile=profiles[vehicle.kind];
    const body=this.body=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(vehicle.x,this.groundY+spec.radius+spec.rest+.08,vehicle.z)
      .setRotation(qRotation(vehicle.yaw)).setCcdEnabled(true).setCanSleep(false)
      .setAngularDamping(2.6).setLinearDamping(.046));
    if(vehicle.vx||vehicle.vz)body.setLinvel({x:vehicle.vx,y:0,z:vehicle.vz},true);
    const chassis=this.chassis=this.world.createCollider(RAPIER.ColliderDesc.roundCuboid(spec.width*.45-.05,.25,spec.length*.45-.05,.065)
      .setTranslation(0,.11,0).setMass(spec.mass).setFriction(.15).setRestitution(.12),body);
    const controller=this.controller=this.world.createVehicleController(body);
    controller.indexUpAxis=1;controller.setIndexForwardAxis=2;
    const truck=vehicle.kind==='Wagon'||vehicle.kind==='Patrol';
    for(const front of [true,false])for(const side of [-1,1]){
      controller.addWheel({x:side*spec.width*.467,y:.035,z:(front?1:-1)*spec.wheelbase*.5},{x:0,y:-1,z:0},{x:-1,y:0,z:0},spec.rest,spec.radius);
      const i=controller.numWheels()-1;
      controller.setWheelSuspensionStiffness(i,truck?28:32);controller.setWheelSuspensionCompression(i,4.8);
      controller.setWheelSuspensionRelaxation(i,5.9);controller.setWheelMaxSuspensionTravel(i,.24);
      controller.setWheelMaxSuspensionForce(i,spec.mass*9.81*1.4);controller.setWheelFrictionSlip(i,spec.grip);
      controller.setWheelSideFrictionStiffness(i,.95);
    }
    this.vehicle=vehicle;this.accumulator=0;
    vehicle.active=true;
    this.sync();
    return true;
  }

  detach(){
    if(!this.vehicle||!this.body)return;
    if(this.chassis)this.sync();
    if(this.controller)this.world.removeVehicleController(this.controller);
    this.world.removeRigidBody(this.body);
    this.controller=null;this.chassis=null;this.body=null;this.vehicle=null;this.profile=null;this.accumulator=0;
  }

  place(x:number,z:number,yaw:number){
    if(!this.body)return;
    this.body.setTranslation({x,y:this.groundY+(this.profile?.radius??.34)+(this.profile?.rest??.26)+.08,z},true);
    this.body.setRotation(qRotation(yaw),true);
    this.body.setLinvel({x:0,y:0,z:0},true);this.body.setAngvel({x:0,y:0,z:0},true);
    if(this.vehicle){this.vehicle.vx=this.vehicle.vz=this.vehicle.speed=this.vehicle.steer=this.vehicle.roll=0;this.vehicle.x=x;this.vehicle.z=z;this.vehicle.yaw=yaw}
  }

  track(vehicles:readonly Vehicle[]){this.tracked=vehicles}

  slow(factor:number){
    if(!this.body)return;
    const v=this.body.linvel();this.body.setLinvel({x:v.x*factor,y:v.y,z:v.z*factor},true);this.sync();
  }

  step(dt:number,controls:RemasterControls,wet=0):RemasterStepState{
    const empty={impact:null,wall:0,traffic:0};
    if(!this.vehicle||!this.body)return empty;
    this.accumulator+=Math.min(dt,.2);
    let result:RemasterStepState=empty,steps=0;
    while(this.accumulator>=STEP&&steps<5){result=this.advance(STEP,controls,wet);this.accumulator-=STEP;steps++}
    return result;
  }

  dispose(){
    this.detach();
    for(const entry of this.trafficBodies.values())this.world.removeRigidBody(entry.body);
    this.trafficBodies.clear();this.trafficByCollider.clear();
    this.world.free();
  }

  private sync(){
    const v=this.vehicle;if(!v)return;
    const q=this.body!.rotation(),vel=this.body!.linvel(),f=forwardOf(q),pos=this.body!.translation();
    v.x=pos.x;v.z=pos.z;v.yaw=Math.atan2(f.x,f.z);
    v.vx=vel.x;v.vz=vel.z;v.speed=vel.x*f.x+vel.z*f.z;
  }

  private advance(dt:number,controls:RemasterControls,wet:number):RemasterStepState{
    const v=this.vehicle!,spec=this.profile!,body=this.body!,controller=this.controller!,chassis=this.chassis!;
    this.syncTraffic(v);
    v.impact=0;v.cooldown=Math.max(0,v.cooldown-dt);
    const q=body.rotation(),vel=body.linvel(),f=forwardOf(q);
    const signed=vel.x*f.x+vel.z*f.z,lateral=vel.x*f.z-vel.z*f.x;
    const throttle=ramp(controls.throttle,0,1),brake=ramp(controls.brake,0,1),handbrake=!!controls.handbrake;
    const reverse=brake>.1&&throttle<.05&&signed<.95;
    const condition=ramp(1-v.damage/110,0,1),limit=spec.top*(.36+.64*condition);
    v.steer+=(ramp(controls.steer,-1,1)-v.steer)*Math.min(1,dt*12);
    const steering=-v.steer*spec.steering/(1+Math.abs(signed)*.032);
    const fall=1-.68*ramp(Math.abs(signed)/Math.max(limit,1),0,1);
    const driven=spec.drive==='AWD'?4:2;
    const driveEnabled=v.damage<100;
    const thrust=driveEnabled?spec.mass*spec.acceleration*(.34+.66*condition)*fall/driven*Math.max(0,throttle-brake):0;
    const reverseForce=reverse&&driveEnabled?-spec.mass*reverseAcceleration*brake/driven:0;
    const service=!reverse&&signed>.22?brake:0;
    const brakeForce=service*spec.mass*spec.braking*servo;
    for(let i=0;i<4;i++){
      const front=i<2,rear=i>=2,powered=spec.drive==='AWD'||(spec.drive==='FWD')===front;
      controller.setWheelSteering(i,front?steering:0);
      controller.setWheelEngineForce(i,powered?thrust+reverseForce:0);
      controller.setWheelBrake(i,brakeForce+(handbrake&&rear?handbrakeForce:0));
      controller.setWheelFrictionSlip(i,spec.grip*(1-wet*.28)*(handbrake&&rear?.40:1));
      controller.setWheelSideFrictionStiffness(i,(handbrake&&rear?.48:1.18)*(1-wet*.24));
    }
    controller.updateVehicle(dt,RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,undefined,c=>c.handle!==chassis.handle&&!this.trafficByCollider.has(c.handle));
    const upY=1-2*(q.x*q.x+q.z*q.z);
    if(upY<.93)body.applyTorqueImpulse({x:-f.z*spec.mass*.042,y:0,z:f.x*spec.mass*.042},true);
    if(!handbrake&&Math.abs(lateral)>1.2){
      const dv=ramp(lateral,-5,5)*.030*spec.mass;
      body.applyImpulse({x:-f.z*dv,y:0,z:f.x*dv},true);
    }
    const live=body.linvel(),liveSigned=live.x*f.x+live.z*f.z;
    if(liveSigned>limit||liveSigned<-reverseTop){
      const excess=liveSigned>limit?liveSigned-limit:liveSigned+reverseTop;
      body.setLinvel({x:live.x-f.x*excess,y:live.y,z:live.z-f.z*excess},true);
    }
    this.world.step();
    this.measure(v,chassis);
    this.sync();
    if(Math.abs(v.x)>1980||Math.abs(v.z)>1980){
      const x=ramp(v.x,-1980,1980),z=ramp(v.z,-1980,1980);
      body.setTranslation({x,y:body.translation().y,z},true);
      v.x=x;v.z=z;
    }
    v.odometer+=Math.hypot(v.vx,v.vz)*dt;
    const targetRoll=-v.steer*Math.min(.095,Math.abs(v.speed)*.004);
    v.roll+=(targetRoll-v.roll)*Math.min(1,dt*8);
    return {impact:this.lastImpact,wall:this.lastWall,traffic:this.lastTraffic};
  }

  private lastImpact:RemasterImpact|null=null;
  private lastWall=0;
  private lastTraffic=0;

  private syncTraffic(mounted:Vehicle){
    for(const v of this.tracked){
      if(v===mounted||!v.active){
        const entry=this.trafficBodies.get(v);
        if(entry){this.trafficBodies.delete(v);this.trafficByCollider.delete(entry.handle);this.world.removeRigidBody(entry.body)}
        continue;
      }
      let entry=this.trafficBodies.get(v);
      if(!entry){
        const bike=v.kind==='Bike',body=this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(v.x,this.groundY+(bike?.55:.82),v.z).setRotation(qRotation(v.yaw)));
        const collider=this.world.createCollider(RAPIER.ColliderDesc.cuboid(bike?.42:.98,bike?.55:.72,bike?1.02:2.08).setFriction(.35),body);
        entry={body,handle:collider.handle};this.trafficBodies.set(v,entry);this.trafficByCollider.set(collider.handle,v);
      }
      entry.body.setNextKinematicTranslation({x:v.x,y:this.groundY+(v.kind==='Bike'?.55:.82),z:v.z});
      entry.body.setNextKinematicRotation(qRotation(v.yaw));
    }
  }

  private measure(v:Vehicle,chassis:RAPIER.Collider){
    let best:RemasterImpact|null=null,bestChange=0,wall=0,traffic=0;
    this.world.contactPairsWith(chassis,other=>{
      const otherVehicle=this.trafficByCollider.get(other.handle);
      const isWall=this.obstacleHandles.has(other.handle);
      if(!otherVehicle&&!isWall)return;
      let impulse=0;
      this.world.contactPair(chassis,other,m=>{for(let i=0;i<m.numContacts();i++)impulse+=Math.max(0,m.contactImpulse(i))});
      const change=impulse/this.profile!.mass;
      if(change<1.2)return;
      if(isWall){wall=Math.max(wall,change);if(change>bestChange){best={kind:'wall',velocityChange:change,other:null};bestChange=change}}
      else if(otherVehicle){traffic=Math.max(traffic,change);if(change>bestChange){best={kind:'traffic',velocityChange:change,other:otherVehicle};bestChange=change}otherVehicle.speed*=.62}
    });
    const impact=best as RemasterImpact|null;
    this.lastImpact=impact;this.lastWall=wall;this.lastTraffic=traffic;
    if(impact)v.crash(impact.velocityChange);
  }
}
