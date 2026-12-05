import {RoadGraph,Lane} from '../world/roadGraph';
import {Ped} from '../entities/ped';
import {Rng} from '../core/rng';
import {clamp,angleDelta} from '../core/time';
export class Peds {
  list:Ped[]=[];private rng=new Rng(86);
  private routes:{l:Lane,s:number,cross:number,side:number}[]=[];
  constructor(private graph:RoadGraph){for(let i=0;i<14;i++){this.list.push(new Ped(i));this.routes.push({l:graph.lanes[0],s:0,cross:0,side:1})}this.reset(7,33)}
  reset(x:number,z:number){this.rng=new Rng(86);for(let i=0;i<this.list.length;i++){this.list[i].stride=this.list[i].pace=0;this.spawn(i,x,z)}}
  private spawn(i:number,x:number,z:number){const a=this.routes[i],p=this.list[i],ang=this.rng.next()*Math.PI*2,dist=15+this.rng.next()*100,n=this.graph.nearest(x+Math.sin(ang)*dist,z+Math.cos(ang)*dist,this.rng,true);
    a.l=n.lane;a.s=clamp(n.s,2,Math.max(2,n.lane.len-2));a.cross=0;a.side=1;p.stun=0;const l=a.l,w=l.width*.5+1.6;p.x=l.x+l.dx*a.s-l.dz*w;p.z=l.z+l.dz*a.s+l.dx*w;p.yaw=Math.atan2(l.dx,l.dz);
  }
  update(dt:number,x:number,z:number,time:number){for(let i=0;i<this.list.length;i++){const p=this.list[i],a=this.routes[i];
    if(Math.hypot(p.x-x,p.z-z)>170){this.spawn(i,x,z);continue}
    if(p.stun>0){p.stun-=dt;p.animate(dt,0);continue}
    const speed=1.05+(i%5)*.16;let l=a.l;
    if(a.cross!==0){
      if(Math.floor(time/8)%2===(Math.abs(l.dz)>Math.abs(l.dx)?0:1)){p.animate(dt,0);continue}
      a.side+=a.cross*dt*speed*2/(l.width+3.2);if(Math.abs(a.side)>=1){a.side=Math.sign(a.side);a.cross=0;a.s+=.3}
    }else{
      a.s+=dt*speed;const stop=l.len-l.width*.6;
      if(i%3===0&&a.s>=stop&&a.s<stop+dt*speed&&l.end.length>=3){a.cross=-Math.sign(a.side)}
      if(a.s>=l.len){a.s-=l.len;let choice=this.graph.next(l,this.rng);if(choice.highway)choice=l.reverse;a.l=l=choice}
    }
    const w=(l.width*.5+1.45)*a.side,tx=l.x+l.dx*a.s-l.dz*w,tz=l.z+l.dz*a.s+l.dx*w,dx=tx-p.x,dz=tz-p.z,len=Math.hypot(dx,dz),mv=Math.min(len,dt*speed*1.1);
    if(len>.001){p.x+=dx/len*mv;p.z+=dz/len*mv;p.yaw+=angleDelta(p.yaw,Math.atan2(dx,dz))*Math.min(1,dt*8)}
    p.animate(dt,mv/dt);
  }}
}
