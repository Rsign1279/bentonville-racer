import * as T from 'three';
import {groundHeight,map,type Point,type Road} from './layout';
import {landmarks} from './landmarks';
import {makeSurfaces} from './materials';

const inks=[0xac785e,0x925d50,0xb69171,0xc2a88a,0x756a60,0xad8e78];
const c=new T.Color(),dummy=new T.Object3D();
const hero=new Set([577226262,211198877,799257711,642707241]);
type Bucket='road'|'curb'|'pave'|'green'|'paint'|'brick'|'roof';
class Batch {
  p:number[]=[];colors:number[]=[];uv:number[]=[];
  tri(a:Point,b:Point,d:Point,color:number){
    c.setHex(color);
    const wall=Math.abs((b[0]-a[0])*(d[2]-a[2])-(b[2]-a[2])*(d[0]-a[0]))<1e-6&&Math.abs(a[1]-d[1])>.01;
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
  readonly asphalt:T.MeshStandardMaterial;
  readonly colliders:number[]=[];
  readonly emissive=new T.MeshBasicMaterial({color:0xa99172,vertexColors:false});
  private tile=new Map<string,{x:number;z:number;mesh:T.Mesh}[]>();
  constructor(readonly scene:T.Scene, public detail:number) {
    const surfaces=makeSurfaces();this.asphalt=surfaces.asphalt;
    const sceneMat:Record<Bucket,T.Material>={road:this.asphalt,curb:surfaces.stone,pave:surfaces.paving,green:surfaces.grass,paint:new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),brick:surfaces.brick,roof:surfaces.roof};
    const zones=new Map<string,Partial<Record<Bucket,Batch>>>();
    const use=(x:number,z:number,k:Bucket)=>{
      const key=`${Math.floor(x/100)}:${Math.floor(z/100)}`;let a=zones.get(key);if(!a){a={};zones.set(key,a)}
      return a[k]??(a[k]=new Batch());
    };
    const windows:Prop[]=[],leds:Prop[]=[],trunks:Prop[]=[],leaves:Prop[]=[],sills:Prop[]=[],awnings:Prop[]=[],grates:Prop[]=[];
    const junctions=new Map<string,number[][]>();
    const at=(p:number[])=>`${p[0]},${p[1]}`;
    for(const road of map.roads)if(!road.trail&&road.name)for(let i=1;i<road.p.length;i++){
      const a=road.p[i-1],b=road.p[i],dx=b[0]-a[0],dz=b[1]-a[1],n=Math.hypot(dx,dz);if(n<.12)continue;
      for(const [p,s] of [[a,1],[b,-1]] as const){const k=at(p),values=junctions.get(k)??[];values.push([s*dx/n,s*dz/n,road.width]);junctions.set(k,values)}
    }
    const join=(p:number[],dx:number,dz:number)=>Math.max(0,...(junctions.get(at(p))??[]).map(([x,z,w])=>Math.abs(dx*z-dz*x)>.56?w*.5+1.22:0));
    for(const road of map.roads)for(let i=1;i<road.p.length;i++){
      const [x,z]=road.p[i-1],[xx,zz]=road.p[i],dist=Math.hypot(xx-x,zz-z),mx=(x+xx)/2,mz=(z+zz)/2;
      if(dist<.1)continue;
      const slices=Math.ceil(dist/35);
      for(let j=0;j<slices;j++){
        const a=j/slices,b=(j+1)/slices,dx=xx-x,dz=zz-z,X=x+dx*a,Z=z+dz*a,U=x+dx*b,V=z+dz*b;
        const x0=(X+U)/2,z0=(Z+V)/2,near=Math.hypot(x0,z0)<600;
        if(!road.crossing)strip(use(x0,z0,road.brick?'pave':'road'),X,Z,U,V,0,road.width,.028,road.brick?0xffe0bd:0xf5f5f4);
        if(!road.trail&&near){
          const first=Math.max(a,join([x,z],dx/dist,dz/dist)/dist),last=Math.min(b,1-join([xx,zz],dx/dist,dz/dist)/dist);
          if(last>first)for(const side of [-1,1]){
            const u=x+dx*first,v=z+dz*first,s=x+dx*last,q=z+dz*last,off=side*(road.width/2),dy=-dz/dist*off,dw=dx/dist*off;
            strip(use(x0,z0,'pave'),u,v,s,q,side*(road.width/2+1.05),2.12,.11,0xf6f3ed);
            vertical(use(x0,z0,'curb'),u+dy,v+dw,s+dy,q+dw,.021,.089,0xe3e0d9);
            if(j===0&&first>.03&&Math.hypot(u,v)<105)prop(grates,u+dy*.93,groundHeight(u+dy*.93,v+dw*.93)+.04,v+dw*.93,.47,.016,.34,0x2b2e2c,Math.atan2(-dz,dx));
          }
        }
        if(!road.trail&&road.lanes>=2&&near&&dist>9&&road.oneway!==1){
          if(road.lanes>2||road.name.includes('Central')){strip(use(x0,z0,'paint'),X,Z,U,V,-.10,.074,.034,0xc8a154);strip(use(x0,z0,'paint'),X,Z,U,V,.10,.074,.034,0xc8a154)}
          else for(let k=4;k<dist/slices-2;k+=10){const q=k/dist,v=(k+3.2)/dist;strip(use(x0,z0,'paint'),X+dx*q,Z+dz*q,X+dx*v,Z+dz*v,0,.076,.034,0xd1ad62)}
        }
      }
    }
    for(const road of map.roads)if(road.crossing)for(let i=0;i<road.p.length;i++){
      const p=road.p[i],q=road.p[Math.min(i+1,road.p.length-1)],r=road.p[Math.max(0,i-1)],dx=q[0]-r[0],dz=q[1]-r[1],n=Math.hypot(dx,dz);
      if(n<.1||Math.hypot(...p)>600)continue;
      const [x,z]=p,arm=join(p,dx/n,dz/n)-1.38;
      if(arm<=0)continue;
      for(let k=-2;k<=2;k++)strip(use(x,z,'paint'),x-dx/n*arm,z-dz/n*arm,x+dx/n*arm,z+dz/n*arm,k*.46,.205,.047,0xd2c7ac);
    }
    for(const park of map.parks){const [x,z]=park.p[0];use(x,z,park.parking?'road':'green').shape(park.p,.013,park.parking?0xc4c5c3:0xf0f6eb)}
    const white=new T.Color(0xffffff);
    for(const f of map.footprints){
      const [fx,fz]=f.p[0],wall=f.near?use(fx,fz,'brick'):use(fx,fz,'roof'),roof=use(fx,fz,'roof'),ink=f.landmark==='Courthouse'?0xbea789:inks[f.id%inks.length];
      const bespoke=hero.has(f.id);
      const wallInk=c.setHex(ink).lerp(white,.63).getHex();
      if(!bespoke)roof.shape(f.p,f.h,0xe6e4df);
      for(let j=0;j<f.p.length;j++){
        const [x,z]=f.p[j],[xx,zz]=f.p[(j+1)%f.p.length],dx=xx-x,dz=zz-z,d=Math.hypot(dx,dz);if(d<.1)continue;
        if(!bespoke)vertical(wall,x,z,xx,zz,0,f.h,wallInk);
        if(f.near) {
          const a=yAt(x,z,0),b=yAt(xx,zz,0),e=yAt(x,z,f.h),k=yAt(xx,zz,f.h);this.colliders.push(...a,...b,...k,...a,...k,...e);
          if(!bespoke&&d>2&&Math.hypot(x,z)<330)for(let i=1;i<=Math.min(16,Math.floor(d/2.6));i++){
            const part=i/(Math.min(16,Math.floor(d/2.6))+1),X=x+dx*part,Z=z+dz*part,angle=Math.atan2(-dz,dx);
            const slabs=Math.max(1,Math.round(f.h/3.3));
            for(let k=0;k<slabs;k++){
              const p=k*3.3+(k===0?1.55:1.82),edge=Math.min(1.7,d*.18),y=groundHeight(X,Z)+p;
              prop(windows,X,y,Z,edge,k===0?2.05:1.65,.115,k===0?0x34484a:0x476265,angle);
              if(this.detail>0&&((i+k+f.id)%5===0))prop(leds,X,y,Z,edge*.74,k===0?1.62:1.30,.135,0xe9c390,angle);
              if(Math.hypot(X,Z)<145){
                prop(sills,X,y-(k===0?1.05:.85),Z,edge+.18,.075,.29,0x90816d,angle);
                prop(sills,X,y+(k===0?1.09:.89),Z,edge+.24,.11,.22,0xc5b493,angle);
                if(k===0&&i%3===1&&f.id%3!==0)prop(awnings,X,y+1.24,Z,edge+.30,.12,1.03,[0x516357,0x7c4336,0x353940][f.id%3],angle);
              }
            }
          }
        }
      }
    }
    landmarks(scene);
    for(const o of map.points)if(o.type==='tree'&&Math.hypot(...o.p)<610&&Math.hypot(...o.p)>39)this.tree(trunks,leaves,o.p[0],o.p[1],6,2.05);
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
    instances(scene,box,plain,sills);instances(scene,box,plain,awnings,true);instances(scene,box,plain,grates);
    instances(scene,new T.CylinderGeometry(.31,.5,1,7),plain,trunks,true);
    instances(scene,new T.IcosahedronGeometry(.7,1),plain,leaves,true);
    const floorSize=3200,base=new T.PlaneGeometry(floorSize,floorSize,map.elevation.length?80:1,map.elevation.length?80:1);base.rotateX(-Math.PI/2);
    const pos=base.attributes.position;
    for(let i=0;i<pos.count;i++)pos.setY(i,groundHeight(pos.getX(i),pos.getZ(i))-.06);
    base.computeVertexNormals();
    const uv=base.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,pos.getX(i)/3,pos.getZ(i)/3);
    const m=surfaces.grass.clone();m.vertexColors=false;
    const ground=new T.Mesh(base,m);ground.receiveShadow=true;scene.add(ground);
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
  night(darkness:number){this.emissive.color.setRGB(.25+darkness*.95,.19+darkness*.51,.13+darkness*.22)}
}
