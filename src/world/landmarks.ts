import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {groundHeight, map, type Footprint} from './layout';

type P = number[];
type Material = T.Material;
const stone = 0xe1cfb2, ivory = 0xede3ce, mortar = 0xa89986, iron = 0x242b28;
const dark = 0x233b41, amber = 0xe7bb78;
const box = new T.BoxGeometry(), panel = new T.PlaneGeometry(), cylinder = new T.CylinderGeometry(.5,.5,1,6);
const leafLit = new T.MeshStandardMaterial({roughness:.97,vertexColors:true});
const twig = new T.CylinderGeometry(.28,.5,1,3,1,true);
const shrub = new T.IcosahedronGeometry(.5), bloom = new T.OctahedronGeometry(.5);
const plain = new T.MeshStandardMaterial({roughness:.83});
const glazing = new T.MeshStandardMaterial({roughness:.29,metalness:.23});
const glow = new T.MeshBasicMaterial({color:0xffe1ad});
const water = new T.MeshStandardMaterial({color:0x477d80,roughness:.19,metalness:.36});
const clamp = T.MathUtils.clamp;
function lobe(detail:number,seed:number){
  const g=new T.IcosahedronGeometry(.5,detail),p=g.attributes.position,color:number[]=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const n=Math.sin(x*19+y*31-z*22+seed)*Math.cos(z*25-y*26+seed*.73);
    const f=1+n*.32;
    p.setXYZ(i,x*f+.08*y,z*.055+y*f,z*f+.12*x);
    const k=clamp(.85+y*.18+n*.12,0,1);
    color.push(k,k,k*.92+.05);
  }
  g.setAttribute('color',new T.Float32BufferAttribute(color,3));
  g.computeVertexNormals();
  const norm=g.attributes.normal,a=new T.Vector3(),b=new T.Vector3();
  for(let i=0;i<p.count;i++){
    a.fromBufferAttribute(p,i).normalize();b.fromBufferAttribute(norm,i);
    a.lerp(b,.34).normalize();norm.setXYZ(i,a.x,a.y,a.z);
  }
  return g;
}
const crown=[lobe(1,2),lobe(1,5),lobe(1,7)], branchlets=[lobe(0,2),lobe(0,3),lobe(0,7)];
const tex = (w:number,h:number,paint:(c:CanvasRenderingContext2D)=>void) => {
  const node=document.createElement('canvas'); node.width=w; node.height=h;
  paint(node.getContext('2d')!);
  const t=new T.CanvasTexture(node); t.colorSpace=T.SRGBColorSpace; t.anisotropy=4; return t;
};
function masonry(paving=false){
  const map=tex(256,256,c=>{
    c.fillStyle=paving?'#76665e':'#aca19a'; c.fillRect(0,0,256,256);
    for(let y=0;y<16;y++) for(let x=-1;x<4;x++){
      const n=(x*31+y*17+x*y*3+211)%27;
      c.fillStyle=paving?`rgb(${152+n},${95+n},${76+n})`:`rgb(${133+n},${71+n},${56+n})`;
      c.fillRect(x*64+(y%2)*32,y*16,62,14);
    }
    let n=183;
    for(let i=0;i<4600;i++){
      n=(Math.imul(n,1664525)+1013904223)>>>0;
      c.fillStyle=i%2?'#fff2d226':'#1f151d25'; c.fillRect(n&255,n>>>20&255,2,1);
    }
  });
  map.wrapS=map.wrapT=T.RepeatWrapping;
  return new T.MeshStandardMaterial({map,roughness:.88});
}
function storefrontGlass(){
  const map=tex(128,96,c=>{
    const depth=c.createLinearGradient(0,0,0,96);
    depth.addColorStop(0,'#677272');depth.addColorStop(.27,'#454747');
    depth.addColorStop(.48,'#a1a398');depth.addColorStop(1,'#5f5750');
    c.fillStyle=depth;c.fillRect(0,0,128,96);
    c.fillStyle='#746859';c.fillRect(6,65,116,21);c.fillRect(15,61,10,14);c.fillRect(58,56,14,25);
    c.fillStyle='#999383';c.fillRect(1,75,126,3);c.fillRect(14,65,15,2);c.fillRect(67,57,18,3);
    c.fillStyle='#c5c9c233';
    for(const n of [22,64,113]){
      c.beginPath();c.moveTo(n,0);c.lineTo(n+14,0);c.lineTo(n-19,96);c.lineTo(n-29,96);c.fill();
    }
  });
  return new T.MeshStandardMaterial({map,roughness:.40,metalness:.16,emissive:0x685f4c,emissiveMap:map,emissiveIntensity:.76});
}
const arch = (()=>{
  const s=new T.Shape();
  s.moveTo(-.5,0); s.lineTo(.5,0); s.lineTo(.5,.69);
  for(let i=1;i<=8;i++){const a=i*Math.PI/8;s.lineTo(.5*Math.cos(a),.69+.31*Math.sin(a))}
  s.closePath(); return new T.ShapeGeometry(s);
})();

