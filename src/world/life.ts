import * as T from 'three';
import {groundHeight} from './layout';

const box=new T.BoxGeometry(),head=new T.SphereGeometry(.116,8,6),shoe=new T.MeshLambertMaterial({color:0x282a2b});
const trousers=new T.MeshStandardMaterial({color:0x3c464d,roughness:.95}),trim=new T.MeshStandardMaterial({color:0x253335,roughness:.26,metalness:.25});
const cloth=[0xa24a37,0x879876,0x4b626d,0x7e6663,0xaaa08a,0x4e5b58],skin=[0xb17856,0xe1b095,0x6c4436];
function mesh(parent:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,g:T.BufferGeometry=box){
  const o=new T.Mesh(g,m);o.position.set(x,y,z);o.scale.set(w,h,d);parent.add(o);o.castShadow=true;return o;
}
const walkways=[[[-24,-20],[-23,14],[18,14],[21,-22],[-24,-20]],[[-41,17],[-42,-28],[-39,-29],[-38,17],[-41,17]],[[-20,26],[22,26],[23,24],[-20,24],[-20,26]]];
const lanes=[[[-148,31],[-117,31],[-43,31],[-35,31],[32,32],[88,33],[139,33]],[[139,29],[90,29],[40,28],[-34,27],[-108,27],[-153,26]],[[130,-37],[76,-37],[35,-37],[-30,-37],[-82,-38],[-149,-38]]];
function path(points:number[][]){
  const marks=[0];for(let j=1;j<points.length;j++)marks.push(marks[j-1]+Math.hypot(points[j][0]-points[j-1][0],points[j][1]-points[j-1][1]));
  return {points,marks,total:marks.at(-1)!};
}
const walk=walkways.map(path),road=lanes.map(path);
type Route=ReturnType<typeof path>;
function at(route:Route,distance:number,node:T.Object3D){
  let i=1;while(i<route.marks.length-1&&route.marks[i]<distance)i++;
  const a=route.points[i-1],b=route.points[i],t=(distance-route.marks[i-1])/(route.marks[i]-route.marks[i-1]);
  const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
  node.position.set(x,groundHeight(x,z),z);node.rotation.y=Math.atan2(b[0]-a[0],b[1]-a[1]);
}
export class StreetLife{
  private walkers:{body:T.Group;arms:T.Group[];legs:T.Group[];spine:T.Group;route:Route;distance:number;pace:number;phase:number}[]=[];
  private drivers:{body:T.Group;route:Route;distance:number;speed:number}[]=[];
  private readonly puff:T.Points;
  private positions=new Float32Array(64*3);
  private opacity=new Float32Array(64);
  private ages=new Float32Array(64).fill(1);
  private next=0;
  private lastPuff=0;
  private time=0;
  constructor(scene:T.Scene){
    for(let i=0;i<6;i++){
      const body=new T.Group(),spine=new T.Group(),arms:T.Group[]=[],legs:T.Group[]=[];
      const jacket=new T.MeshStandardMaterial({color:cloth[i],roughness:.92}),face=new T.MeshLambertMaterial({color:skin[i%skin.length]});
      body.add(spine);mesh(spine,jacket,0,1.23,0,.31,.51,.20);
      mesh(spine,face,0,1.58,.01,1,1.14,1,head);mesh(spine,trousers,0,.94,0,.30,.14,.19);
      for(const s of [-1,1]){
        const a=new T.Group(),l=new T.Group();a.position.set(.203*s,1.42,0);l.position.set(.081*s,.89,0);
        body.add(a,l);mesh(a,jacket,0,-.185,0,.105,.35,.105);
        mesh(a,face,0,-.40,0,.081,.112,.086);mesh(l,trousers,0,-.375,0,.127,.74,.13);mesh(l,shoe,0,-.79,.037,.132,.10,.21);
        arms.push(a);legs.push(l);
      }
      body.scale.setScalar(.91+(i%4)*.052);scene.add(body);
      const route=walk[i%walk.length],distance=(i*.287%1)*route.total;at(route,distance,body);
      this.walkers.push({body,spine,arms,legs,route,distance,pace:.86+i%3*.18,phase:i*1.65});
    }
    for(let i=0;i<4;i++){
      const body=new T.Group(),route=road[i%road.length],distance=(.23+i*.193)*route.total;
      const paint=new T.MeshStandardMaterial({color:[0x586068,0xb1a28f,0x525c5a,0x674541][i],roughness:.39,metalness:.26});
      mesh(body,paint,0,.55,0,1.73,.64,4.15);mesh(body,trim,0,1.04,-.1,1.41,.45,2.22);
      mesh(body,paint,0,1.28,-.12,1.37,.11,1.63);
      for(const x of [-.76,.76])for(const z of [-1.27,1.27])mesh(body,shoe,x,.25,z,.24,.55,.55);
      scene.add(body);at(route,distance,body);this.drivers.push({body,route,distance,speed:5.4+i*.6});
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(this.positions,3));g.setAttribute('aOpacity',new T.BufferAttribute(this.opacity,1));
    const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uDust:{value:0}},vertexShader:`attribute float aOpacity;varying float vA;
      void main(){vA=aOpacity;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(105.0/max(1.0,-p.z),3.0,48.0);}`,
    fragmentShader:`uniform float uDust;varying float vA;void main(){vec2 p=gl_PointCoord*2.-1.;float a=exp(-dot(p,p)*4.)*vA;
      gl_FragColor=vec4(mix(vec3(.74,.78,.80),vec3(.60,.49,.34),uDust),a);}`});
    this.puff=new T.Points(g,material);this.puff.frustumCulled=false;scene.add(this.puff);
  }
  update(dt:number,x:number,z:number,speed:number,slip:number,fx:number,fz:number,open:boolean,quality:string,wet:number){
    this.time+=dt;
    for(const p of this.walkers){
      const stride=Math.sin(this.time*p.pace*5.6+p.phase),pause=Math.sin(this.time*.22+p.phase)>.87,walk=pause?0:stride;
      if(!pause)p.distance=(p.distance+dt*p.pace)%p.route.total;
      at(p.route,p.distance,p.body);
      p.spine.position.y=Math.abs(walk)*.025;
      p.legs[0].rotation.x=walk*.36;p.legs[1].rotation.x=-walk*.36;
      p.arms[0].rotation.x=-walk*.24;p.arms[1].rotation.x=walk*.24;
      p.body.visible=Math.hypot(p.body.position.x-x,p.body.position.z-z)<155;
    }
    for(const d of this.drivers){
      const p=d.body.position,dist=Math.hypot(p.x-x,p.z-z),a=d.body.rotation.y;
      if(dist>10||(x-p.x)*Math.sin(a)+(z-p.z)*Math.cos(a)<-.1)d.distance=(d.distance+dt*d.speed)%d.route.total;
      at(d.route,d.distance,d.body);d.body.visible=open&&dist>3.9&&dist<190&&d.distance>5&&d.distance<d.route.total-5;
    }
    const dust=!road.some(r=>r.points.some(([a,b],i)=>{
      if(!i)return false;const [c,d]=r.points[i-1],ux=a-c,uz=b-d,w=Math.min(1,Math.max(0,((x-c)*ux+(z-d)*uz)/(ux*ux+uz*uz)));
      return Math.hypot(x-c-w*ux,z-d-w*uz)<6;
    }))&&(Math.abs(x)<32&&Math.abs(z)<26);
    if(quality!=='performance'&&wet<.43&&speed>6&&(Math.abs(slip)>2.1||dust)&&this.time-this.lastPuff>.032){
      const i=this.next++%64,s=i%2?.72:-.72;this.lastPuff=this.time;
      this.positions.set([x-fx*1.4+fz*s,groundHeight(x,z)+.17,z-fz*1.4-fx*s],i*3);this.ages[i]=0;
      (this.puff.material as T.ShaderMaterial).uniforms.uDust.value=+dust;
    }
    for(let i=0;i<64;i++){
      this.ages[i]=Math.min(1,this.ages[i]+dt*.83);this.opacity[i]=.29*(1-this.ages[i]);
      this.positions[i*3+1]+=this.opacity[i]*dt*.85;
    }
    this.puff.geometry.attributes.position.needsUpdate=true;this.puff.geometry.attributes.aOpacity.needsUpdate=true;
  }
}
