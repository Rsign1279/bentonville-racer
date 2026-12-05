import {OzarkPad} from './gamepad';

export class Input {
  keys=new Set<string>(); dx=0;dy=0;
  readonly pad:OzarkPad;
  constructor(canvas:HTMLCanvasElement,press:(s:string)=>void,playing:()=>boolean){
    this.pad=new OzarkPad(press,playing);
    window.addEventListener('keydown',e=>{if ((e.target as HTMLElement)?.matches('input,select') && !playing()) return;
      if(playing()&&['Space','Tab','ArrowDown','ArrowUp'].includes(e.code))e.preventDefault();
      this.pad.keyboard();this.keys.add(e.code);if(!e.repeat)press(e.code);});
    window.addEventListener('keyup',e=>this.keys.delete(e.code));
    window.addEventListener('blur',()=>this.clear());
    canvas.addEventListener('click',()=>{if(playing())this.lock(canvas)});
    window.addEventListener('mousemove',e=>{if(playing()&&(document.pointerLockElement===canvas||((e.buttons&2)!==0&&e.target===canvas))){this.dx+=e.movementX;this.dy+=e.movementY;}});
    canvas.addEventListener('contextmenu',e=>{if(playing())e.preventDefault()});
  }
  lock(canvas:HTMLCanvasElement){if(document.pointerLockElement===canvas)return;try{canvas.requestPointerLock()?.catch(()=>{});}catch{}}
  down(k:string){return this.keys.has(k)}
  update(){this.pad.update()}
  get driving(){
    const w=this.pad.scheme==='controller';
    return {throttle:w?this.pad.throttle:+this.down('KeyW'),brake:w?this.pad.brake:+this.down('KeyS'),
      steer:w?this.pad.steer:+this.down('KeyD')-+this.down('KeyA'),handbrake:w?this.pad.handbrake:this.down('Space')||this.down('ShiftLeft')};
  }
  clear(){this.keys.clear();this.dx=this.dy=0;}
}
