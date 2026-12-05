import * as T from 'three';
type Shape='box'|'round'|'wheel'|'ring'|'lamp';
const paint=new T.MeshLambertMaterial({color:0xffffff});
const glow=new T.MeshBasicMaterial({color:0xffffff});
export class Models {
  private batches:Record<Shape,T.InstancedMesh>;
  private counts:Record<Shape,number>={box:0,round:0,wheel:0,ring:0,lamp:0};
  private local=new T.Object3D();private root=new T.Object3D();private mx=new T.Matrix4();private color=new T.Color();
  constructor(scene:T.Scene){
    const wheel=new T.CylinderGeometry(1,1,1,12);wheel.rotateZ(Math.PI/2);
    this.batches={box:new T.InstancedMesh(new T.BoxGeometry(),paint,2400),round:new T.InstancedMesh(new T.SphereGeometry(1,8,6),paint,500),wheel:new T.InstancedMesh(wheel,paint,400),ring:new T.InstancedMesh(new T.TorusGeometry(1,.13,5,20),paint,100),lamp:new T.InstancedMesh(new T.BoxGeometry(),glow,600)};
    for(const batch of Object.values(this.batches)){batch.count=0;batch.frustumCulled=false;batch.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(batch)}
  }
  begin(){this.counts.box=this.counts.round=this.counts.wheel=this.counts.ring=this.counts.lamp=0}
  at(x:number,y:number,z:number,yaw:number,lean=0){this.root.position.set(x,y,z);this.root.rotation.set(0,yaw,lean,'YXZ');this.root.updateMatrix()}
  part(type:Shape,x:number,y:number,z:number,w:number,h:number,d:number,tint:number,rx=0,ry=0,rz=0){
    const i=this.counts[type]++,b=this.batches[type];if(i>=b.instanceMatrix.count)throw new Error('Entity batch capacity exceeded: '+type);
    this.local.position.set(x,y,z);this.local.scale.set(w,h,d);this.local.rotation.set(rx,ry,rz,'YXZ');this.local.updateMatrix();
    this.mx.multiplyMatrices(this.root.matrix,this.local.matrix);b.setMatrixAt(i,this.mx);this.color.setHex(tint);b.setColorAt(i,this.color);
  }
  finish(){this.flush('box');this.flush('round');this.flush('wheel');this.flush('ring');this.flush('lamp')}
  private flush(type:Shape){const b=this.batches[type],n=this.counts[type];b.count=n;if(!n)return;
    b.instanceMatrix.clearUpdateRanges();b.instanceMatrix.addUpdateRange(0,n*16);b.instanceMatrix.needsUpdate=true;
    if(b.instanceColor){b.instanceColor.clearUpdateRanges();b.instanceColor.addUpdateRange(0,n*3);b.instanceColor.needsUpdate=true}
  }
}
