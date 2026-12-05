import * as T from 'three'
import {surfaceMaterial,setLighting} from '../core/remasterRendering'

type Surface='paint'|'brick'|'stone'|'paving'|'road'|'water'|'glass'|'window'|'lamp'|'letter'|'sash'|'sashLit'|'greenNS'|'greenEW'|'redNS'|'redEW'
type Shape='box'|'post'|'taper'|'crown'|'stone'|'ball'|'cone'|'circle'|'face'|'roof'|'tile'|'bulb'|'hill'
type Bucket={shape:Shape;surface:Surface; pool?:T.InstancedMesh; count:number; cap:number}
type Item={b:Bucket;m:Float32Array;c:T.Color;cell:number;radius:number}
type Tier='items'|'detail'|'mid'|'proxy'
type Chunk={x:number;z:number;items:Item[];detail:Item[];mid:Item[];proxy:Item[];bounds:T.Box3}
const STONE=0xa79b88, IRON=0x344340
const dummy=new T.Object3D(),up=new T.Vector3(0,1,0),v=new T.Vector3()
const palette=new Map<number,T.Color>()
function col(value:number){let c=palette.get(value);if(!c){c=new T.Color(value);palette.set(value,c)}return c}
function pitchedRoof(){
  const vertices=[-.5,-.5,-.5,.5,-.5,-.5,0,.5,-.5,-.5,-.5,.5,.5,-.5,.5,0,.5,.5]
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setIndex([0,2,1,3,4,5,0,3,5,0,5,2,2,5,4,2,4,1,0,1,4,0,4,3])
  const result=g.toNonIndexed();g.dispose();result.computeVertexNormals();return result
}
function grain(kind:'road'|'brick'|'paving'){
  const c=document.createElement('canvas');c.width=c.height=128
  const g=c.getContext('2d')!
  let r=17291
  const rand=()=>{r=(Math.imul(r,1664525)+1013904223)>>>0;return r/4294967296}
  g.fillStyle=kind==='brick'?'#c3bfb1':'#f2f1ed';g.fillRect(0,0,128,128)
  if(kind==='brick')for(let j=0;j<12;j++)for(let i=-1;i<5;i++){
    const l=Math.floor(218+rand()*36);g.fillStyle=`rgb(${l},${l-2},${l-5})`
    g.fillRect(i*32+(j%2)*16,j*128/12,31,128/12-1)
  }
  if(kind==='paving'){
    g.fillStyle='#d2cec4';g.fillRect(0,0,2,128);g.fillRect(0,0,128,2)
  }
  for(let i=0;i<7400;i++){
    g.fillStyle=rand()>.5?`rgba(25,24,23,${kind==='road'?.12*rand():.055*rand()})`:`rgba(255,255,248,${rand()*.14})`
    g.fillRect(rand()*128,rand()*128,1+rand()*2,1)
  }
  const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=2;return t
}
function mapped(kind:'brick'|'road'|'paving',mode:'lit'|'wet'|'flat'='lit',map=grain(kind)){
  map.anisotropy=1
  const m=mode==='wet'?new T.MeshPhongMaterial({map,shininess:34,specular:0x455556}):mode==='flat'?new T.MeshBasicMaterial({map}):new T.MeshLambertMaterial({map})
  m.onBeforeCompile=s=>{s.vertexShader=s.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
    vec4 wp = instanceMatrix * vec4(position,1.);
    ${kind==='brick'?'vec3 n=normalize(mat3(instanceMatrix)*normal);vMapUv=abs(n.y)>.65?wp.xz/2.:vec2(abs(n.x)>.65?wp.z:wp.x,wp.y)/vec2(1.9,1.55);':`vMapUv=wp.xz/${kind==='road'?'3.2':'2.8'};`}`)}
  m.customProgramCacheKey=()=>kind+mode
  return m
}
class Letterpress {
  canvas=document.createElement('canvas')
  g:CanvasRenderingContext2D
  map:T.CanvasTexture
  cells=new Map<string,number>()
  columns=4;rows=32
  constructor(){
    this.canvas.width=2048;this.canvas.height=2048;this.g=this.canvas.getContext('2d')!
    this.map=new T.CanvasTexture(this.canvas);this.map.colorSpace=T.SRGBColorSpace;this.map.anisotropy=4
  }
  add(text:string,bg:string,fg:string,serif:boolean){
    const key=[text,bg,fg,serif].join('|'),known=this.cells.get(key);if(known!==undefined)return known
    const n=this.cells.size
    if(n>=128)return 0
    this.cells.set(key,n);const x=n%4*512,y=Math.floor(n/4)*64,g=this.g
    g.fillStyle=bg;g.fillRect(x,y,512,64);g.strokeStyle=fg;g.globalAlpha=.68;g.lineWidth=1.3;g.strokeRect(x+5,y+5,502,54);g.globalAlpha=1
    const spaces=text.length<19?' ':''
    const label=text.split('').join(spaces)
    g.font=`${serif?'bold 43px Georgia':'bold 40px Arial'}`;g.textAlign='center';g.textBaseline='middle'
    const fit=Math.min(1,470/g.measureText(label).width)
    g.save();g.translate(x+256,y+34);g.scale(fit,1);g.fillStyle=fg;g.fillText(label,0,0);g.restore()
    this.map.needsUpdate=true;return n
  }
  window(lit:boolean,store:boolean){
    const key=`sash-${lit}-${store}`,known=this.cells.get(key);if(known!==undefined)return known
    const n=this.cells.size;this.cells.set(key,n);const x=n%4*512,y=Math.floor(n/4)*64,g=this.g
    g.save();g.translate(x,y);g.fillStyle=store?'#415856':'#b39b7e';g.fillRect(0,0,512,64)
    const gradient=g.createLinearGradient(0,0,48,63)
    gradient.addColorStop(0,lit?'#d6bb8d':'#95aeab');gradient.addColorStop(.54,lit?'#a89372':'#6b8483');gradient.addColorStop(.56,lit?'#c4a283':'#5e7776');gradient.addColorStop(1,lit?'#d3b08b':'#496665')
    g.fillStyle=gradient;g.fillRect(16,3,480,57)
    g.fillStyle=lit?'#c8b495':'#a5b9ae';g.globalAlpha=.39
    g.beginPath();g.moveTo(21,4);g.lineTo(180,4);g.lineTo(90,55);g.lineTo(21,55);g.fill()
    g.fillRect(20,6,470,2);g.globalAlpha=1
    g.fillStyle=store?'#738178':'#d1c5ac';g.fillRect(245,3,17,57);g.fillRect(16,26,480,2)
    if(store){g.fillStyle='#4c5f56';g.fillRect(20,50,472,8);g.fillStyle='#b69e77';g.fillRect(331,41,40,10);g.fillStyle='#92a09b';g.fillRect(395,44,35,7)}
    g.fillStyle=store?'#485949':'#e0d2b7';g.fillRect(0,0,512,2);g.fillRect(0,60,512,4)
    g.restore();this.map.needsUpdate=true;return n
  }
}
export class Fabric {
  chunks=new Map<string,Chunk>()
  buckets=new Map<string,Bucket>()
  geo:Record<Shape,T.BufferGeometry>
  mat:Record<Surface,T.Material>
  press=new Letterpress()
  private cx=Infinity;private cz=Infinity;private lastReach=-1
  private frustum=new T.Frustum()
  private vp=new T.Matrix4()
  private dir=new T.Vector3()
  private prevDir=new T.Vector3()
  private lastProjection=0
  private active:Item[][]=[]
  private picked:Item[]=[]
  private roadMap=grain('road')
  private pavingMap=grain('paving')
  private wetRoad=surfaceMaterial('asphalt','wet') as T.MeshPhongMaterial
  private flatRoad=surfaceMaterial('asphalt','flat') as T.MeshBasicMaterial
  private flatPaving=surfaceMaterial('paving','flat') as T.MeshBasicMaterial
  private shadowsOn=false
  private isWet=false
  tier:Tier='items'
  detail=false
  constructor(public scene:T.Scene){
    this.geo={box:new T.BoxGeometry(1,1,1),post:new T.CylinderGeometry(.5,.5,1,7),taper:new T.CylinderGeometry(.34,.5,1,7),crown:new T.IcosahedronGeometry(.58,0),stone:new T.DodecahedronGeometry(.59,0),ball:new T.IcosahedronGeometry(.5,1),bulb:new T.OctahedronGeometry(.54),cone:new T.ConeGeometry(.5,1,8),circle:new T.CylinderGeometry(.5,.5,1,56),face:new T.PlaneGeometry(1,1),roof:pitchedRoof(),tile:new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),hill:new T.SphereGeometry(.5,14,5,0,Math.PI*2,0,Math.PI/2)}
    const glow=()=>new T.MeshLambertMaterial({emissive:0xffffff,emissiveIntensity:0})
    const basic=()=>new T.MeshBasicMaterial()
    const letter=new T.MeshBasicMaterial({map:this.press.map})
    const sash=new T.MeshLambertMaterial({map:this.press.map}),sashLit=new T.MeshLambertMaterial({map:this.press.map,emissive:0xffffff,emissiveIntensity:0})
    for(const m of [letter,sash,sashLit])m.onBeforeCompile=s=>{
      s.vertexShader='attribute float plaqueCell;\n'+s.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
      vMapUv = vec2((mod(plaqueCell,4.) + .003 + .994*uv.x)/4., (31.-floor(plaqueCell/4.)+.015+.97*uv.y)/32.);`)
      if(m===sashLit)s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;')
    }
    this.mat={paint:new T.MeshLambertMaterial(),brick:surfaceMaterial('brick'),stone:surfaceMaterial('stone'),road:surfaceMaterial('asphalt'),paving:surfaceMaterial('paving'),water:new T.MeshPhongMaterial({color:0xffffff,specular:0x829b9b,shininess:40}),glass:new T.MeshPhongMaterial({shininess:24,specular:0x9cb8b6}),window:glow(),lamp:glow(),letter,sash,sashLit,greenNS:basic(),greenEW:basic(),redNS:basic(),redEW:basic()}
    for(const k of ['window','lamp'] as const)this.mat[k].onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;')}
  }
  shape(shape:Shape,x:number,y:number,z:number,w:number,h:number,d:number,color:number,surface:Surface='paint',yaw=0,roll=0,pitch=0,cell=-1){
    if(shape==='ball'&&Math.max(w,h,d)<.6)shape='bulb'
    if(shape==='box'&&y<1&&h<.20&&w>h&&d>h&&!pitch&&!roll){shape='tile';y+=h/2}
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(pitch,yaw,roll,'YXZ');dummy.updateMatrix()
    this.record(shape,x,z,color,surface,cell)
  }
  private record(shape:Shape,x:number,z:number,color:number,surface:Surface,cell:number){
    const key=shape+'/'+surface
    let b=this.buckets.get(key)
    if(!b){b={shape,surface,count:0,cap:0};this.buckets.set(key,b)}
    const ix=Math.floor(x/32),iz=Math.floor(z/32),id=`${ix}:${iz}`
    let c=this.chunks.get(id);if(!c){c={x:ix,z:iz,items:[],detail:[],mid:[],proxy:[],bounds:new T.Box3()};this.chunks.set(id,c)}
    const m=dummy.matrix.elements
    const rx=(Math.abs(m[0])+Math.abs(m[4])+Math.abs(m[8]))*.6+5,ry=(Math.abs(m[1])+Math.abs(m[5])+Math.abs(m[9]))*.6+3,rz=(Math.abs(m[2])+Math.abs(m[6])+Math.abs(m[10]))*.6+5
    c.bounds.expandByPoint(v.set(x-rx,m[13]-ry,z-rz));c.bounds.expandByPoint(v.set(x+rx,m[13]+ry,z+rz))
    c[this.detail?'detail':this.tier].push({b,m:new Float32Array(m),c:col(color),cell,radius:Math.hypot(rx-5,ry-3,rz-5)})
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,surface:Surface='paint',yaw=0){this.shape('box',x,y,z,w,h,d,color,surface,yaw)}
  post(x:number,y:number,z:number,w:number,h:number,color:number,surface:Surface='paint'){this.shape('post',x,y,z,w,h,w,color,surface)}
  bar(ax:number,ay:number,az:number,bx:number,by:number,bz:number,w:number,color:number,surface:Surface='paint',shape:'box'|'post'='post',depth=w){
    v.set(bx-ax,by-ay,bz-az);const len=v.length();if(!len)return
    dummy.position.set((ax+bx)/2,(ay+by)/2,(az+bz)/2);dummy.scale.set(w,len,depth);dummy.quaternion.setFromUnitVectors(up,v.multiplyScalar(1/len));dummy.updateMatrix()
    this.record(w<.22?'box':shape,dummy.position.x,dummy.position.z,color,surface,-1)
  }
  plaque(x:number,y:number,z:number,w:number,h:number,yaw:number,text:string,bg='#263e39',fg='#f7dfa6',serif=true){
    const cell=this.press.add(text,bg,fg,serif);this.shape('face',x,y,z,w,h,1,0xffffff,'letter',yaw,0,0,cell)
  }
  sash(x:number,y:number,z:number,w:number,h:number,yaw:number,lit:boolean,store=false){
    this.shape('face',x,y,z,w,h,1,0xffffff,lit?'sashLit':'sash',yaw,0,0,this.press.window(lit,store))
  }
  stream(x:number,z:number,reach:number,camera?:T.Camera){
    const r=Math.min(1500,reach),projection=camera?camera.projectionMatrix.elements[0]:0
    if(camera)camera.getWorldDirection(this.dir)
    if(Math.abs(x-this.cx)<4&&Math.abs(z-this.cz)<4&&r===this.lastReach&&(!camera||this.prevDir.dot(this.dir)>.99925)&&projection===this.lastProjection)return
    this.cx=x;this.cz=z;this.lastReach=r;this.lastProjection=projection
    if(camera){
      this.prevDir.copy(this.dir);this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      this.frustum.setFromProjectionMatrix(this.vp)
      for(let i=0;i<4;i++)this.frustum.planes[i].constant+=3.5
    }
    const selected=this.active;selected.length=0
    const radius=r+36,detailRadius=Math.min(r+24,102),midRadius=Math.min(r+24,210)
    if(r>3)for(let i=Math.floor((x-radius-96)/32);i<=Math.floor((x+radius+96)/32);i++)for(let j=Math.floor((z-radius-96)/32);j<=Math.floor((z+radius+96)/32);j++){
      const c=this.chunks.get(`${i}:${j}`);if(!c)continue
      const dx=i*32+16-x,dz=j*32+16-z,dist=dx*dx+dz*dz
      if((dist>radius*radius&&c.bounds.distanceToPoint(v.set(x,5,z))>r)||camera&&!this.frustum.intersectsBox(c.bounds))continue
      selected.push(c.items)
      if(dist<detailRadius*detailRadius)selected.push(c.detail);else selected.push(c.proxy)
      if(dist<midRadius*midRadius)selected.push(c.mid)
    }
    const picked=this.picked;picked.length=0
    for(const b of this.buckets.values())b.count=0
    for(const arr of selected)for(const i of arr){
      const m=i.m,dist=Math.abs(m[12]-x)+Math.abs(m[14]-z)
      if(i.radius<dist*.0034)continue
      if(camera){
        v.set(m[12],m[13],m[14])
        const radius=i.radius+dist*.036
        let outside=false
        for(let j=0;j<6;j++)if(this.frustum.planes[j].distanceToPoint(v)<-radius){outside=true;break}
        if(outside)continue
      }
      picked.push(i);i.b.count++
    }
    for(const b of this.buckets.values()){
      if(b.count>b.cap){
        if(b.pool){this.scene.remove(b.pool);b.pool.dispose();if(b.shape==='face')b.pool.geometry.dispose()}
        b.cap=Math.max(24,2**Math.ceil(Math.log2(b.count*1.08)))
        const g=b.shape==='face'?this.geo[b.shape].clone():this.geo[b.shape]
        if(b.shape==='face')g.setAttribute('plaqueCell',new T.InstancedBufferAttribute(new Float32Array(b.cap),1))
        b.pool=new T.InstancedMesh(g,this.material(b),b.cap)
        b.pool.name=`City / ${b.shape} ${b.surface}`
        b.pool.instanceColor=new T.InstancedBufferAttribute(new Float32Array(b.cap*3),3)
        b.pool.castShadow=['paint','brick','glass'].includes(b.surface)&&!['circle','face'].includes(b.shape)
        b.pool.receiveShadow=!['letter','lamp','window'].includes(b.surface)
        b.pool.frustumCulled=false;this.scene.add(b.pool)
      }
      if(b.pool){b.pool.count=b.count;b.pool.visible=b.count>0}b.count=0
    }
    for(const i of picked){
      const b=i.b,p=b.pool!,idx=b.count++
      ;(p.instanceMatrix.array as Float32Array).set(i.m,idx*16)
      p.setColorAt(idx,i.c)
      if(i.cell>=0)(p.geometry.attributes.plaqueCell as T.InstancedBufferAttribute).setX(idx,i.cell)
    }
    for(const b of this.buckets.values())if(b.pool&&b.count){
      b.pool.instanceMatrix.needsUpdate=true;b.pool.instanceColor!.needsUpdate=true
      if(b.shape==='face')b.pool.geometry.attributes.plaqueCell.needsUpdate=true
    }
  }
  private material(b:Bucket){
    if(b.surface==='road')return this.shadowsOn?(this.isWet?this.wetRoad:this.mat.road):this.flatRoad
    if(b.surface==='paving'&&!this.shadowsOn&&b.shape==='tile')return this.flatPaving
    return this.mat[b.surface]
  }
  private refreshSurfaces(){
    for(const b of this.buckets.values())if((b.surface==='road'||b.surface==='paving')&&b.pool)b.pool.material=this.material(b)
  }
  shadows(enabled:boolean){this.shadowsOn=enabled;this.refreshSurfaces()}
  updateLight(night:number,wet:number,time:number,groundLight?:T.Color){
    setLighting(wet,groundLight);
    ;(this.mat.window as T.MeshLambertMaterial).emissiveIntensity=1.4*night
    ;(this.mat.sashLit as T.MeshLambertMaterial).emissiveIntensity=1.7*night
    ;(this.mat.lamp as T.MeshLambertMaterial).emissiveIntensity=2.5*night+.15
    const showWet=wet>.14
    if(showWet!==this.isWet){this.isWet=showWet;this.refreshSurfaces()}
    ;(this.wetRoad as T.MeshPhongMaterial).color.setRGB(1-.36*wet,1-.32*wet,1-.26*wet)
    if(groundLight){(this.flatRoad as T.MeshBasicMaterial).color.copy(groundLight);(this.flatPaving as T.MeshBasicMaterial).color.copy(groundLight)}
    const ns=Math.floor(time/8)%2===0
    ;(this.mat.greenNS as T.MeshBasicMaterial).color.setHex(ns?0x76e6ad:0x1c3933)
    ;(this.mat.redNS as T.MeshBasicMaterial).color.setHex(ns?0x412d29:0xff7764)
    ;(this.mat.greenEW as T.MeshBasicMaterial).color.setHex(ns?0x1c3933:0x76e6ad)
    ;(this.mat.redEW as T.MeshBasicMaterial).color.setHex(ns?0xff7764:0x412d29)
  }
}
export function tree(f:Fabric,x:number,z:number,h:number,r:number,c:number,seed:number,y=0,crown=true){
  const trunk=0x725540
  f.tier=y>0?'items':'mid'
  if(y>0)f.box(x,y+h*.22,z,h*.08,h*.66,h*.08,trunk)
  else f.shape('taper',x,y+h*.26,z,h*.054,h*.52,h*.057,trunk)
  const conifer=seed>.87
  f.tier='items'
  if(!crown)return
  if(conifer){f.shape('cone',x,y+h*.58,z,r*1.65,h*.91,r*1.65,c);f.tier='mid';f.shape('cone',x,y+h*.78,z,r*1.05,h*.49,r*1.05,c);f.tier='items';return}
  f.shape('crown',x,y+h*.68,z,r*1.72,h*.64,r*1.73,c,'paint',seed*6,seed*.22)
  f.tier='detail'
  const leaf=col(c).clone().multiplyScalar(1.12),shade=leaf.getHex()
  f.shape('crown',x+r*.4,y+h*.70,z-r*.15,r*1.15,h*.47,r*1.3,shade,'paint',seed*3,-.22)
  if(seed<.54)f.shape('crown',x-r*.31,y+h*.81,z+r*.12,r*1.23,h*.42,r*1.2,c,'paint',seed,seed*.37)
  f.tier='items'
}
export function bench(f:Fabric,x:number,z:number,yaw:number){
  const at=(i:number,j:number)=>[x+i*Math.cos(yaw)+j*Math.sin(yaw),z-i*Math.sin(yaw)+j*Math.cos(yaw)]
  for(const j of [-.21,0,.21]){
    const [a,b]=at(0,j);f.box(a,.55,b,2.2,.095,.16,0xb88c60,'paint',yaw)
  }
  for(const h of [.83,1.06]){const [a,b]=at(0,-.32);f.box(a,h,b,2.2,.16,.09,0xab7c53,'paint',yaw)}
  for(const i of [-.78,.78]){const [a,b]=at(i,-.13);f.box(a,.33,b,.14,.65,.60,IRON,'paint',yaw)}
}
export function lamp(f:Fabric,x:number,z:number,h=5.3){
  f.post(x,.21,z,.65,.38,IRON);f.shape('taper',x,.78,z,.42,1.05,.42,IRON)
  f.post(x,h*.51,z,.145,h-.7,IRON);f.post(x,h-.12,z,.49,.12,IRON)
  f.shape('stone',x,h+.17,z,.57,.66,.57,0xffe7ae,'lamp')
  f.shape('cone',x,h+.60,z,.70,.26,.70,IRON);f.post(x,h+.81,z,.07,.27,IRON)
}
export function flowerbed(f:Fabric,x:number,z:number,w:number,d:number){
  f.box(x,.19,z,w,.32,d,STONE);f.box(x,.37,z,w-.24,.09,d-.24,0x5b5745)
  for(let i=0;i<Math.max(4,Math.floor(w*1.25));i++){
    const a=x+((i*.618)%1-.5)*(w-.6),b=z+((i*.391)%1-.5)*(d-.48)
    f.shape('crown',a,.49,b,.62,.43,.66,0x657c52)
    f.shape('crown',a+.06,.68,b,.32,.25,.35,[0xe4c368,0xe2a066,0xc87466][i%3])
  }
}
