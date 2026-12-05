import * as T from 'three';
import {groundHeight,map} from './world/layout';

export type EventMode='drive'|'sprint'|'circuit'|'drift';
const route=[[-47.5,29.25],[-34.6,29.35],[-34.45,1],[-34.15,-38.97],[-95.68,-40],[-156.3,-41],[-157.35,-5],[-158.23,28.39],[-113.31,28.74],[-72,29],[-47.5,29.25]];
const sprint=[...route.slice(1,9),[-72,29],[-46,29.3]];
const lime=0xdeff65;
export const eventNames:Record<EventMode,string>={drive:'Free drive',sprint:'Square sprint',circuit:'Square circuit',drift:'Drift session'};
export class Race {
  mode:EventMode='drive';elapsed=0;index=0;lap=1;points=0;chain=0;finished=false;countdown=0;best=0;
  readonly gate:T.Group;
  private ctx:CanvasRenderingContext2D;
  private previous=0;
  private wasInside=false;
  private mapLayer:HTMLCanvasElement;
  constructor(scene:T.Scene,private mini:HTMLCanvasElement,private note:(s:string)=>void){
    this.ctx=mini.getContext('2d')!;this.mapLayer=document.createElement('canvas');this.mapLayer.width=mini.width;this.mapLayer.height=mini.height;
    const c=this.mapLayer.getContext('2d')!;c.fillStyle='#151d22';c.fillRect(0,0,mini.width,mini.height);c.beginPath();
    for(const r of map.roads)if(r.p.some(([x,z])=>Math.abs(x)<310&&Math.abs(z)<180)){
      r.p.forEach(([x,z],i)=>{const [u,v]=this.project(x,z);if(!i)c.moveTo(u,v);else c.lineTo(u,v)});
    }
    c.lineWidth=1.45;c.strokeStyle='#617174';c.stroke();
    const park=map.parks.find(p=>p.square)!; c.beginPath();park.p.forEach(([x,z],i)=>{const [u,v]=this.project(x,z);if(i)c.lineTo(u,v);else c.moveTo(u,v)});c.closePath();c.fillStyle='#435039';c.fill();
    this.gate=new T.Group();
    const glow=new T.MeshBasicMaterial({color:lime,toneMapped:false}),pole=new T.CylinderGeometry(.065,.10,3.1,8);
    for(const sign of [-1,1]){const p=new T.Mesh(pole,glow);p.position.set(0,1.56,sign*3.6);this.gate.add(p)}
    const line=new T.Mesh(new T.BoxGeometry(.15,.15,7.3),glow);line.position.y=3.14;this.gate.add(line);
    this.gate.visible=false;scene.add(this.gate);
  }
  private project(x:number,z:number){return [this.mini.width*.67+x*.55,this.mini.height*.52+z*.55]}
  private get nodes(){return this.mode==='sprint'?sprint:route.slice(1)}
  set(mode:EventMode){
    this.mode=mode;this.elapsed=this.index=this.points=this.chain=this.previous=0;this.lap=1;this.finished=false;this.countdown=mode==='drive'?0:2.9;this.wasInside=false;
    this.best=0;
    try{this.best=Number(localStorage.getItem(`square.best.${mode}`))||0}catch{}
    this.place();
  }
  private place(){
    this.gate.visible=!this.finished&&(this.mode==='sprint'||this.mode==='circuit');
    if(!this.gate.visible)return;
    const [x,z]=this.nodes[this.index],prev=this.index?this.nodes[this.index-1]:route[0];
    this.gate.position.set(x,groundHeight(x,z)+.08,z);
    this.gate.rotation.y=-Math.atan2(z-prev[1],x-prev[0]);
  }
  update(dt:number,x:number,z:number,speed:number,lateral:number){
    if(this.mode==='drive'||this.finished)return;
    if(this.countdown>0){this.countdown=Math.max(0,this.countdown-dt);return}
    this.elapsed+=dt;
    if(this.mode==='drift'){
      const slip=Math.asin(Math.min(1,Math.abs(lateral)/Math.max(.01,speed)));
      if(speed>6&&slip>.15&&slip<1.18){this.previous=0;this.chain+=dt*(22+speed*4)*(.5+slip)}
      else {this.previous+=dt;if(this.previous>.65||speed<3){this.points+=this.chain;this.chain=0}}
      if(this.elapsed>=45){this.points+=this.chain;this.chain=0;this.end()}
      return;
    }
    const [gx,gz]=this.nodes[this.index],inside=Math.hypot(x-gx,z-gz)<(this.index===this.nodes.length-1?5:6.3);
    if(inside&&!this.wasInside){
      if(++this.index===this.nodes.length){
        if(this.mode==='circuit'&&this.lap<2){this.index=0;this.lap++;this.note('Lap 2 / 2')}
        else this.end();
      }
      this.place();
    }
    this.wasInside=inside;
  }
  private end(){
    this.finished=true;const value=this.mode==='drift'?Math.floor(this.points):this.elapsed;
    if(!this.best||(this.mode==='drift'?value>this.best:value<this.best)){
      this.best=value;try{localStorage.setItem(`square.best.${this.mode}`,String(value))}catch{}
      this.note(`New personal best · ${this.result}`);
    }else this.note(`Finished · ${this.result}`);
  }
  get result(){return this.mode==='drift'?`${Math.floor(this.points)} pts`:`${this.elapsed.toFixed(2)} s`}
  get status(){
    if(this.mode==='drive')return 'Free drive · Downtown Square';
    if(this.countdown>0)return `${eventNames[this.mode]} · ${Math.ceil(this.countdown)}`;
    if(this.finished)return `${eventNames[this.mode]} · ${this.result}`;
    if(this.mode==='drift')return `${Math.ceil(Math.max(0,45-this.elapsed))} s · ${Math.floor(this.points)} + ${Math.floor(this.chain)} pts`;
    return `${this.mode==='circuit'?`Lap ${this.lap}/2 · `:''}${Math.min(this.index+1,this.nodes.length)}/${this.nodes.length} · ${this.elapsed.toFixed(1)} s`;
  }
  draw(x:number,z:number,yaw:number){
    const c=this.ctx;c.clearRect(0,0,this.mini.width,this.mini.height);c.drawImage(this.mapLayer,0,0);
    if(this.mode==='sprint'||this.mode==='circuit'){
      c.beginPath();[route[0],...this.nodes].forEach(([x,z],i)=>{const [u,v]=this.project(x,z);if(i)c.lineTo(u,v);else c.moveTo(u,v)});c.strokeStyle='#cfe78c';c.lineWidth=2.4;c.stroke();
      if(!this.finished){const [u,v]=this.project(...this.nodes[this.index] as [number,number]);c.fillStyle='#efffc7';c.beginPath();c.arc(u,v,3.8,0,Math.PI*2);c.fill()}
    }
    const [u,v]=this.project(x,z);
    c.save();c.translate(Math.min(this.mini.width-4,Math.max(4,u)),Math.min(this.mini.height-4,Math.max(4,v)));c.rotate(-yaw);c.fillStyle='#fff';c.beginPath();c.moveTo(0,6);c.lineTo(-4,-4);c.lineTo(0,-2);c.lineTo(4,-4);c.closePath();c.fill();c.restore();
  }
}
