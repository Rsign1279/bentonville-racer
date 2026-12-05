import {Input} from '../core/input';
import {clamp,angleDelta} from '../core/time';
import {SpatialHash} from '../core/spatial';
import {Models} from './models';
import {drawBike} from './bike';
export const paints=[0xe8aa50,0x2c777c,0x9c5042,0x607766,0xe1dac3,0x546587,0xc68059];
export const types=['Courier','Wagon','Sprint','GT'] as const;
const stats:Record<string,readonly [number,number,number,number]>={
  Courier:[31,9,1.02,1],Wagon:[36,8,.9,1.12],Sprint:[45,12,1.2,.9],GT:[56,15,1.12,.92],Patrol:[45,13,1.1,1],Bike:[15,5.3,1.65,.96]
};
export class Vehicle {
  x=0;z=0;yaw=0;vx=0;vz=0;speed=0;steer=0;roll=0;odometer=0;damage=0;impact=0;active=false;traffic=false;occupied=false;police=false;
  kind='Courier';color=paints[0];blink=0; cooldown=0;
  constructor(public readonly id:number){}
  place(kind:string,x:number,z:number,yaw:number){this.kind=kind;this.x=x;this.z=z;this.yaw=yaw;this.vx=this.vz=this.speed=this.steer=this.roll=this.damage=this.odometer=this.cooldown=0;this.active=true;this.traffic=this.occupied=this.police=false;return this}
  get radius(){return this.kind==='Bike'?.48:1.04}
  drive(dt:number,k:Input,wet:number){
    this.impact=0;this.cooldown=Math.max(0,this.cooldown-dt);
    const controls=k.driving,s=stats[this.kind]||stats.Courier,throttle=controls.throttle-controls.brake,turn=-controls.steer,brake=controls.handbrake;
    const sv=Math.sin(this.yaw),cv=Math.cos(this.yaw);
    let v=this.vx*sv+this.vz*cv;
    const condition=clamp(1-this.damage/110,0,1),limit=s[0]*(.36+.64*condition);
    if(throttle&&this.damage<100){const braking=v*throttle<-.2;v+=dt*throttle*(braking?22:throttle<0?5.2:s[1]*(1-.68*clamp(v/limit,0,1)))*(.34+.66*condition)}
    const drag=.5+Math.abs(v)*.023+v*v*.0007+(brake?8:0);
    v=Math.sign(v)*Math.max(0,Math.abs(v)-drag*dt);v=clamp(v,-7,limit);
    this.steer+=(turn-this.steer)*Math.min(1,dt*8);
    this.yaw+=this.steer*s[2]*Math.min(Math.abs(v)*.24,1.95)/(1+Math.abs(v)*.032)*Math.sign(v)*dt*(brake?1.35:1);
    const ns=Math.sin(this.yaw),nc=Math.cos(this.yaw);
    const grip=Math.min(1,dt*(brake?1.8:10)*(1-.36*wet));
    const dv=v-(this.vx*sv+this.vz*cv);this.vx+=sv*dv;this.vz+=cv*dv;
    this.vx+=(ns*v-this.vx)*grip;this.vz+=(nc*v-this.vz)*grip;
    this.speed=v;this.roll+=((-this.steer*Math.min(.095,Math.abs(v)*.004))-this.roll)*dt*8;
    const d=Math.hypot(this.vx,this.vz)*dt;this.odometer+=d;this.x+=this.vx*dt;this.z+=this.vz*dt;
  }
  collide(grid:SpatialHash){
    let impact=0;
    const sx=Math.sin(this.yaw),cz=Math.cos(this.yaw),len=this.kind==='Bike'?.5:1.11;
    for(let end=-1;end<=1;end++){const px=this.x+sx*len*end,pz=this.z+cz*len*end,q=grid.resolve(px,pz,this.radius);
      if(q.hit){this.x+=q.x-px;this.z+=q.z-pz;const inward=this.vx*q.nx+this.vz*q.nz;if(inward<0){impact=Math.max(impact,-inward);this.crash(-inward);this.vx-=inward*q.nx*1.18;this.vz-=inward*q.nz*1.18;this.speed=this.vx*sx+this.vz*cz}}
    }
    return impact;
  }
  crash(intensity:number){if(intensity>3&&this.cooldown<=0){this.damage=Math.min(100,this.damage+(intensity-2)*1.65);this.impact=intensity;this.cooldown=.8}}
  steerTo(x:number,z:number,targetSpeed:number,dt:number){const diff=angleDelta(this.yaw,Math.atan2(x-this.x,z-this.z));this.yaw+=clamp(diff,-dt*1.8,dt*1.8);this.speed+=clamp(targetSpeed-this.speed,-dt*16,dt*9);
    this.vx=Math.sin(this.yaw)*this.speed;this.vz=Math.cos(this.yaw)*this.speed;this.x+=this.vx*dt;this.z+=this.vz*dt;this.odometer+=Math.abs(this.speed)*dt;
  }
  draw(m:Models,t:number,inside:boolean){
    if(!this.active)return;
    m.at(this.x,0,this.z,this.yaw,this.roll);
    if(this.kind==='Bike'){drawBike(m,this.steer);return}
    const patrol=this.kind==='Patrol',sport=this.kind==='GT'||this.kind==='Sprint',wagon=this.kind==='Wagon',c=patrol?0xe5dfcc:this.color;
    const hh=sport?1.38:wagon?1.67:1.55,front= sport?.87:.71,back=wagon?-1.59:-1.1,body=patrol?0x293943:c,metal=0xbcc6bc,trim=0x323c3c,glass=0x476973;
    m.part('box',0,.48,0,1.85,.26,4.21,trim);
    m.part('box',0,.74,0,2.02,.41,4.35,body);
    m.part('box',0,.947,1.35-.15*this.damage/100,1.94,.105,1.53-.27*this.damage/100,c,-this.damage*.0008);
    m.part('box',0,.985,-1.68,1.97,.12,1.02,c);
    m.part('box',0,hh,(front+back)/2,1.68,.11,front-back,c);
    m.part('box',0,(1.02+hh)/2,back-.145,1.57,hh-1.03,.06,glass,-.46);
    for(let s=-1;s<=1;s+=2){
      m.part('box',s*.894,(hh+1)/2,front+.16,.086,hh-.90,.09,c,-.56,0,s*.14);
      m.part('box',s*.893,(hh+1)/2,back-.08,.115,hh-.925,.12,c,.32,0,s*.13);
      m.part('box',s*.923,(hh+1)/2,-.30,.062,hh-1,.1,trim,0,0,s*.16);
      if(!inside)m.part('box',s*.912,(hh+1.03)/2,(front+back)/2,.024,hh-1.065,front-back-.11,glass,0,0,s*.17);
      m.part('box',s*1.013,.72,-.13,.018,.055,3.81,patrol?0xeee6d0:metal);
      m.part('box',s*1.025,.87,-.20,.024,.049,.22,trim);
      m.part('box',s*1.07,1.045,front-.06,.245,.14,.20,c);
      m.part('lamp',s*.765,.798,2.186,.41,.138,.042,0xffe7a2);
      m.part('lamp',s*.768,.793,-2.185,.411,.149,.042,0xd9483c);
      m.part('box',s*.48,1.039,-.13,.55,.28,.56,trim);
      m.part('box',s*.48,1.166,-.41,.52,.43,.13,trim,-.08);
      for(let end=-1;end<=1;end+=2){m.part('wheel',s*.981,.395,end*1.33,.237,.38,.38,0x20282a);m.part('wheel',s*1.105,.397,end*1.33,.025,.221,.221,metal);m.part('wheel',s*1.123,.397,end*1.33,.012,.115,.115,trim)}
    }
    m.part('box',0,.785,2.196,.83,.121,.031,trim);m.part('box',0,.566,2.196,1.996,.084,.08,metal);
    m.part('box',0,.608,-2.197,1.98,.075,.074,metal);m.part('lamp',0,.759,-2.206,.39,.143,.03,0xf6cf86);
    m.part('box',0,1.044,.64,1.76,.146,.44,trim);m.part('ring',.459,1.137,.38,.185,.185,.185,0x23292a,.39);
    if(inside){m.part('lamp',.46,1.115,.498,.284,.078,.014,0x6eaa9d);m.part('box',0,hh-.15,.56,.225,.078,.05,0x688386);m.part('box',.46,1.133,.38,.343,.026,.034,0xa3a9a2,0,0,this.steer*.5)}
    if(patrol){m.part('box',0,hh+.1,-.12,1.08,.095,.28,trim);
      const on=Math.sin(t*15+this.id)>0;
      m.part('lamp',.31,hh+.18,-.12,.49,.13,.24,on?0xff3d3a:0x9d242d);m.part('lamp',-.31,hh+.18,-.12,.49,.13,.24,on?0x194dad:0x66a8ff);
      if(on&&this.police)m.part('lamp',.72,.93,2.21,.19,.084,.025,0x87b7ff)
    }
    if(this.damage>35){m.part('box',.5,.983,1.46,.36,.021,.64,0x68574a,.024,.22);m.part('box',-.53,.99,1.83,.27,.014,.32,0x615e57)}
  }
}