class Art {
  root=new T.Group();
  private sets=new Map<T.BufferGeometry,Map<Material,{matrix:T.Matrix4;color:T.Color}[]>>();
  private object=new T.Object3D();
  mesh(g:T.BufferGeometry,m:Material,name=''){
    const mesh=new T.Mesh(g,m); mesh.name=name; mesh.receiveShadow=true; this.root.add(mesh); return mesh;
  }
  put(g:T.BufferGeometry,m:Material,x:number,y:number,z:number,w:number,h:number,d:number,color:number,yaw=0,rx=0){
    let group=this.sets.get(g); if(!group)this.sets.set(g,group=new Map());
    let rows=group.get(m); if(!rows)group.set(m,rows=[]);
    const a=this.object;
    a.position.set(x,y,z); a.rotation.set(rx,yaw,0,'YXZ'); a.scale.set(w,h,d); a.updateMatrix();
    rows.push({matrix:a.matrix.clone(),color:new T.Color(color)});
  }
  block(x:number,y:number,z:number,w:number,h:number,d:number,color:number,yaw=0,rx=0){
    this.put(box,plain,x,y,z,w,h,d,color,yaw,rx);
  }
  disc(x:number,y:number,z:number,w:number,h:number,color:number,m:Material=plain){
    this.put(cylinder,m,x,y,z,w,h,w,color);
  }
  finish(scene:T.Scene){
    for(const [g,group] of this.sets)for(const [m,rows] of group){
      const mesh=new T.InstancedMesh(g,m,rows.length);
      rows.forEach(({matrix,color},i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)});
      mesh.computeBoundingSphere(); mesh.receiveShadow=m===plain; this.root.add(mesh);
    }
    this.root.name='Bentonville Square landmarks'; scene.add(this.root);
  }
}

class Face {
  dx:number; dz:number; w:number; yaw:number;
  constructor(private a:Art,private p:P,q:P,private y:number){
    this.w=Math.hypot(q[0]-p[0],q[1]-p[1]);this.dx=(q[0]-p[0])/this.w;this.dz=(q[1]-p[1])/this.w;
    this.yaw=Math.atan2(-this.dz,this.dx);
  }
  at(u:number,y:number,o:number):[number,number,number]{
    return [this.p[0]+this.dx*u-this.dz*o,this.y+y,this.p[1]+this.dz*u+this.dx*o];
  }
  block(u:number,y:number,o:number,w:number,h:number,d:number,c:number,rx=0){
    this.a.block(...this.at(u,y,o),w,h,d,c,this.yaw,rx);
  }
  flat(u:number,y:number,o:number,w:number,h:number,c:number){
    this.a.put(panel,plain,...this.at(u,y,o),w,h,1,c,this.yaw);
  }
  band(y:number,h:number,d:number,c:number,o=d*.34){
    if(d<.23)this.flat(this.w/2,y,o+d*.5,this.w,h,c);
    else this.block(this.w/2,y,o,this.w+.04,h,d,c);
  }
  pane(u:number,y:number,o:number,w:number,h:number,color=dark,m:Material=glazing){
    this.a.put(panel,m,...this.at(u,y,o),w,h,1,color,this.yaw);
  }
  lancet(u:number,y:number,w:number,h:number,lit=false){
    this.a.put(arch,plain,...this.at(u,y-.13,.09),w+.36,h+.31,1,ivory,this.yaw);
    this.a.put(arch,glazing,...this.at(u,y,.115),w,h,1,lit?0xa9835a:dark,this.yaw);
    this.flat(u,y+h*.69,.139,w,.06,ivory);
    this.flat(u,y+h*.41,.138,.054,h*.8,ivory);
    this.flat(u-w*.24,y+h*.325,.137,.044,h*.65,ivory);
    this.flat(u+w*.24,y+h*.325,.137,.044,h*.65,ivory);
    this.block(u,y-.09,.13,w+.36,.13,.24,stone);
    this.flat(u,y+h+.105,.148,.23,.29,stone);
  }
  label(text:string,u:number,y:number,w:number,h:number,fg:string,bg?:string,offset=.22){
    const map=tex(512,96,c=>{
      if(bg){c.fillStyle=bg;c.fillRect(0,0,512,96);c.strokeStyle='#cbb994';c.lineWidth=3;c.strokeRect(4,4,504,88)}
      c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';c.font='bold 56px Georgia';c.fillText(text,256,50,486);
    });
    const m=this.a.mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:!bg,depthWrite:!!bg}),text);
    m.position.set(...this.at(u,y,offset));m.rotation.y=this.yaw;
  }
}

