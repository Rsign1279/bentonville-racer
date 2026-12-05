import * as T from 'three'
import { buildings, nodes, edges, trailCenterline, roadDistance, buildingNear, rand, type Footprint } from './mapData'
import { registeredCenterline } from './osmGraft'
import { Fabric, bench, lamp, tree, flowerbed } from './props'
import {showroomDepth} from './shopDepth'
import {OZARK_CANOPY_ANCHORS} from './remasterFoliage'

const tau=Math.PI*2, stone=0xc4b89d, trim=0xe0d4bb, iron=0x3c4746, dark=0x394942
const leaves=[0x67814c,0x7d9055,0x526e4b,0x89975d,0x829653,0x577b54,0x9b985a]
const bricks=[0xb0603f,0x8d432c,0xa9724f,0xb78368,0x895143,0xa36a52,0xc08c68]
const storefront=[0x365954,0x793f3a,0x455455,0x555b41,0x38545f,0x8d6550]
const shopNames=['CLAY & KILN','GROVE PROVISIONS','OAK STREET','NORTHWEST GOODS','SPRING PRESS','OZARK OUTFITTERS','MOSS & FERN','THE CORNER','BENTON BICYCLES','LOCAL COLOR','TRADING POST','WEST END']
const residential=[0xb4afa0,0xaaa68b,0xc3b9a1,0xacc1b1,0xb2b9ba,0xbba18e,0x8a9d95]
const roofs=[0x585c56,0x686b62,0x635951,0x5c6565]
type Obstacle={x:number;z:number;w:number;d:number}
const choose=<A>(a:A[],r:()=>number)=>a[Math.floor(r()*a.length)]
const yawOf=(face:Footprint['face'])=>face==='E'?Math.PI/2:face==='W'?-Math.PI/2:face==='N'?Math.PI:0
const nodeLookup=new Map(nodes.map(n=>[n.id,n]))

