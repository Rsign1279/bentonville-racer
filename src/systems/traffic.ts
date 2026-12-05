import {Vehicle,paints,types} from '../entities/vehicle';
import {Lane,RoadGraph,lanePose} from '../world/roadGraph';
import {Rng} from '../core/rng';
import {clamp,angleDelta} from '../core/time';
export class Traffic {
  cars:Vehicle[]=[];private agents:{lane:Lane,s:number,car:Vehicle}[]=[];private rng=new Rng(391);
  constructor(public graph:RoadGraph){
    for(let i=0;i<24;i++)this.cars.push(new Vehicle(i));
    for(let i=0;i<12;i++)this.agents.push({lane:graph.lanes[0],s:0,car:this.cars[i]});
    this.reset(7,33);
  }
  reset(x:number,z:number){this.rng=new Rng(391);for(const c of this.cars){c.active=c.occupied=false}for(let i=0;i<this.agents.length;i++)this.spawn(i,x,z);
    this.cars[12].place('Courier',2,33,-Math.PI/2).color=paints[1];this.cars[13].place('Bike',10,27,-Math.PI/2);
  }
  offer(kind:string,x:number,z:number,yaw:number){let c=this.cars[14];for(let i=14;i<20;i++){const a=this.cars[i];if(!a.active){c=a;break}if(!a.occupied&&(c.occupied||Math.hypot(a.x-x,a.z-z)>Math.hypot(c.x-x,c.z-z)))c=a}
    c.place(kind,x,z,yaw).color=paints[this.rng.int(paints.length)];return c;
  }
  private spawn(i:number,x:number,z:number){const a=this.agents[i],ang=this.rng.next()*Math.PI*2,dist=42+this.rng.next()*110,p=this.graph.nearest(x+Math.sin(ang)*dist,z+Math.cos(ang)*dist,this.rng);
    a.lane=p.lane;a.s=clamp(p.s,4,Math.max(4,p.lane.len-4));const l=a.lane,c=a.car;
    const p0=lanePose(l,a.s,l.width*.23);
    c.place(types[this.rng.int(4)],p0.x,p0.z,p0.yaw).color=paints[this.rng.int(paints.length)];
    c.traffic=true;c.speed=l.limit*.52;
  }
  stage(i:number,l:Lane,s:number){
    const a=this.agents[i],c=a.car;a.lane=l;a.s=s;
    const p=lanePose(l,s,l.width*.23);
    c.place(types[i%types.length],p.x,p.z,p.yaw).color=paints[i%paints.length];
    c.traffic=true;c.speed=l.limit*.48;
  }
  terminalTraffic(){return this.agents.filter(a=>a.car.active&&a.car.traffic&&!a.lane.routable).length}
  update(dt:number,x:number,z:number,t:number){
    for(let i=0;i<this.agents.length;i++){const a=this.agents[i],c=a.car;if(c.occupied)continue;
      if(!c.active||Math.hypot(c.x-x,c.z-z)>260){this.spawn(i,x,z);continue}
      if(!c.traffic)continue;
      let l=a.lane;let target=Math.min(33,l.limit)*(.66+(i%4)*.07);
      const ns=Math.abs(l.dz)>Math.abs(l.dx),red=l.end.length>=3&&!l.highway&&(Math.floor(t/8)%2===0)!==ns;
      if(red){target=Math.min(target,Math.sqrt(Math.max(0,l.len-a.s-l.width*.59)*7))}
      for(let j=0;j<this.cars.length;j++){const other=this.cars[j];if(c===other||!other.active)continue;const dx=other.x-c.x,dz=other.z-c.z,ahead=dx*l.dx+dz*l.dz;
        if(other.traffic&&this.agents[j]?.lane!==l)continue;
        if(ahead>0&&ahead<22&&Math.abs(dx*l.dz-dz*l.dx)<2.35)target=Math.min(target,Math.max(0,(ahead-5.3)*.84))}
      c.speed+=clamp(target-c.speed,-12*dt,3.8*dt);a.s+=c.speed*dt;
      if(a.s>=l.len){a.s-=l.len;l=a.lane=this.graph.next(l,this.rng,true)}
      const {x:nx,z:nz}=lanePose(l,a.s,l.width*.23);
      const ex=nx-c.x,ez=nz-c.z,len=Math.hypot(ex,ez),move=Math.min(len,c.speed*dt*1.3);
      if(len>.001){c.vx=ex/len*c.speed;c.vz=ez/len*c.speed;c.x+=ex/len*move;c.z+=ez/len*move;c.yaw+=angleDelta(c.yaw,Math.atan2(ex,ez))*Math.min(1,dt*6)}
      c.odometer+=move;
    }
  }
  closest(x:number,z:number,range=5.2){let best:Vehicle|null=null;for(const c of this.cars){if(!c.active||c.occupied)continue;const d=Math.hypot(c.x-x,c.z-z);if(d<range){range=d;best=c}}return best}
}