function shell(a:Art,f:Footprint,m:Material){
  const ring=f.p;
  const signed=ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p[0]*q[1]-p[1]*q[0]},0);
  const poly=signed<0?ring:[...ring].reverse();
  const floor=Math.min(...poly.map(([x,z])=>groundHeight(x,z)))-.04;
  const pos:number[]=[],uv:number[]=[];
  for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],u=Math.hypot(q[0]-p[0],q[1]-p[1])/1.38,v=f.h/1.11;
    pos.push(p[0],floor,p[1],q[0],floor,q[1],q[0],floor+f.h,q[1],p[0],floor,p[1],q[0],floor+f.h,q[1],p[0],floor+f.h,p[1]);
    uv.push(0,0,u,0,u,v,0,0,u,v,0,v);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  a.mesh(g,m).castShadow=true;
  const roof=new T.Shape(poly.map(p=>new T.Vector2(p[0],-p[1])));
  const r=a.mesh(new T.ShapeGeometry(roof),new T.MeshStandardMaterial({color:0x55524a,roughness:.99}));
  r.rotation.x=-Math.PI/2;r.position.y=floor+f.h-.05;r.castShadow=true;
  return poly.map((p,i)=>new Face(a,p,poly[(i+1)%poly.length],floor));
}

function courthouse(a:Art,f:Footprint){
  const faces=shell(a,f,new T.MeshStandardMaterial({color:stone,roughness:.85}));
  for(const face of faces){
    face.band(.45,.88,.22,0xa49c8e); face.band(1.14,.16,.27,ivory);
    for(let y=1.45;y<5.7;y+=.49)face.band(y,.034,.021,0xb1a18b,.023);
    face.band(5.95,.26,.31,ivory); face.band(6.21,.12,.26,0xb0a28f);
    face.band(f.h-1.72,.41,.43,ivory); face.band(f.h-1.47,.16,.61,0xa6a092);
    face.band(f.h-1.26,.21,.72,ivory); face.band(f.h-.05,.17,.38,stone);
    if(face.w<6||face.at(face.w/2,0,1)[0]>106)continue;
    const n=Math.round(face.w/4.6), stride=face.w/n;
    for(let i=0;i<n;i++){
      const u=(i+.5)*stride;
      face.lancet(u,1.32,1.92,3.55,i%4===1);
      face.lancet(u,6.51,2.03,4.15,i%5===2);
      if(i)face.block(i*stride,8.91,.10,.36,5.13,.25,ivory);
    }
    face.block(.27,8.91,.12,.47,5.13,.28,ivory);
    face.block(face.w-.27,8.91,.12,.47,5.13,.28,ivory);
    if(face.at(face.w/2,0,1)[0]>50&&face.at(face.w/2,0,1)[0]<53&&face.w>25){
      const u=face.w/2;
      face.block(u,f.h+.21,.04,5.8,.49,.34,ivory);
      face.label('BENTON COUNTY',u,f.h-.62,7.1,.64,'#5f584c');
      face.block(u,2.63,.19,1.34,2.52,.11,0x2b3834);
      face.block(u,2.65,.26,.067,2.51,.05,ivory);
      for(let i=0;i<5;i++)face.block(u,.12+i*.17,.42+(4-i)*.28,7.5,.24,.60,i%2?stone:mortar);
      for(const j of [-1,1]){
        face.block(u+j*3.55,1.06,1.48,.052,.07,1.96,iron);
        for(let i=0;i<3;i++)face.block(u+j*3.55,.62,1+i*.58,.052,.95,.052,iron);
      }
    }
  }
}

