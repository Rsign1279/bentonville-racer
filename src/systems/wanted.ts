import {Cop} from '../entities/cop';
import {Vehicle} from '../entities/vehicle';
import {SpatialHash} from '../core/spatial';
import {angleDelta} from '../core/time';
export class Wanted {
  stars=0;clearTime=0;arrest=0;grace=0;units:Cop[]=[];
  constructor(cars:Vehicle[],private grid:SpatialHash){for(let i=20;i<23;i++)this.units.push(new Cop(cars[i]))}
  set(n:number){this.stars=Math.min(3,Math.max(0,n));this.clearTime=0;this.arrest=0;if(!n)for(const c of this.units)c.clear()}
  crime(){if(this.grace<=0){this.set(this.stars+1);this.grace=4.5}}
  update(dt:number,x:number,z:number,yaw:number,speed:number,riding:boolean,interior:boolean){
    this.grace=Math.max(0,this.grace-dt);if(!this.stars)return false;let seen=false,near=false;
    for(let i=0;i<this.units.length;i++){
      const u=this.units[i],c=u.car,p=u.ped;if(i>=this.stars){if(c.police)u.clear();continue}
      if(!c.active&&!p.active&&!interior){
        const off=(i===1?-1:1)*i*4.4,dist=15+9*i;c.place('Patrol',x-Math.sin(yaw)*dist+Math.cos(yaw)*off,z-Math.cos(yaw)*dist-Math.sin(yaw)*off,yaw);c.police=true;const q=this.grid.resolve(c.x,c.z,1.5);c.x=q.x;c.z=q.z;
      }
      if(interior)continue;
      if(c.occupied&&!p.active){u.foot=true;p.active=true;p.x=c.x+2;p.z=c.z}
      const d=Math.hypot((u.foot?p.x:c.x)-x,(u.foot?p.z:c.z)-z);
      if(d<92&&!this.grid.occluded(x,z,u.foot?p.x:c.x,u.foot?p.z:c.z))seen=true;
      if(!u.foot&&!riding&&d<12){u.foot=true;p.active=true;p.x=c.x+1.55;p.z=c.z;c.speed=0;c.vx=c.vz=0}
      if(u.foot){
        if(d>28&&riding&&!c.occupied){p.active=false;u.foot=false;continue}
        p.yaw+=angleDelta(p.yaw,Math.atan2(x-p.x,z-p.z))*dt*9;const sp=d>1?4.8:0,pq=this.grid.resolve(p.x+Math.sin(p.yaw)*dt*sp,p.z+Math.cos(p.yaw)*dt*sp,.32);p.x=pq.x;p.z=pq.z;p.animate(dt,sp);
      }else if(!c.occupied){
        const shift=i===1?2.5:i===2?-2.5:0,lead=i?Math.min(8,Math.abs(speed)*.45):0;
        c.steerTo(x+Math.sin(yaw)*lead+Math.cos(yaw)*shift,z+Math.cos(yaw)*lead-Math.sin(yaw)*shift,Math.min(36,Math.abs(speed)+4.5+d*.18),dt);c.collide(this.grid);
      }
      if(d<(riding?4.1:2.2)&&Math.abs(speed)<3.7)near=true;
    }
    this.arrest=near?this.arrest+dt:Math.max(0,this.arrest-dt*2);
    this.clearTime=seen?0:this.clearTime+dt;
    if(this.clearTime>10){this.set(this.stars-1)}
    return this.arrest>3.6;
  }
}
