import {RoadGraph} from '../world/roadGraph';
import {Traffic} from './traffic';

export function auditTraffic(graph:RoadGraph){
  const areas=[{name:'Square',x:7,z:33},{name:'Museum approach',x:429,z:-630},{name:'East intersections',x:375,z:36},{name:'I-49 interchange',x:-1540,z:680}];
  const seconds=180, sampleSeconds=.25, minCluster=3, maxSeconds=10;
  const cases=areas.map(({name,x,z})=>{
    const traffic=new Traffic(graph);traffic.reset(x,z);
    const samples=traffic.cars.map(v=>({v,x:v.x,z:v.z,id:v.id,stationary:0}));
    let worstSeconds=0,violationAt:number|null=null,terminalRouting=0,smallestPool=Infinity;
    let longestCluster:{t:number;ids:number[];x:number;z:number}|null=null;
    for(let step=1;step<=seconds*60;step++){
      traffic.update(1/60,x,z,step/60);
      if(step%15)continue;
      terminalRouting+=traffic.terminalTraffic();
      smallestPool=Math.min(smallestPool,traffic.cars.filter(c=>c.active&&c.traffic).length);
      const stopped=samples.filter(s=>{
        const v=s.v,slow=v.active&&v.traffic&&Math.hypot(v.x-s.x,v.z-s.z)<.085;
        s.x=v.x;s.z=v.z;s.stationary=slow?s.stationary+sampleSeconds:0;return slow;
      });
      const seen=new Set<number>();
      for(const s of stopped){
        if(seen.has(s.id))continue;
        seen.add(s.id);const cluster=[s];
        for(let i=0;i<cluster.length;i++)for(const other of stopped){
          if(!seen.has(other.id)&&Math.hypot(cluster[i].x-other.x,cluster[i].z-other.z)<8){
            seen.add(other.id);cluster.push(other);
          }
        }
        if(cluster.length<minCluster)continue;
        cluster.sort((a,b)=>b.stationary-a.stationary);
        const duration=cluster[minCluster-1].stationary;
        if(duration>worstSeconds){worstSeconds=duration;longestCluster={t:step/60,ids:cluster.map(c=>c.id),x:s.x,z:s.z}}
        if(duration>maxSeconds&&violationAt===null)violationAt=step/60;
      }
    }
    return {name,smallestPool,worstSeconds,violationAt,terminalRouting,longestCluster};
  });
  return {seconds,sampleSeconds,minCluster,maxSeconds,terminalNodes:graph.terminalNodes,excludedEdges:graph.lanes.filter(l=>!l.routable).length/2,throughHighwayEdges:graph.lanes.filter(l=>l.routable&&l.highway).length/2,cases};
}