function museum(a:Art,f:Footprint,brick:Material,glass:Material){
  for(const face of shell(a,f,brick)){
    face.band(.32,.54,.15,0x744b40); face.band(.67,.09,.18,ivory);
    face.band(4.06,.42,.20,ivory); face.band(4.36,.12,.34,ivory);
    face.band(5.15,.065,.14,ivory); face.band(7.72,.065,.14,ivory);
    face.band(9.94,.30,.26,ivory);face.band(10.18,.20,.43,ivory);face.band(10.42,.25,.62,ivory);
    face.band(10.64,.16,.39,stone);
    const n=Math.max(1,Math.round(face.w/3.5)),at=face.at(face.w/2,0,2),front=at[0]>-45;
    if(face.w<1.65||(!front&&at[2]<20))continue;
    const stride=face.w/n;
    for(let i=.24;i<face.w-.13;i+=.47)face.flat(i,9.72,.15,.19,.28,0xcbb69f);
    for(let i=0;i<n;i++){
      const u=(i+.5)*stride,w=Math.min(1.42,stride*.55);
      for(const h of [5.19,7.76]){
        face.flat(u,h+.94,.078,w+.14,1.96,ivory);
        face.pane(u,h+.94,.15,w,1.77,i%4===1?0x866a50:dark);
        face.flat(u,h+.86,.174,w,.066,ivory);
        face.block(u,h+1.93,.116,w+.38,.125,.22,ivory);
        for(const j of [-1,1])face.flat(u+j*(w/2+.14),h+1.62,.067,.22,.18,ivory);
      }
      if(stride<2)continue;
      const g=stride*.76;
      face.flat(u,2.28,.055,g+.14,2.87,ivory);
      face.pane(u,2.28,.132,g,2.71,i%3===1?0x38545b:0xa07954,glass);
      face.flat(u,2.94,.169,g,.09,ivory);
      face.flat(u,2.28,.17,.08,2.74,ivory);
      if(front||i%3===0)face.flat(u,2.74,.18,g*.62,.06,amber);
      face.flat(u,.58,.19,g+.10,.14,ivory);
      if(front&&i%3===1){
        face.block(u,1.19,.17,.99,1.46,.092,0x465758);
        face.pane(u,1.31,.223,.75,1.26,0x776754,glass);
        face.flat(u,1.28,.234,.77,.065,ivory);
        face.block(u,3.07,.43,g*.81,.09,.76,0x223c49,.25);
      }
    }
    if(front&&face.w>10){
      face.label('TERRY BLOCK',face.w*.54,10.73,4.8,.53,'#3f4039','#dfd4bc');
      face.label('The Walmart Museum',face.w*.53,7.53,8.4,.65,'#f6ecd9','#314846');
    }
  }
}

