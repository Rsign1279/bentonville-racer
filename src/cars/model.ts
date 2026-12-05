import * as T from 'three';
import type {CarSpec} from './specs';
const box=new T.BoxGeometry(), wheel=new T.CylinderGeometry(1,1,1,16), metal=new T.MeshStandardMaterial({color:0x9eacaf,metalness:.82,roughness:.34}),
  tire=new T.MeshStandardMaterial({color:0x262a2d,roughness:.82}), chassis=new T.MeshStandardMaterial({color:0x202428,roughness:.49}),
  glass=new T.MeshStandardMaterial({color:0x2c414a,metalness:.37,roughness:.21}),
  lamp=new T.MeshStandardMaterial({color:0xffead1,emissive:0xffdc9f,emissiveIntensity:1.35,roughness:.31});
wheel.rotateZ(Math.PI/2);
const profile:number[][]=[[-.50,.87,.12],[-.43,.99,.38],[-.27,1,.46],[.23,1,.48],[.44,.93,.29],[.50,.82,.17]];
function shell(length:number,width:number,height:number,pattern:number[][]){
  const pos:number[]=[],ind:number[]=[];
  for(const [z,w,y] of pattern){
    const x=w*width*.5,Z=z*length,Y=y*height;
    pos.push(-x*.83,-.23,Z,-x,-.05,Z,-x*.95,Y-.06,Z,-x*.77,Y,Z,x*.77,Y,Z,x*.95,Y-.06,Z,x,-.05,Z,x*.83,-.23,Z);
  }
  for(let i=0;i<pattern.length-1;i++)for(let j=0;j<8;j++){
    const a=i*8+j,b=i*8+(j+1)%8;ind.push(a,b,a+8,b,b+8,a+8);
  }
  for(let j=1;j<7;j++){ind.push(0,j+1,j);const a=(pattern.length-1)*8;ind.push(a,a+j,a+j+1)}
  const g=new T.BufferGeometry().setIndex(ind);g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.computeVertexNormals();return g;
}
function part(root:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
  const a=new T.Mesh(box,m);a.position.set(x,y,z);a.scale.set(w,h,d);root.add(a);return a;
}
export function buildCar(spec:CarSpec){
  const root=new T.Group(),paint=new T.MeshStandardMaterial({color:spec.paint,roughness:.24,metalness:.55,side:T.DoubleSide}),
    brake=new T.MeshStandardMaterial({color:0x8a1d22,emissive:0xff2525,emissiveIntensity:.23,roughness:.33});
  const {length:l,width:w,height:h}=spec,truck=spec.shape==='truck',soft=spec.shape==='roadster';
  const body=new T.Mesh(shell(l,w,h,truck?[[-.5,.96,.27],[-.34,1,.54],[.26,.99,.55],[.5,.89,.30]]:profile),paint);body.castShadow=true;root.add(body);
  const cabShape=truck?[[-.24,.9,.47],[-.11,.82,.91],[.05,.74,1.04],[.33,.83,.48]]:soft?[[-.25,.77,.42],[-.15,.76,.70],[.12,.75,.76],[.28,.82,.44]]:[[-.31,.85,.34],[-.20,.81,.79],[.09,.78,.85],[.27,.88,.44]];
  const cabin=new T.Mesh(shell(l,w,h,cabShape),glass);root.add(cabin);
  const cap=part(root,paint,0,h*(truck?.94:soft?.72:.825),l*(truck?-.02:-.054),w*.68,.075,l*(truck?.12:.21));cap.rotation.x=truck?-.14:0;
  for(const s of [-1,1]){
    part(root,chassis,s*w*.49,-.09,0,.08,.16,l*.65);
    part(root,paint,s*w*.55,h*.52,l*.12,.23,.145,.24);
    part(root,lamp,s*w*.33,h*.19,l*.502,w*.28,.10,.042);
    part(root,brake,s*w*.33,h*.15,-l*.502,w*.26,.099,.04);
    part(root,metal,s*w*.45,h*.40,-l*.05,.04,.026,.17);
  }
  part(root,chassis,0,.04,l*.507,w*.76,.14,.055);part(root,metal,0,-.10,l*.502,w*.73,.062,.08);
  part(root,chassis,0,.015,-l*.505,w*.75,.18,.061);
  const cockpit=new T.Group();root.add(cockpit);cockpit.visible=false;
  part(cockpit,chassis,0,h*.44,l*.13,w*.88,.13,l*.19);
  part(cockpit,chassis,-w*.22,h*.35,-l*.05,w*.34,.54,.30);
  const steering=new T.Mesh(new T.TorusGeometry(.185,.029,6,19),chassis);steering.rotation.x=-.36;steering.position.set(-w*.22,h*.59,l*.13);cockpit.add(steering);
  const radius=truck?.435:soft?.293:spec.shape==='hatch'?.327:.349,rimW=truck?.21:.168;
  const wheels:T.Group[]=[];
  for(const front of [true,false])for(const s of [-1,1]){
    const g=new T.Group(),spin=new T.Group();g.userData.spin=spin;g.add(spin);root.add(g);
    g.position.set(s*w*.467,-.29,(front?1:-1)*spec.wheelbase*.5);
    const a=new T.Mesh(wheel,tire);a.scale.set(rimW*1.45,radius,radius);spin.add(a);
    const b=new T.Mesh(wheel,metal);b.scale.set(rimW*1.60,radius*.66,radius*.66);spin.add(b);
    const k=new T.Mesh(wheel,chassis);k.scale.set(rimW*1.71,radius*.21,radius*.21);spin.add(k);wheels.push(g);
  }
  return {root,paint,brake,body,cabin,cap,cockpit,steering,wheels,radius};
}
