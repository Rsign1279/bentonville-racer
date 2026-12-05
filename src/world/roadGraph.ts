import {edges,nodes,type Point} from './mapData';
import {registeredCenterline} from './osmGraft';
import {Rng} from '../core/rng';
import {clamp} from '../core/time';
export interface Lane {x:number;z:number;dx:number;dz:number;len:number;width:number;limit:number;from:string;to:string;end:Lane[];through:Lane[];routable:boolean;reverse:Lane;highway:boolean;line:Point[]|null;}
export function lanePose(lane:Lane,s:number,side:number){
  const {x,z,dx,dz,line}=lane;
  if(line&&line.length>2)for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],t0=(a.x-x)*dx+(a.z-z)*dz,t1=(b.x-x)*dx+(b.z-z)*dz;
    if((s<=t1||i===line.length-1)&&t1>t0){
      const sx=b.x-a.x,sz=b.z-a.z,d=Math.hypot(sx,sz),u=clamp((s-t0)/(t1-t0),0,1);
      return {x:a.x+sx*u-sz/d*side,z:a.z+sz*u+sx/d*side,yaw:Math.atan2(sx,sz)};
    }
  }
  return {x:x+dx*s-dz*side,z:z+dz*s+dx*side,yaw:Math.atan2(dx,dz)};
}
export class RoadGraph {
  lanes:Lane[]=[];private near={lane:null as unknown as Lane,s:0};
  terminalNodes:string[]=[];
  constructor(){const byId=new Map(nodes.map(n=>[n.id,n])),out=new Map<string,Lane[]>();
    for(const e of edges){if(e.kind==='trail')continue;const a=byId.get(e.a),b=byId.get(e.b);if(!a||!b)continue;
      const len=Math.hypot(b.x-a.x,b.z-a.z);if(len<.01)continue;
      const line=e.kind==='street'?registeredCenterline(e.a,e.b):null;
      const forward={x:a.x,z:a.z,from:a.id,to:b.id,len,width:e.width,limit:e.speed,dx:(b.x-a.x)/len,dz:(b.z-a.z)/len,highway:e.kind==='highway',line} as Lane;
      const reverse={...forward,x:b.x,z:b.z,from:b.id,to:a.id,dx:-forward.dx,dz:-forward.dz,line:line?.slice().reverse()??null} as Lane;
      forward.reverse=reverse;reverse.reverse=forward;for(const lane of [forward,reverse]){this.lanes.push(lane);let l=out.get(lane.from);if(!l)out.set(lane.from,l=[]);l.push(lane)}
    }
    const degree=new Map<string,number>();
    for(const [id,roads] of out){degree.set(id,roads.length);if(roads.length===1)this.terminalNodes.push(id)}
    const prune=this.terminalNodes.slice();
    for(let i=0;i<prune.length;i++){
      const node=prune[i];degree.set(node,0);
      for(const l of out.get(node)!){
        const d=degree.get(l.to)!;
        if(d>0){degree.set(l.to,d-1);if(d===2)prune.push(l.to)}
      }
    }
    for(const l of this.lanes){
      l.end=out.get(l.to)!;
      l.routable=degree.get(l.from)!>=2&&degree.get(l.to)!>=2;
    }
    for(const l of this.lanes)l.through=l.end.filter(n=>n.routable);
  }
  next(l:Lane,r:Rng,traffic=false){const candidates=traffic?l.through:l.end;if(candidates.length===1)return candidates[0];const offset=r.int(candidates.length);for(let i=0;i<candidates.length;i++){const n=candidates[(i+offset)%candidates.length];if(n!==l.reverse)return n}return l.reverse}
  nearest(x:number,z:number,rng:Rng,ped=false){
    let best=Infinity;for(let i=0;i<this.lanes.length;i+=2){const a=this.lanes[i];if(ped?a.highway:!a.routable)continue;
      const s=clamp((x-a.x)*a.dx+(z-a.z)*a.dz,0,a.len),d=(a.x+s*a.dx-x)**2+(a.z+s*a.dz-z)**2;
      if(d<best){best=d;this.near.s=s;this.near.lane=a}
    }
    if(rng.next()>.5){this.near.lane=this.near.lane.reverse;this.near.s=this.near.lane.len-this.near.s}
    return this.near;
  }
}
