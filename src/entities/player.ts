import {Input} from '../core/input';
import {angleDelta} from '../core/time';
import {Ped} from './ped';
export class Player extends Ped {
  vy=0;health=100; speed=0;
  constructor(){super(1);this.hero=true;this.reset()}
  reset(){this.x=7;this.z=33;this.y=0;this.yaw=-Math.PI/2;this.vy=0;this.health=100;this.rider=false;this.active=true}
  jump(){if(this.y<.01&&!this.crouch)this.vy=5.6}
  walk(dt:number,input:Input,heading:number){
    let f=+input.down('KeyW')-+input.down('KeyS'), l=+input.down('KeyA')-+input.down('KeyD');
    if(input.pad.scheme==='controller'){f=input.pad.walk;l=-input.pad.steer}
    const n=Math.hypot(f,l);if(n>1){f/=n;l/=n}
    this.crouch=input.down('ControlLeft')||input.down('ControlRight');
    this.speed=n?(this.crouch?1.55:input.down('ShiftLeft')||input.down('ShiftRight')?7.2:input.down('AltLeft')?2.15:4.15)*Math.min(1,n):0;
    const dx=(Math.sin(heading)*f+Math.cos(heading)*l), dz=(Math.cos(heading)*f-Math.sin(heading)*l);
    this.x+=dx*dt*this.speed;this.z+=dz*dt*this.speed;
    if(n)this.yaw+=angleDelta(this.yaw,Math.atan2(dx,dz))*Math.min(1,dt*18);
    this.y=Math.max(0,this.y+this.vy*dt);this.vy=this.y>0?this.vy-16*dt:0;this.animate(dt,this.speed);
  }
}
