import * as T from 'three';
import {groundHeight,map,type Point,type Road} from './layout';

const inks=[0xac785e,0x925d50,0xb69171,0xc2a88a,0x756a60,0xad8e78], roofs=[0x4f5350,0x646260,0x74655c,0x575150];
const c=new T.Color(),dummy=new T.Object3D();
type Bucket='road'|'curb'|'pave'|'green'|'paint'|'brick'|'roof';
class Batch {
  p:number[]=[];colors:number[]=[];uv:number[]=[];
  tri(a:Point,b:Point,d:Point,color:number){
    c.setHex(color);
    const wall=(Math.abs(a[1]-b[1])+Math.abs(a[1]-d[1]))>1;
    for(const v of [a,b,d]){this.p.push(v[0],v[1],v[2]);this.colors.push(c.r,c.g,c.b);
      this.uv.push(wall?(Math.abs(b[0]-a[0])+Math.abs(d[0]-a[0])>Math.abs(b[2]-a[2])+Math.abs(d[2]-a[2])?v[0]:v[2])/2:v[0]/3,wall?v[1]/1.35:v[2]/3)}
  }
  quad(a:Point,b:Point,d:Point,e:Point,ink:number){this.tri(a,b,d,ink);this.tri(a,d,e,ink)}
  shape(p:Point[],y:number,ink:number){
    if(p.length<3)return;
    const xy=p.map(q=>new T.Vector2(q[0],-q[1]));
    for(const [a,b,d] of T.ShapeUtils.triangulateShape(xy,[])){
      const v=(i:number)=>[p[i][0],groundHeight(p[i][0],p[i][1])+y,p[i][1]];
      this.tri(v(a),v(b),v(d),ink);
    }
  }
  mesh(material:T.Material){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));g.computeVertexNormals();
    return new T.Mesh(g,material);
  }
}
function pigment(brick=false){
  const s=document.createElement('canvas');s.width=s.height=128;const g=s.getContext('2d')!;
  g.fillStyle=brick?'#cfbfb2':'#ded9cb';g.fillRect(0,0,128,128);
  if(brick)for(let y=0;y<8;y++)for(let x=-1;x<4;x++){
    g.fillStyle=`rgb(${226+(x*7+y*13)%23},${219+(x*7+y*13)%23},${211+(x*7+y*13)%23})`;g.fillRect(x*32+(y%2)*16,y*16,31,15);}
  let n=91;
  for(let i=0;i<1500;i++){n=(Math.imul(n,1664525)+1013904223)>>>0;g.fillStyle=i%2?'#ffffff35':'#20202212';g.fillRect(n&127,(n>>>13)&127,1+(n&1),1)}
  const tex=new T.CanvasTexture(s);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;return tex;
}
type Prop={x:number;y:number;z:number;w:number;h:number;d:number;ink:number;yaw:number};
function prop(out:Prop[], x:number,y:number,z:number,w:number,h:number,d:number,ink:number,yaw=0){out.push({x,y,z,w,h,d,ink,yaw})}
function instances(scene:T.Scene,g:T.BufferGeometry,mat:T.Material,items:Prop[],shadow=false){
  const a=new T.InstancedMesh(g,mat,items.length);a.castShadow=shadow;a.receiveShadow=shadow;
  for(let i=0;i<items.length;i++){const p=items[i];dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.yaw,0);dummy.scale.set(p.w,p.h,p.d);dummy.updateMatrix();a.setMatrixAt(i,dummy.matrix);a.setColorAt(i,c.setHex(p.ink))}
  a.computeBoundingSphere();scene.add(a);return a;
}
const yAt=(x:number,z:number,y:number)=>[x,groundHeight(x,z)+y,z];
function strip(mesh:Batch,x:number,z:number,xx:number,zz:number,offset:number,width:number,y:number,ink:number){
  const dx=xx-x,dz=zz-z,n=Math.hypot(dx,dz);if(n<.07)return;const nx=-dz/n,nz=dx/n,left=offset+width*.5,right=offset-width*.5;
  mesh.quad(yAt(x+nx*left,z+nz*left,y),yAt(xx+nx*left,zz+nz*left,y),yAt(xx+nx*right,zz+nz*right,y),yAt(x+nx*right,z+nz*right,y),ink);
}
function vertical(b:Batch,x:number,z:number,xx:number,zz:number,y:number,h:number,ink:number){
  b.quad(yAt(x,z,y),yAt(xx,zz,y),yAt(xx,zz,y+h),yAt(x,z,y+h),ink);
}
export class City {
  readonly asphalt=new T.MeshStandardMaterial({vertexColors:true,roughness:.87,metalness:.04,side:T.DoubleSide});
  readonly colliders:number[]=[];
  readonly emissive=new T.MeshBasicMaterial({color:0xa99172,vertexColors:false});
  private tile=new Map<string,{x:number;z:number;mesh:T.Mesh}[]>();
  constructor(readonly scene:T.Scene, public detail:number) {
    const sceneMat:Record<Bucket,T.Material>={road:this.asphalt,curb:new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),pave:new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,map:pigment()}),green:new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),paint:new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),brick:new T.MeshStandardMaterial({vertexColors:true,map:pigment(true),roughness:.85,side:T.DoubleSide}),roof:new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})};
    const zones=new Map<string,Partial<Record<Bucket,Batch>>>();
    const use=(x:number,z:number,k:Bucket)=>{
      const key=`${Math.floor(x/100)}:${Math.floor(z/100)}`;let a=zones.get(key);if(!a){a={};zones.set(key,a)}
      return a[k]??(a[k]=new Batch());
    };
    const windows:Prop[]=[],leds:Prop[]=[],opies:Prop[]=[],trunks:Prop[]=[],leaves:Prop[]=[],posts:Prop[]=[],globe:Prop[]=[];
    for(const road of map.roads)for(let i=1;i<road.p.length;i++){
      const [x,z]=road.p[i-1],[xx,zz]=road.p[i],dist=Math.hypot(xx-x,zz-z),mx=(x+xx)/2,mz=(z+zz)/2;
      if(dist<.1)continue;
      const slices=Math.ceil(dist/35);
      for(let j=0;j<slices;j++){
        const a=j/slices,b=(j+1)/slices,dx=xx-x,dz=zz-z,X=x+dx*a,Z=z+dz*a,U=x+dx*b,V=z+dz*b;
        const x0=(X+U)/2,z0=(Z+V)/2,near=Math.hypot(x0,z0)<600;
        strip(use(x0,z0,road.brick?'pave':'road'),X,Z,U,V,0,road.width,.028,road.brick?0xb48666:0x4d4f50);
        if(!road.trail&&near){for(const side of [-1,1]){
          strip(use(x0,z0,'pave'),X,Z,U,V,side*(road.width/2+1.05),2.12,.11,0xa6a096);
          const off=side*(road.width/2),dy=-dz/dist*off,dw=dx/dist*off;
          vertical(use(x0,z0,'curb'),X+dy,Z+dw,U+dy,V+dw,.021,.089,0xa59e90);
        }}
        if(!road.trail&&road.lanes>=2&&near&&dist>9&&road.oneway!==1){
          if(road.lanes>2||road.name.includes('Central')){strip(use(x0,z0,'paint'),X,Z,U,V,-.10,.074,.034,0xc8a154);strip(use(x0,z0,'paint'),X,Z,U,V,.10,.074,.034,0xc8a154)}
          else for(let k=4;k<dist/slices-2;k+=10){const q=k/dist,v=(k+3.2)/dist;strip(use(x0,z0,'paint'),X+dx*q,Z+dz*q,X+dx*v,Z+dz*v,0,.076,.034,0xd1ad62)}
        }
        if(road.crossing&&near)for(let k=0;k<5;k++){
          const off=(k-2)*.54;strip(use(x0,z0,'paint'),X,Z,U,V,off,.23,.045,0xe7d8b9)
        }
      }
    }
    for(const park of map.parks){const [x,z]=park.p[0];use(x,z,park.parking?'road':'green').shape(park.p,.013,park.parking?0x575d5c:0x8a9c61)}
    for(const f of map.footprints){
      const [fx,fz]=f.p[0],wall=f.near?use(fx,fz,'brick'):use(fx,fz,'roof'),roof=use(fx,fz,'roof'),ink=f.landmark==='Courthouse'?0xbea789:inks[f.id%inks.length];
      roof.shape(f.p,f.h,roofs[f.id%roofs.length]);
      for(let j=0;j<f.p.length;j++){
        const [x,z]=f.p[j],[xx,zz]=f.p[(j+1)%f.p.length],dx=xx-x,dz=zz-z,d=Math.hypot(dx,dz);if(d<.1)continue;
        vertical(wall,x,z,xx,zz,0,f.h,ink);
        if(f.near) {
          const a=yAt(x,z,0),b=yAt(xx,zz,0),e=yAt(x,z,f.h),k=yAt(xx,zz,f.h);this.colliders.push(...a,...b,...k,...a,...k,...e);
          if(d>2)for(let i=1;i<=Math.min(16,Math.floor(d/2.6));i++){
            const part=i/(Math.min(16,Math.floor(d/2.6))+1),X=x+dx*part,Z=z+dz*part,angle=Math.atan2(-dz,dx);
            const slabs=Math.max(1,Math.round(f.h/3.3));
            for(let k=0;k<slabs;k++){
              const p=k*3.3+(k===0?1.55:1.82),edge=Math.min(1.7,d*.18),y=groundHeight(X,Z)+p;
              prop(windows,X,y,Z,edge,k===0?2.05:1.65,.115,k===0?0x34484a:0x476265,angle);
              if(this.detail>0&&((i+k+f.id)%5===0))prop(leds,X,y,Z,edge*.74,k===0?1.62:1.30,.135,0xe9c390,angle);
            }
          }
        }
      }
    }
    const square=map.parks.find(p=>p.square);
    if(square){
      const [x,z]=square.p.reduce((r,p)=>[r[0]+p[0]/square.p.length,r[1]+p[1]/square.p.length],[0,0]);
      const mark=map.points.find(p=>p.type==='fountain'&&Math.hypot(p.p[0]-x,p.p[1]-z)<50),px=mark?.p[0]??x,pz=mark?.p[1]??z;
      strip(use(x,z,'pave'),x-27,z,x+26,z,0,3.6,.057,0xb08661);
      strip(use(x,z,'pave'),x,z-22,x,z+19,0,3.6,.058,0xb08661);
      const base=new T.Mesh(new T.CylinderGeometry(3.9,4.1,.7,32),new T.MeshLambertMaterial({color:0xc3b59d}));base.position.set(px,groundHeight(px,pz)+.34,pz);scene.add(base);
      const water=new T.Mesh(new T.CylinderGeometry(3.56,3.56,.05,32),new T.MeshStandardMaterial({color:0x78a7a6,roughness:.2,metalness:.25}));water.position.copy(base.position).add(new T.Vector3(0,.39,0));scene.add(water);
      for(const [dx,dz] of [[-20,-15],[-17,15],[14,-18],[19,13],[-22,2],[22,2],[1,-18],[3,17]]){
        this.tree(trunks,leaves,x+dx,z+dz,6+(dx*dx%5),2.0+(dz*dz%4)*.27);
      }
      for(const [dx,dz] of [[-26,19],[-26,-18],[25,19],[25,-18],[-12,13],[10,-13]]){
        const Y=groundHeight(x+dx,z+dz);
        prop(posts,x+dx,Y+2.3,z+dz,.13,4.5,.13,0x303e41);
        prop(globe,x+dx,Y+4.55,z+dz,.33,.48,.33,0xffe0a4);
      }
    }
    for(const o of map.points)if(o.type==='tree'&&Math.hypot(...o.p)<610)this.tree(trunks,leaves,o.p[0],o.p[1],6,2.05);
    for(const [id,batches] of zones){
      const [ix,iz]=id.split(':').map(Number),bucket:{x:number;z:number;mesh:T.Mesh}[]=[];
      for(const [name,b] of Object.entries(batches)){
        if(!b.p.length)continue;
        const mesh=b.mesh(sceneMat[name as Bucket]);mesh.receiveShadow=name!=='paint';mesh.castShadow=name==='brick'||name==='roof';
        scene.add(mesh);bucket.push({x:ix*100+50,z:iz*100+50,mesh});
      }
      this.tile.set(id,bucket);
    }
    const box=new T.BoxGeometry(),plain=new T.MeshLambertMaterial();
    instances(scene,box,new T.MeshStandardMaterial({roughness:.23,metalness:.19}),windows);
    if(leds.length)instances(scene,box,this.emissive,leds);
    instances(scene,box,plain,posts,true);instances(scene,new T.IcosahedronGeometry(.5,0),this.emissive,globe);
    instances(scene,new T.CylinderGeometry(.31,.5,1,7),plain,trunks,true);
    instances(scene,new T.IcosahedronGeometry(.7,1),plain,leaves,true);
    const floorSize=3200,base=new T.PlaneGeometry(floorSize,floorSize,map.elevation.length?80:1,map.elevation.length?80:1);base.rotateX(-Math.PI/2);
    const pos=base.attributes.position;
    for(let i=0;i<pos.count;i++)pos.setY(i,groundHeight(pos.getX(i),pos.getZ(i))-.06);
    base.computeVertexNormals();
    const ground=new T.Mesh(base,new T.MeshLambertMaterial({color:0x899864}));ground.receiveShadow=true;scene.add(ground);
  }
  private tree(trunks:Prop[],leaves:Prop[],x:number,z:number,h:number,r:number){
    const y=groundHeight(x,z);
    prop(trunks,x,y+h*.31,z,.45,h*.62,.45,0x6b5742);
    prop(leaves,x,y+h*.79,z,r,r*.85,r,0x527547);
    prop(leaves,x+r*.37,y+h*.72,z+r*.16,r*.72,r*.65,r*.71,0x628451);
  }
  stream(x:number,z:number,range:number){
    for(const chunk of this.tile.values())for(const m of chunk)m.mesh.visible=(m.x-x)**2+(m.z-z)**2<(range+95)**2;
  }
  wet(amount:number){this.asphalt.roughness=.87-amount*.59;this.asphalt.metalness=.04+.44*amount;this.asphalt.color.setRGB(1-amount*.25,1-amount*.21,1-amount*.16)}
}