export class City{
  obstacles:Obstacle[]=[]
  private f:Fabric
  private random=rand(80303)
  private terrainColor=new T.Color(0x91a06c)
  private flatTerrain=new T.MeshBasicMaterial({color:this.terrainColor})
  private litTerrain=new T.MeshLambertMaterial({color:this.terrainColor})
  private terrain=new T.Mesh<T.PlaneGeometry,T.Material>(new T.PlaneGeometry(9400,9400),this.flatTerrain)
  constructor(scene:T.Scene){
    this.f=new Fabric(scene)
    const terrain=this.terrain
    terrain.rotation.x=-Math.PI/2;terrain.position.y=-.09;terrain.receiveShadow=true;terrain.name='Ozark grassland';scene.add(terrain)
    this.roads()
    for(const b of buildings){this.obstacles.push({x:b.x,z:b.z,w:b.w,d:b.d});this.building(b)}
    this.square();this.museum();this.districts();this.landscape()
    this.update(7,33,450,0,0,0)
  }
  shadows(enabled:boolean){this.terrain.material=enabled?this.litTerrain:this.flatTerrain;this.f.shadows(enabled)}
  update(x:number,z:number,reach:number,night:number,wet:number,time:number,camera?:T.Camera,groundLight?:T.Color){
    this.terrain.visible=reach>1
    if(groundLight)this.flatTerrain.color.copy(this.terrainColor).multiply(groundLight)
    this.f.stream(x,z,reach,camera);this.f.updateLight(night,wet,time,groundLight)
  }
  private roads(){
    const f=this.f, degree=new Map<string,number>(),widthAt=new Map<string,number>(),r=this.random
    for(const e of edges){
      const a=nodeLookup.get(e.a)!,b=nodeLookup.get(e.b)!,dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),yaw=Math.atan2(dx,dz),ex=dx/len,ez=dz/len
      const at=(t:number,side:number)=>[a.x+ex*t+ez*side,a.z+ez*t-ex*side]
      const trail=e.kind==='trail',hwy=e.kind==='highway',dirt=e.name.startsWith('Coler')
      if(!trail)for(const id of [e.a,e.b]){degree.set(id,(degree.get(id)??0)+1);widthAt.set(id,Math.max(widthAt.get(id)??0,e.width))}
      const detour=trailCenterline(e),line=(e.kind==='street'?registeredCenterline(e.a,e.b):detour)??[a,b]
      for(let j=1;j<line.length;j++){
        const p=line[j-1],q=line[j],sx=q.x-p.x,sz=q.z-p.z,span=Math.hypot(sx,sz)
        if(span<.05)continue;
        const heading=Math.atan2(sx,sz),count=Math.ceil(span/92),part=span/count
        for(let i=0;i<count;i++){
          const t=(i+.5)/count,x=p.x+sx*t,z=p.z+sz*t,downtown=Math.abs(x)<248&&Math.abs(z)<245
          const y=trail?.024:hwy?.049:.036,paving=downtown&&!detour?4.25:!hwy&&!trail?1.7:0
          if(paving)f.box(x,.005,z,e.width+2*paving,.105,part+.06,downtown?0xcabca5:0xb6b5a3,'paving',heading)
          f.box(x,y,z,e.width,.054,part+.035,trail?(dirt?0xb39670:0x8b9586):hwy?0x53565a:0x616160,trail?'paint':'road',heading)
          if(!trail&&!hwy&&downtown)for(const s of [-1,1]){
            const offset=s*(e.width/2+.12)
            f.box(x+sz/span*offset,.086,z-sx/span*offset,.24,.14,Math.max(.02,part-.10),0xe0d7c3,'paint',heading)
          }
          if(line.length>2&&(e.width>=11||downtown))for(const side of [-.13,.13]){
            if(!trail&&part>1)f.box(x+sz/span*side,.084,z-sx/span*side,.11,.014,part-.1,0xc3a367,'paint',heading)
          }
        }
        if(detour)for(let s=2;s<span-1;s+=4.5){
          f.box(p.x+sx*s/span,.17,p.z+sz*s/span,.18,.016,1.45,0x6cb38e,'paint',heading)
        }
      }
      if(!trail){
        if(line.length===2&&(e.width>=11||Math.abs(a.x)<370&&Math.abs(a.z)<370)){
          for(const side of [-.13,.13]){
            const n=Math.ceil((len-16)/88);for(let j=0;j<n;j++){const [x,z]=at(8+(len-16)*(j+.5)/n,side);f.box(x,.084,z,.11,.014,(len-16)/n+.01,0xc3a367,'paint',yaw)}
          }
        }
        if(e.width>=17)for(let t=13;t<len-9;t+=12)for(const side of [-1,1]){const [x,z]=at(t,side*e.width*.25);f.box(x,.09,z,.14,.015,4.6,0xd9d6bd,'paint',yaw)}
        if(hwy){
          for(let t=10;t<len-8;t+=30){const [x,z]=at(t,0);f.box(x,.51,z,.85,.96,28,0xb9b5a3,'paint',yaw)}
        }else if(e.name==='Central Avenue'||e.name==='Main Street'||e.name==='Walton Blvd / US-71B'){
          for(let t=20;t<len-12;t+=32){const [x,z]=at(t,(e.width/2+1.3)*(Math.floor(t/32)%2?1:-1));if(Math.abs(x)<250&&Math.abs(z)<240&&Math.abs(x)+Math.abs(z)>43)lamp(f,x,z,5.0)}
        }
      } else if(!dirt&&!detour)for(let t=5;t<len-3;t+=14){const [x,z]=at(t,0);f.box(x,.061,z,.075,.014,2.25,0xe3c57f,'paint',yaw)}
    }
    for(const n of nodes){
      const x=n.x,z=n.z,w=widthAt.get(n.id)??0,deg=degree.get(n.id)??0
      if(deg<2||w>19)continue
      f.box(x,.069,z,w+.04,.026,w+.04,0x616160,'road')
      if(deg<3||Math.abs(x)>425||Math.abs(z)>420)continue
      f.tier='mid'
      const downtown=Math.abs(x)<180&&Math.abs(z)<168
      if(downtown||w>=12)for(const dir of [-1,1])for(let i=-3;i<=3;i++){
        f.box(x+i*.98,.101,z+dir*(w/2+1.65),.47,.012,2.1,0xe3dcc7)
        f.box(x+dir*(w/2+1.65),.102,z+i*.98,2.1,.012,.47,0xe3dcc7)
      }
      if(!downtown&&r()>.4){f.tier='items';continue}
      for(const s of [-1,1]){
        const X=x+s*(w/2+1.05),Z=z+s*(w/2+1.05)
        f.post(X,2.25,Z,.20,4.5,iron)
        f.bar(X,4.2,Z,X-s*2.65,4.2,Z,.13,iron)
        f.box(X-s*2.65,3.90,Z,.45,1.06,.37,0x333831)
        const zn=Z+s*.20
        f.shape('ball',X-s*2.65,4.18,zn,.24,.24,.12,0xffffff,'redNS')
        f.shape('ball',X-s*2.65,3.66,zn,.24,.24,.12,0xffffff,'greenNS')
        f.box(X,3.9,Z-s*.6,.37,1.06,.45,0x343b36)
        const xn=X+s*.20
        f.shape('ball',xn,4.18,Z-s*.6,.12,.24,.24,0xffffff,'redEW')
        f.shape('ball',xn,3.66,Z-s*.6,.12,.24,.24,0xffffff,'greenEW')
        if(downtown&&s===1){f.plaque(X,3.0,Z+.13,2.9,.43,0,z===36?'CENTRAL AVE':x===36?'MAIN ST':'DOWNTOWN','#315851','#f2e7cc',false)}
      }
      f.tier='items'
    }
  }
  private building(b:Footprint){
    const f=this.f,r=rand((b.x*2438+b.z*3671)|0),{x,z,w,d,h,style}=b,yaw=yawOf(b.face)
    const c=Math.cos(yaw),s=Math.sin(yaw),W=Math.abs(c)>.5?w:d,D=Math.abs(c)>.5?d:w
    const point=(u:number,n:number)=>[x+u*c+n*s,z-u*s+n*c]
    const box=(u:number,y:number,n:number,ww:number,hh:number,dd:number,color:number,mat:Parameters<Fabric['box']>[7]='paint')=>{const [a,b]=point(u,n);f.box(a,y,b,ww,hh,dd,color,mat,yaw)}
    const sign=(u:number,y:number,n:number,ww:number,hh:number,text:string,bg?:string,fg?:string,serif=true)=>{const [a,b]=point(u,n);f.plaque(a,y,b,ww,hh,yaw,text,bg,fg,serif)}
    const front=D/2
    const bank=choose(storefront,r),wall=choose(bricks,r),roof=choose(roofs,r)
    if(style==='house'){
      f.box(x,h/2,z,w,h,d,choose(residential,r));const along=w>d?Math.PI/2:0
      f.shape('roof',x,h+.99,z,Math.min(w,d)+1.1,2.7,Math.max(w,d)+1.0,roof,'paint',along)
      f.detail=true
      box(-W*.29,h*.55,front+.04,W*.16,1.45,.11,0x5b7271,'glass')
      box(W*.31,h*.56,front+.04,W*.15,1.36,.11,0xdac297,'window')
      box(.3,1.08,front+.04,1.15,2.15,.13,bank)
      box(0,2.64,front+.85,4.2,.24,2.15,roof);box(0,.16,front+.85,4.2,.28,2.15,stone)
      for(const u of [-1.75,1.75])box(u,1.37,front+1.75,.16,2.55,.16,trim)
      box(-W*.23,h+1.37,0,1.12,2.2,1.23,0xa47f6d,'brick')
      f.detail=false
      return
    }
    if(style==='court'){
      const buff=0xc8bda4,terra=0xddd6c6,limestone=0xc9c2ae,center=-1.4,half=14.7,porch=3.35;
      box(0,7.4,-porch/2,W,14.8,D-porch,buff,'stone')
      for(const side of [-1,1]){
        const width=(W/2-half)-side*center,u=side*(W/2-width/2)
        box(u,7.4,front-porch/2,width,14.8,porch, buff,'stone')
        for(const y of [4.2,7.95,11.72])box(u,y,front+.03,2.0,2.08,.15,0x4a5757,'glass')
      }
      box(center,10.58,front-.24,29.4,8.5,.48,buff,'stone')
      box(center,1.22,front-1.62,29.4,2.44,3.25,limestone,'stone')
      for(let step=0;step<14;step++){
        const y=(step+1)*2.44/14,d=(14-step)*.256
        box(center,y/2,front+d/2,23.4,y,d,limestone,'stone')
      }
      for(let c=0;c<6;c++){
        const u=center-half+c*5.88,[X,Z]=point(u,front+.18);
        box(u,4.25,front-.20,.71,3.62,.83,terra,'stone')
        f.post(X,10.27,Z,.71,7.87,terra,'stone')
        box(u,6.53,front+.18,1.04,.34,1.02,terra,'stone')
        box(u,14.18,front+.16,1.07,.47,1.04,terra,'stone')
      }
      for(let i=0;i<5;i++){
        const u=center+(i-2)*5.88,r=1.8;
        box(u,3.99,front-porch+.06,3.41,2.87,.09,0x344746,'glass')
        for(let j=0;j<12;j++){
          const a=Math.PI*j/12,b=Math.PI*(j+1)/12,ah=5.08+r*Math.sin(a),bh=5.08+r*Math.sin(b)
          const [ax,az]=point(u+r*Math.cos(a),front+.06),[bx,bz]=point(u+r*Math.cos(b),front+.06)
          f.bar(ax,ah,az,bx,bh,bz,.27,terra,'stone','box',.38)
        }
        box(u,6.93,front-.05,.39,.48,.51,terra,'stone')
        for(const y of [8.54,11.75]){
          box(u,y,front+.025,2.29,2.15,.095,0x425452,'glass')
          box(u,y-1.13,front+.10,2.55,.16,.24,terra,'stone')
          box(u,y+1.08,front+.10,2.61,.19,.24,terra,'stone')
          box(u,y,front+.10,.066,2.11,.079,terra,'stone')
        }
      }
      f.box(x,15.03,z,w+.6,.66,d+.66,terra,'stone');f.box(x,15.47,z,w+.84,.25,d+.85,terra,'stone');
      f.box(x,16.29,z,w,1.40,d,buff,'stone');f.box(x,17.05,z,w+.22,.30,d+.22,terra,'stone');
      for(let i=0;i<40;i++)box((i-19.5)*1.10,14.70,front+.31,.30,.24,.24,terra,'stone')
      sign(center,15.1,front+.47,23,.56,b.label!,'#ddd6c6','#4c463b',false)
      return
    }
    if(['campus','museum','factory','market','garage','gas','retail'].includes(style)){
      const industrial=style==='factory'||style==='market',glass=style==='campus'||style==='museum'
      const body=industrial?0xa96952:style==='garage'?0x777f73:glass?0xadac99:0xc4baa1
      f.box(x,h/2,z,w,h,d,body,industrial?'brick':'paint');f.box(x,h+.12,z,w+.75,.35,d+.75,glass?0x727f76:iron)
      const bays=Math.max(3,Math.round(W/(industrial?5:6)))
      for(let i=0;i<bays;i++){
        const a=W*((i+.5)/bays-.5),ww=W/bays*.81
        if(style==='garage'){
          box(a,2.19,front+.08,ww,4.15,.2,0x545f5d);for(let j=0;j<7;j++)box(a,.56+j*.50,front+.21,ww,.055,.045,0x8b9690)
        }else{
          box(a,h*.51,front+.06,ww,h*(glass?.68:.44),.18,glass?0x547677:0x536b6b,'glass')
          box(a,h*.51,front+.17,.13,h*(glass?.71:.45),.12,trim)
          box(a,h*.57,front+.19,ww,.13,.12,trim)
        }
      }
      if(b.label){box(0,h-.65,front+.20,Math.min(W-.8,28),1.23,.47,dark);sign(0,h-.66,front+.45,Math.min(W-1,27.8),1.1,b.label,industrial?'#98583f':'#314540','#f4e3b6',!glass)}
      if(style==='factory'){
        f.post(x+23,12,z+4,8.5,24,0xbdb9a7);f.post(x+23,24.25,z+4,8.85,.52,0xcec9b6)
        f.post(x+13,8,z+4,6.4,16,0xb2ac98);f.post(x-23,16,z-1,2.15,32,0x956d55)
        f.plaque(x+23,20.3,z+8.31,6,1.6,0,'MOMENTARY','#b8b5a1','#535a53',false)
      }
      if(style==='campus'||style==='market')box(0,3.8,front+1.55,W+.55,.24,3.95,industrial?0x7c8581:0x636f69)
      if(style==='gas'){box(0,3.55,front+4,W*.83,.52,6,0xbd7e55);for(const a of [-W*.27,W*.27]){box(a,1.5,front+4,.29,3,.29,trim);box(a,.65,front+4.3,.85,1.3,.56,0x787e71)}}
      return
    }
    const hero=Math.abs(x)<83&&Math.abs(z)<83
    const colored=style==='dime'?0xc7b396:style==='hotel'?0xab785b:wall,depth=showroomDepth(b)
    if(depth){
      box(0,(h+2.79)/2,0,W,h-2.79,D,colored,'brick')
      box(0,1.395,-depth/2,W,2.79,D-depth,colored,'brick')
      for(const side of [-1,1])box(side*(W/2-.16),1.395,front-depth/2,.32,2.79,depth,colored,'brick')
    }else f.box(x,h/2,z,w,h,d,colored,'brick')
    f.box(x,h+.09,z,w+.43,.33,d+.45,stone)
    f.tier='proxy'
    for(const height of depth?[h*.68]:[1.60,h*.68])box(0,height,front+.025,W-.95,1.55,.07,0x607877,'glass')
    f.tier='detail'
    f.box(x,h+.45,z,w+.72,.26,d+.71,trim)
    f.box(x,h+.59,z,w-.25,.1,d-.3,0x77776c)
    box(0,.17,front+.03,W,.31,.24,stone)
    box(0,3.13,front+.10,W-.38,.68,.35,style==='dime'?0xb73e32:bank)
    const splits=Math.max(3,Math.floor(W/4))
    const doorIndex=Math.floor(splits/2)
    for(let i=0;i<splits;i++){
      const u=W*((i+.5)/splits-.5),span=W/splits
      const entry=i===doorIndex
      if(entry)box(u,1.35,front+.045,1.53,2.65,.17,bank)
      if(!depth){
        const [X,Z]=point(u,front+.15)
        f.sash(X,entry?1.58:1.56,Z,entry?1.2:span*.84,entry?1.77:2.07,yaw,i%4===1,true)
        box(u-span*.48,1.58,front+.12,.21,3.06,.34,trim)
      }
    }
    const rows=Math.max(1,Math.floor((h-3.05)/2.8)),cols=Math.max(3,Math.floor(W/3.65))
    for(let row=0;row<rows;row++)for(let i=0;i<cols;i++){
      const u=W*((i+.5)/cols-.5),y=4.13+(h-4.22)*(row+.5)/rows,ww=Math.min(1.65,W/cols*.53),hh=Math.min(1.82,(h-3.7)/rows*.64)
      const light=(i+row+Math.floor(x))%3===0
      const [X,Z]=point(u,front+.055);f.sash(X,y,Z,ww+.29,hh+.24,yaw,light)
      if(hero)box(u,y-hh/2-.15,front+.12,ww+.5,.14,.25,trim)
    }
    const headline=b.label??choose(shopNames,r),bg=style==='dime'?'#b53530':style==='cafe'?'#35584e':style==='hotel'?'#43534b':'#444b43'
    box(0,3.58,front+.14,W-.38,.93,.48,bank)
    sign(0,3.60,front+.391,W-.72,.81,headline,bg,style==='dime'?'#fff0cd':'#f4dfb8')
    const awning=style==='cafe'||style==='dime'||hero&&style!=='hotel'||r()<.32
    if(awning){
      const stripe=style==='dime'?0xbc483c:style==='cafe'?0x557c69:bank,pieces=hero?Math.ceil(W/1.0):1
      for(let i=0;i<pieces;i++){
        const span=(W-.72)/pieces,u=(i+.5)*span-(W-.72)/2
        const [X,Z]=point(u,front+.79);f.shape('box',X,2.92,Z,span+.008,.13,1.63,i%2?0xe9d7b4:stripe,'paint',yaw,0,.17)
        box(u,2.67,front+1.58,span+.008,.3,.095,i%2?0xe9d7b4:stripe)
      }
    }
    if(hero){
      for(let i=0;i<Math.floor(W/.95);i++){box(-W/2+.5+i*.95,h-.27,front+.24,.32,.35,.37,stone)}
      box(0,h-.55,front+.04,W,.16,.27,trim)
      if(style==='hotel'){
        const [X,Z]=point(-W*.39,front+1.3)
        f.box(X,8.05,Z,1.2,7.9,.42,0x9a4d3c,'paint',yaw)
        for(let i=0;i<5;i++)sign(-W*.39,10.79-i*1.38,front+1.55,.98,1.16,'HOTEL'[i],'#974a39','#ffe6ae',false)
      }
      const [X,Z]=point(W*.34,front+1.83)
      if(style==='cafe'||style==='shop'){
        f.box(X,.61,Z,.64,1.2,.08,dark,'paint',yaw)
        f.plaque(X+s*.06,.66,Z+c*.06,.58,.32,yaw,style==='cafe'?'COFFEE':'OPEN','#364843','#e9d7ab')
      }
    }
    f.box(x+w*.23,h+.94,z-d*.21,2.15,.79,1.55,0x8e9489);f.tier='items'
  }
  private square(){
    const f=this.f
    f.box(1.9,.04,.4,60.8,.18,56.6,0xcabda5,'paving')
    f.box(44.05,.052,2,15.3,.14,51.2,0xb98868,'paving')
    for(const [x,z] of [[39.4,-19],[49.1,-4],[48.8,14]]){
      f.box(x,.26,z,1.43,.27,6.1,0x81725f,'paving')
      flowerbed(f,x,z,1.31,5.79);bench(f,x-1.2,z,Math.PI/2)
    }
    for(const x of [-16,16])for(const z of [-14.8,15.1]){
      f.box(x,.17,z,25.5,.12,23.6,0xb3ab90)
      f.box(x,.244,z,24.96,.075,23.05,0x879b64)
    }
    for(const x of [-24.7,26.0])for(const z of [-22.3,22.7]){
      const dx=x,dz=z-2;f.box(x/2,.287,(z+2)/2,3.37,.087,Math.hypot(dx,dz),0xae6e51,'paving',Math.atan2(dx,dz))
    }
    f.shape('circle',0,.30,2,15.6,.12,15.6,0xc2b49b,'paving')
    f.shape('circle',0,.37,2,15.13,.041,15.13,0xa66b51,'paving')
    f.shape('circle',0,.50,2,8.15,.50,8.15,trim)
    f.shape('circle',0,.70,2,7.45,.19,7.45,0x87bdad,'water')
    f.post(0,1.17,2,.94,1.18,stone);f.shape('taper',0,1.78,2,3.05,.46,3.05,trim,'paint',0,Math.PI)
    f.post(0,2.06,2,.52,.55,stone);f.shape('taper',0,2.45,2,1.7,.32,1.7,trim,'paint',0,Math.PI)
    for(let i=0;i<12;i++){
      const a=tau*i/12,c=Math.cos(a),s=Math.sin(a)
      for(let j=0;j<4;j++){const t=j/4,u=(j+1)/4;f.bar(c*(.45+t*2.37),2.50+1.08*t-2.65*t*t,2+s*(.45+t*2.37),c*(.45+u*2.37),2.50+1.08*u-2.65*u*u,2+s*(.45+u*2.37),.047,0xc9ebdc)}
    }
    this.obstacles.push({x:0,z:2,w:7.9,d:7.9})
    for(const {x,z,limb,species} of OZARK_CANOPY_ANCHORS)if(species!=='ornamental'){
      f.shape('taper',x,(limb+.52)/2,z,.91,limb+.52,.86,0x786553)
      f.shape('taper',x,.22,z,1.11,.45,1.05,0x756350)
      this.obstacles.push({x,z,w:.68,d:.68})
    }
    for(const [x,z] of [[-18,24],[17,25],[-18,-4],[18,-5]])flowerbed(f,x,z,6.2,1.55)
    for(const x of [-8.1,8.1])for(const z of [-1.3,6.3])bench(f,x,z,x<0?Math.PI/2:-Math.PI/2)
    for(const x of [-27.5,27.5])for(const z of [-25.5,25.5])lamp(f,x,z,5.9)
    for(const x of [-11.5,11.5])lamp(f,x,24.6,4.4)
    for(const z of [21.8,28]){
      for(const x of [-27.5,0,27.5]){f.post(x,3.15,z,.12,6.3,dark)}
      for(const first of [-27.5,0])for(let i=0;i<14;i++){
        const u=i/14,v=(i+1)/14,y=(t:number)=>6.22-4*.95*t*(1-t)
        f.bar(first+u*27.5,y(u),z,first+v*27.5,y(v),z,.035,0x444c44)
        f.shape('ball',first+u*27.5,y(u)-.1,z,.15,.19,.15,0xffdeb0,'lamp')
      }
    }
    f.box(8.5,.95,19,8.1,1.5,.7,0x968c78);f.plaque(8.5,1.00,19.36,7.7,1.02,0,'BENTONVILLE SQUARE','#4f6251','#f3e5bd')
    for(const [x,z,yaw] of [[-44,12,Math.PI/2],[14,45.1,Math.PI],[-7.5,45.1,Math.PI],[-42.4,-19,Math.PI/2],[45,15,-Math.PI/2]])bench(f,x,z,yaw)
    for(const [x,z] of [[-24,44.8],[.1,45.3],[25.9,45.1],[-44,24.6],[-44,-8.4],[44.2,-23]]){
      f.box(x,.48,z,1.25,.84,1.25,0x8a8577);tree(f,x,z,4.25,1.55,0x748852,.68,0,false)
    }
  }
  private museum(){
    const f=this.f,r=rand(9237)
    f.shape('circle',329,.035,-751,320,.18,223,0xb1a383)
    f.shape('circle',329,.147,-751,313,.12,217,0x58999e,'water')
    for(let i=0;i<235;i++){
      const theta=r()*tau,rr=Math.sqrt(r())*.97,x=329+Math.cos(theta)*150*rr,z=-751+Math.sin(theta)*103*rr
      f.box(x,.219,z,1+r()*9,.012,.09+r()*.27,choose([0x88bab4,0x8ebeb6,0x75a7a7],r))
    }
    const bridge=(x:number,z:number,len:number,width:number,yaw:number)=>{
      const c=Math.cos(yaw),s=Math.sin(yaw)
      const pos=(u:number,n:number)=>[x+u*c+n*s,z-u*s+n*c]
      const box=(u:number,y:number,n:number,w:number,h:number,d:number,col:number,mat:Parameters<Fabric['box']>[7]='paint')=>{const [X,Z]=pos(u,n);f.box(X,y,Z,w,h,d,col,mat,yaw)}
      const rib=(u:number,v:number,y:number,U:number,V:number,Y:number,w:number,color:number,depth=w)=>{
        const [ax,az]=pos(u,v),[bx,bz]=pos(U,V);f.bar(ax,y,az,bx,Y,bz,w,color,'paint','box',depth)
      }
      const top=(u:number,n:number)=>10.45+4.95*(1-(2*n/width)**2)+3.8*(2*u/len)**2
      box(0,.228,0,len+3,.012,width+8,0x50858a)
      box(0,2.85,0,len+1.8,1.16,width+.85,0xa9a48f)
      box(0,6.70,0,len,6.95,width,0x648f93,'glass')
      for(const end of [-1,1])for(let j=0;j<8;j++){
        const u=end*len/2,n=width*((j+.5)/8-.5),h=top(u,n)-3.25
        box(u,3.25+h/2,n,.55,h,width/8+.06,j%3===0?0x7c9997:0x547f83,'glass')
        box(u+end*.33,3.25+h/2,n-width/16,.28,h,.24,0xd4b38a)
      }
      for(const n of [-width/2-.18,width/2+.18]){
        box(0,4.1,n,len,.22,.26,0xb8aa89);box(0,7.52,n,len,.16,.24,0xb9b19a)
        for(let i=0;i<=20;i++){const u=len*(i/20-.5);box(u,6.86,n,.21,7.05,.31,0xc1b192)}
      }
      for(let i=0;i<=10;i++){
        const u=len*(i/10-.5)
        for(let j=0;j<8;j++){
          const n=width*((j/8)-.5),N=width*(((j+1)/8)-.5)
          const U=len*((Math.min(10,i+1)/10)-.5)
          rib(u,n*1.09,top(u,n),u,N*1.09,top(u,N),.54,0xd8b482,.56)
          if(i===10)continue
          const w=(U-u)+.10,d=(N-n)*1.10+.07,uu=(U+u)/2,nn=(N+n)/2
          const [X,Z]=pos(uu,nn*1.09),pitch=-Math.atan2(top(uu,N)-top(uu,n),(N-n)*1.09),roll=Math.atan2(top(U,nn)-top(u,nn),U-u)
          f.shape('box',X,top(uu,nn)-.27,Z,w,.32,d,choose([0xb68d66,0xbb9167,0xc69b70,0xb68b62,0xc29b78],r),'paint',yaw,roll,pitch)
        }
        for(const side of [-1,1]){
          const n=side*width*.52
          if(i<10){
            const hh=top(u+len*.05,width*.5)-3.25
            box(u+len*.05,3.25+hh/2,side*width*.501,len/10+.05,hh,.14,i%3?0x60868a:0x739598,'glass')
            box(u+len*.05,.242,n+side*2.5,len/10-.25,.012,1.1,0x5e8c8e)
          }
          rib(u,n,top(u,width/2)-.16,u,n+side*.35,3.30,.42,0xcbaa80)
          if(i<10){rib(u,n,10.80,u+len*.10,n,3.58,.25,0xc8a477)}
          if(i%3===0){const [X,Z]=pos(u,n*.77);f.post(X,1.34,Z,1.15,2.7,0x877f69)}
        }
      }
      const [X,Z]=pos(0,0);this.obstacles.push({x:X,z:Z,w:Math.abs(len*c)+Math.abs(width*s),d:Math.abs(len*s)+Math.abs(width*c)})
    }
    bridge(305,-762,117,26,.12)
    bridge(358,-703,120,24,-.26)
    const galleries=[[234,-756,34,30],[364,-788,45,30],[290,-716,30,29],[409,-691,31,26]]
    for(const [x,z,w,d] of galleries){
      f.shape('hill',x,.2,z,w*1.37,3.1,d*1.40,0x989b7b)
      f.box(x,4.2,z,w,6.35,d,0xb5ad95);f.box(x,7.45,z,w+2.15,.48,d+2.15,0x8a8c7b)
      f.box(x-w*.30,8.3,z,w*.29,1.45,d-.6,0x798885)
      f.box(x-w/2-.055,4.6,z,.20,3.95,d-3,0x718e8d,'glass')
      f.box(x,4.65,z+d/2+.065,w-2.2,3.8,.17,0x66888b,'glass')
      for(let u=-w/2+2;u<w/2;u+=4.2)f.box(x+u,4.58,z+d/2+.21,.26,4.23,.32,0xd1c4a8)
      for(let v=-d/2+1.75;v<d/2;v+=4.3)f.box(x-w/2-.22,4.56,z+v,.33,4.25,.25,0xc4b69c)
      f.box(x,4.22,z+d/2+.29,w-.8,.19,.24,0xc0b59c)
    }
    f.plaque(234,6.64,-740.79,22.5,1.12,0,'CRYSTAL BRIDGES','#645e51','#f1e3c9',false)
    for(const [x,z,rx,rz,peak] of [[226,-892,67,34,16],[311,-899,61,32,27],[395,-886,85,32,24],[463,-852,57,29,26],[494,-794,30,64,34],[506,-714,24,61,28]]){
      f.shape('hill',x,-1,z,rx*2,(peak+1)*2,rz*2,choose([0x708858,0x829263,0x7e946b],r))
      this.obstacles.push({x,z,w:rx*1.16,d:rz*1.14})
      for(let i=0;i<20;i++){
        const a=tau*r(),rr=Math.sqrt(r())*.95,X=x+Math.cos(a)*rx*rr,Z=z+Math.sin(a)*rz*rr,h=7+r()*5
        tree(f,X,Z,h,h*(.33+r()*.13),choose(leaves,r),r(),(peak+1)*Math.sqrt(1-rr*rr)-1.7)
      }
    }
    for(let i=0;i<27;i++){
      const a=tau*r(),X=329+Math.cos(a)*155,Z=-751+Math.sin(a)*107
      if(Z>-678&&X>380)continue
      f.shape('hill',X,.1,Z,10+r()*10,1.45+r(),7+r()*5,0x8b996b)
      for(let j=0;j<3;j++){const xx=X+(r()-.5)*7,zz=Z+(r()-.5)*4;f.shape('crown',xx,1.26,zz,2.5,1.95,2.8,choose(leaves,r))}
    }
    f.box(206,.72,-657,19.5,.35,3.8,0xb29e7d,'paint',-.35)
    for(let i=0;i<5;i++){const x=198+i*3.8,z=-662+i*1.36;f.post(x,1.22,z,.17,2.05,0x846e52);if(i<4)f.bar(x,2.13,z,x+3.8,2.13,z+1.36,.095,0x96866b)}
    f.box(429,.13,-641,49,.22,25,0xb8ad94,'paving')
    for(let j=0;j<7;j++){const X=403+j*8.5;f.post(X,1.15,-633,.27,2.2,iron);f.shape('ball',X,2.31,-633,.35,.23,.35,0xffe1ab,'lamp')}
    for(let i=0;i<4;i++){
      const x=189+i*13,z=-610+i*3.1
      for(let j=0;j<3;j++)f.shape('box',x+(j-1)*.92,1.6+Math.sin(j+1)*.7,z,.63,3.5+j*.65,1.13,0xac664d,'paint',i*.42,(j-1)*.37)
    }
    for(let i=0;i<52;i++){
      const a=i*tau/52,X=329+Math.cos(a)*(163+r()*8),Z=-751+Math.sin(a)*(116+r()*5)
      if(Z>-676&&X>321||roadDistance(X,Z)<2)continue
      f.shape('stone',X,.30,Z,1.5+r()*4,1+r()*1.3,1.7+r()*3,choose([0xb5af96,0x969680,0x9e927b],r),'paint',r()*tau)
    }
  }
  private districts(){
    const f=this.f,r=this.random
    f.box(109,.035,-130,71,.17,35,0xc4bda8,'paving')
    f.box(109,.15,-128,31,.12,20,0x8aa7a4)
    for(let j=0;j<4;j++)for(let i=0;i<7;i++){
      const x=98+i*3.55,z=-134+j*3.5
      f.post(x,.43,z,.12,.49,0xc3e0d5);f.shape('ball',x,.70,z,.16,.22,.16,0xdeece0)
    }
    for(let i=0;i<6;i++){bench(f,83+i*9,-114.5,Math.PI);tree(f,81+i*11,-145.5,7.5,3.7,leaves[i],.7)}
    f.plaque(110,2.8,-110,12,1.14,0,'LAWRENCE PLAZA');f.box(110,1.45,-110.18,12.2,3.1,.33,0x8e9b82)
    f.shape('circle',100,.055,-314,95,.17,102,0x87996a)
    for(let j=0;j<25;j++){
      const a=j*tau/25,b=(j+1)*tau/25
      f.bar(102+Math.cos(a)*32,.16,-316+Math.sin(a)*34,102+Math.cos(b)*32,.16,-316+Math.sin(b)*34,2.4,0xc5b99b,'paint','box',.09)
      if(j%4===0)flowerbed(f,102+Math.cos(a)*24,-316+Math.sin(a)*25,6.2,3.2)
    }
    for(const [x,z,w,d] of [[-556,374,130,17],[-553,298,43,17],[450,490,84,9]]){
      f.box(x,.025,z,w,.15,d,0x737471,'road')
      for(let j=0;j<w/3;j++)f.box(x-w/2+j*3,.124,z,.09,.016,d*.66,0xe3dcc8)
    }
    for(const [x,z] of [[-674,381],[396,532],[188,-558],[-940,971]]){
      f.post(x-1.9,1.35,z,.19,2.7,0x725c42);f.post(x+1.9,1.35,z,.19,2.7,0x725c42)
      f.box(x,2.16,z,4.5,1.45,.20,dark)
      f.plaque(x,2.19,z+.11,4.3,.92,0,x< -900?'COLER PRESERVE':x<0?'HOME OFFICE':x<300?'GREENWAY':'MARKET DISTRICT')
    }
    f.shape('circle',-416,.03,-1490,405,.14,357,0xb5a58c);f.shape('circle',-416,.13,-1490,397,.13,350,0x77a49b,'water')
    for(let j=0;j<30;j++){
      const a=r()*tau,t=.9*Math.sqrt(r())
      f.box(-416+197*t*Math.cos(a),.207,-1490+174*t*Math.sin(a),2+r()*7,.018,.17,0x9dbab0)
    }
    const x=-143,z=-145
    for(const dx of [-3,3])for(const dz of [-3,3]){f.bar(x+dx*1.3,0,z+dz*1.3,x+dx*.7,18,z+dz*.7,.32,0x7d867b);f.bar(x+dx,4,z+dz,x-dx*.8,14,z+dz*.8,.15,0x879081)}
    f.post(x,20.15,z,9.8,4.8,0xa8b6a4);f.shape('cone',x,23.08,z,10.05,1.43,10.05,0x758579)
    f.plaque(x,20.32,z+4.93,6.65,1.48,0,'BENTONVILLE','#aab6a6','#3c5551',false)
  }
  private landscape(){
    const f=this.f,r=rand(20189)
    const plant=(x:number,z:number,h:number,rad:number,seed:number)=>{
      if(roadDistance(x,z)<Math.max(.7,rad*.28)||buildingNear(x,z,rad*.73,rad*.73))return
      if(Math.abs(x)<87&&Math.abs(z)<85||((x-329)/166)**2+((z+751)/116)**2<1||((x+416)/208)**2+((z+1490)/181)**2<1)return
      if(x>185&&x<488&&z>-649&&z<-608||x>70&&x<151&&z>-150&&z<-109)return
      tree(f,x,z,h,rad,choose(leaves,r),seed);this.obstacles.push({x,z,w:h*.048,d:h*.048})
    }
    for(let i=0;i<6900;i++){
      const x=r()*4000-2000,z=r()*4000-2000,h=5+r()*8
      plant(x,z,h,h*(.27+r()*.16),r())
    }
    for(const [x,z,rx,rz,num] of [[336,-776,257,205,465],[-1050,1110,285,283,540],[113,-317,49,55,59],[-535,338,129,109,25]]){
      for(let j=0;j<num;j++){const a=tau*r(),t=Math.sqrt(r()),h=6.9+r()*10;plant(x+rx*t*Math.cos(a),z+rz*t*Math.sin(a),h,h*(.31+r()*.13),r())}
    }
    for(let j=0;j<25;j++){
      const x=99+j*19+r()*12,z=-954-r()*67,h=13+r()*24
      if(roadDistance(x,z)<25)continue
      f.shape('stone',x,-h*.23,z,66+r()*75,h*1.2,65+r()*40,choose([0x8c9c6f,0x85946c,0x798f66],r),'paint',r()*tau,.05)
    }
  }
}
