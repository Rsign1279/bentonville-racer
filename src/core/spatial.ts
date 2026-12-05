export interface Box {x:number;z:number;w:number;d:number}
export class SpatialHash {
  private cells=new Map<number,Box[]>(); private result={x:0,z:0,hit:false,nx:0,nz:0};
  private key(i:number,j:number){return (i+8192)*16384+j+8192}
  constructor(boxes:Box[]){for(const b of boxes) for(let i=Math.floor((b.x-b.w/2)/32);i<=Math.floor((b.x+b.w/2)/32);i++)for(let j=Math.floor((b.z-b.d/2)/32);j<=Math.floor((b.z+b.d/2)/32);j++){
    const k=this.key(i,j);let bucket=this.cells.get(k);if(!bucket)this.cells.set(k,bucket=[]);bucket.push(b);
  }}
  resolve(x:number,z:number,r:number){
    const q=this.result;q.x=x;q.z=z;q.hit=false;q.nx=q.nz=0;
    for(let i=Math.floor((x-r)/32);i<=Math.floor((x+r)/32);i++)for(let j=Math.floor((z-r)/32);j<=Math.floor((z+r)/32);j++){
      const bucket=this.cells.get(this.key(i,j));if(!bucket)continue;
      for(let k=0;k<bucket.length;k++){const b=bucket[k],dx=q.x-b.x,dz=q.z-b.z,px=b.w/2+r-Math.abs(dx),pz=b.d/2+r-Math.abs(dz);
        if(px<=0||pz<=0)continue;
        if(px<pz){q.nx=dx>=0?1:-1;q.x+=q.nx*px}else{q.nz=dz>=0?1:-1;q.z+=q.nz*pz}q.hit=true;
      }
    }return q;
  }
  occluded(x:number,z:number,tx:number,tz:number){const d=Math.hypot(tx-x,tz-z),n=Math.ceil(d/3);for(let i=1;i<n;i++){const px=x+(tx-x)*i/n,pz=z+(tz-z)*i/n;if(this.resolve(px,pz,.04).hit)return true}return false}
}