function walton(a:Art,f:Footprint,main:boolean,glass:Material){
  for(const face of shell(a,f,new T.MeshStandardMaterial({color:ivory,roughness:.79}))){
    const far=face.at(face.w/2,0,3);
    face.band(.29,.54,.095,0xb7afa4); face.band(f.h-.05,.16,.19,0x9b433a);
    if(far[0]<-44||face.w<3)continue;
    const count=main?4:3;
    for(let i=0;i<count;i++){
      const u=(i+.5)*face.w/count;
      face.pane(u,4.55,.09,.72,1.35);face.flat(u,4.51,.12,.72,.055,ivory);
      face.flat(u,1.64,.039,face.w/count*.86,2.88,0xc2b6a2);
      face.pane(u,1.64,.13,face.w/count*.79,2.66,i%2?0xab7f55:0x4f6b65,glass);
      face.flat(u,1.66,.15,.064,2.68,ivory);
      face.flat(u,2.43,.155,face.w/count*.79,.083,ivory);
      face.flat(u,.37,.19,face.w/count*.84,.13,0xb0a28b);
    }
    face.block(face.w/2,3.25,.83,face.w,.08,1.51,0xa54236,.27);
    for(let u=.125;u<face.w;u+=.25){
      const w=Math.min(.25,face.w-u+.125);
      face.flat(u,3.00,1.56,w,.21,Math.round(u*4)%2?0xb34439:ivory);
    }
    if(main)face.label('WALTON’S',face.w*.5,3.89,face.w*.84,.62,'#9c2721');
    else face.label('5 & 10',face.w*.48,3.89,face.w*.72,.56,'#9c2721');
  }
}

function mainStreet(a:Art){
  const rackPath=new T.CatmullRomCurve3([
    [-.37,0],[-.37,.63],[-.26,.80],[.26,.80],[.37,.63],[.37,0]
  ].map(([x,y])=>new T.Vector3(x,y,0)),false,'centripetal');
  const rack=new T.TubeGeometry(rackPath,9,.027,4,false);
  for(const [x,z] of [[-42.8,14.4],[-42.8,13.15],[-42.85,-14.2]]){
    a.put(rack,plain,x,groundHeight(x,z)+.10,z,1,1,1,0x3c4645,1.2);
  }
  const x=-43.1,z=22.1,y=groundHeight(x,z)+.08;
  a.disc(x,y+.30,z,.26,.59,0x353d36);
  a.disc(x,y+1.86,z,.082,3.6,iron);
  a.disc(x,y+3.68,z,.32,.23,iron);
  a.disc(x,y+3.87,z,.26,.27,0xffffff,glow);
  a.disc(x,y+4.05,z,.35,.085,iron);
  for(const [text,h,angle] of [['N MAIN ST',2.74,0],['W CENTRAL AVE',2.46,Math.PI/2]] as const){
    const w=text.length*.112;
    a.block(x,y+h,z,w,.26,.092,0x305346,angle);
    const p=[x-Math.cos(angle)*w/2,z+Math.sin(angle)*w/2],q=[x+Math.cos(angle)*w/2,z-Math.sin(angle)*w/2];
    new Face(a,p,q,y+h).label(text,w/2,0,w*.91,.21,'#f9ecce',undefined,.048);
    new Face(a,q,p,y+h).label(text,w/2,0,w*.91,.21,'#f9ecce',undefined,.048);
  }
  const ux=-44.29,uz=16.3,uy=groundHeight(ux,uz);
  a.block(ux,uy+.64,uz,.24,.91,.53,0x65706a);
  a.block(ux+.13,uy+.84,uz,.03,.13,.26,0x898e7b);
  a.block(ux-.07,uy+1.35,uz+.21,.042,1.28,.045,0x726b60);
}

function square(a:Art){
  const paving=masonry(true);
  const cx=-1.75,cz=-4.8,y=groundHeight(cx,cz);
  const pos:number[]=[],uv:number[]=[],edges:number[]=[];
  const vertex=(arr:number[],x:number,z:number,h:number)=>arr.push(x,groundHeight(x,z)+h,z);
  const xy=(x:number,z:number)=>uv.push(x/1.9,z/.72);
  function strip(p:P,q:P,width:number){
    const d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(d<.02)return;
    const sx=(q[1]-p[1])/d,sz=(p[0]-q[0])/d;
    const quad=(arr:number[],w:number,h:number)=>{
      const [x,z]=p,[u,v]=q,b=w/2;
      for(const [X,Z] of [[x-sx*b,z-sz*b],[u-sx*b,v-sz*b],[u+sx*b,v+sz*b],[x-sx*b,z-sz*b],[u+sx*b,v+sz*b],[x+sx*b,z+sz*b]]){
        vertex(arr,X,Z,h);if(arr===pos)xy(X,Z);
      }
    };
    quad(edges,width+.35,.116);quad(pos,width,.122);
  }
  for(const r of map.roads){
    if(r.id<893581573||r.id>893581582||r.id===893581574)continue;
    const clamp=([x,z]:P)=>[Math.max(-27,Math.min(29,x)),Math.max(-26,Math.min(17,z))];
    for(let i=1;i<r.p.length;i++){
      strip(clamp(r.p[i-1]),clamp(r.p[i]),2.79);
    }
    for(const p of r.p.slice(1,-1)){
      const [x,z]=clamp(p);
      for(const [arr,rad,h] of [[edges,1.57,.116],[pos,1.395,.122]] as const)for(let j=0;j<12;j++){
        const t=j*Math.PI/6,u=(j+1)*Math.PI/6;
        for(const [X,Z] of [[x,z],[x+Math.cos(u)*rad,z+Math.sin(u)*rad],[x+Math.cos(t)*rad,z+Math.sin(t)*rad]]){
          vertex(arr,X,Z,h); if(arr===pos)xy(X,Z);
        }
      }
    }
  }
  const n=40,ring=(i:number,r:number)=>[cx+r*Math.cos(i*2*Math.PI/n),cz+r*Math.sin(i*2*Math.PI/n)];
  for(let i=0;i<n;i++){
    for(const [x,z] of [[cx,cz],ring(i+1,8.69),ring(i,8.69)]){vertex(pos,x,z,.13);xy(x,z)}
  }
  for(const [p,m] of [[pos,paving],[edges,new T.MeshStandardMaterial({color:0xc9b59b,roughness:.91})]] as const){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));if(p===pos)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();a.mesh(g,m,'Square brick walks');
  }
  const bowl = (g:T.BufferGeometry, m:Material,h:number)=>{
    const mesh=a.mesh(g,m,'Square fountain');mesh.position.set(cx,y+h,cz);return mesh;
  };
  for(let i=0;i<3;i++)bowl(new T.CylinderGeometry(4.88-i*.035,4.94-i*.035,.19,32,1,true),new T.MeshStandardMaterial({color:[0xa28e75,0xb59d83,0xa38f75][i]}),.23+i*.185);
  bowl(new T.LatheGeometry([new T.Vector2(4.49,.59),new T.Vector2(4.49,.78),new T.Vector2(4.71,.84),new T.Vector2(5,.78),new T.Vector2(5,.63),new T.Vector2(4.49,.59)],32),new T.MeshStandardMaterial({color:0xcbb598}),0);
  bowl(new T.CylinderGeometry(4.53,4.53,.035,32),water,.64);
  a.disc(cx,y+.72,cz,1.32,.17,0x8c8176);
  a.disc(cx,y+.93,cz,.43,.39,0xa99b8b);
  const spray = new T.MeshStandardMaterial({color:0x9ac4c2,emissive:0x3e6d6e,emissiveIntensity:.36,roughness:.33});
  const jets:T.BufferGeometry[]=[];
  for(let i=0;i<10;i++){
    const t=i*Math.PI/5,pts=Array.from({length:10},(_,j)=>{
      const k=j/9,d=.30+2.82*k;return new T.Vector3(cx+Math.sin(t)*d,y+.66+.46*(1-k)+1.28*Math.sin(k*Math.PI),cz+Math.cos(t)*d);
    });
    jets.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts),9,.023,3,false));
  }
  a.mesh(mergeGeometries(jets),spray);
  jets.forEach(g=>g.dispose());
  const bench=(x:number,z:number,angle:number)=>{
    const y=groundHeight(x,z),s=Math.sin(angle),c=Math.cos(angle);
    const b=(u:number,v:number,h:number,w:number,H:number,d:number,k:number,rx=0)=>a.block(x+c*u+s*v,y+h,z-s*u+c*v,w,H,d,k,angle,rx);
    for(const side of [-1,1]){
      b(side*.87,0,.24,.066,.45,.51,iron);b(side*.87,-.22,.52,.068,.91,.073,iron,.10);
      b(side*.87,.005,.66,.072,.065,.52,iron);
    }
    for(let i=0;i<4;i++)b(0,-.153+i*.104,.47,1.95,.045,.079,0x775341);
    for(let i=0;i<4;i++)b(0,-.267,.63+i*.091,1.95,.06,.048,0x775341);
  };
  for(const [x,z,t] of [[-10.3,-9.5,-1.09],[6.7,-9.9,1.05],[-9.4,1.6,-2.26],[5.9,2.9,2.33],[-20,14.5,Math.PI],[19,14.9,Math.PI],[-22,-17,-1.57],[17,-23,0]])bench(x,z,t);
  for(const [x,z] of [[-23,-19],[-23,13],[21,13],[21,-22],[-11,-1],[8,-10]]){
    const y=groundHeight(x,z);
    a.disc(x,y+.16,z,.42,.31,iron);a.disc(x,y+1.86,z,.145,3.55,iron);
    a.disc(x,y+3.67,z,.31,.16,iron);a.disc(x,y+3.92,z,.30,.40,0xffffff,glow);
    a.disc(x,y+4.13,z,.37,.09,iron);a.disc(x,y+4.22,z,.12,.14,iron);
    a.disc(x+.83,y+.34,z-.42,.49,.65,iron);a.disc(x+.83,y+.66,z-.42,.53,.08,0x33312b);
  }
  const trees=[[-18,-18,1,0],[-18,8,.9,1],[13,-18,1.15,2],[16,7,1,0],[-7,-21,.88,2],[6,11,.8,1],[-21,-9,1.12,0],[24,-12,.9,1]];
  const greens=[[0x4d663b,0x657e45,0x81924f],[0x416a47,0x59814f,0x728c54],[0x59663c,0x727c43,0x889451]];
  for(const [x,z,s,k] of trees){
    const y=groundHeight(x,z);
    a.disc(x,y+.12,z,3.05*s,.22,0x9f927b);
    a.disc(x,y+.25,z,2.85*s,.09,0x6e6547);
    const phase=(x*9+z*4)*.27, palette=greens[k];
    const width=[5.70,3.45,4.75][k]*s, height=[3.45,4.65,3.95][k]*s, base=[4.50,5.25,5.06][k]*s;
    a.disc(x,y+1.95*s,z,.38*s,3.55*s,0x594637);
    a.put(crown[k],leafLit,x,y+base,z,width,height,width*.91,palette[1],phase,.13);
    for(let j=0;j<8;j++){
      const t=j*2.4+phase,d=width*([.22,.37,.49][j%3]),h=base+height*([-.22,.03,.27][j%3]);
      const w=width*(.42+(j%4)*.08),H=height*(.52+j%3*.095);
      a.put(branchlets[j%3],leafLit,x+Math.sin(t)*d,h+y,z+Math.cos(t)*d,w,H,w*.83,palette[j%3],t,(j%4-1.5)*.16);
      if(j<2)a.put(twig,plain,x+Math.sin(t)*d*.36,y+2.88*s,z+Math.cos(t)*d*.36,.22*s,1.65*s,.22*s,0x67503b,t,.53);
    }
    for(let j=0;j<6;j++){
      const t=j*2.4,d=(.73+j%3*.215)*s,u=x+Math.sin(t)*d,v=z+Math.cos(t)*d;
      a.put(shrub,plain,u,y+.38,v,.44,.34,.43,0x778346,t);
      a.put(bloom,plain,u,y+.56,v,.17,.13,.17,[0xd96d66,0xe5d9b9,0xc15a67][j%3],t);
    }
  }
}

export function landmarks(scene:T.Scene):void{
  const art=new Art(), brick=masonry(), glass=storefrontGlass();
  for(const f of map.footprints){
    if(f.id===577226262)courthouse(art,f);
    else if(f.id===211198877){museum(art,f,brick,glass);mainStreet(art)}
    else if(f.id===799257711||f.id===642707241)walton(art,f,f.id===799257711,glass);
  }
  if(map.parks.some(p=>p.id===493572832))square(art);
  art.finish(scene);
}
