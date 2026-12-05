import {STEP} from './time';
export class Loop {
  frames=0; average=0;
  private buf = new Float64Array(120); private sum=0; private acc=0; private last=0;
  constructor(private tick:(dt:number)=>void, private draw:(dt:number)=>void) {}
  start(){ requestAnimationFrame(this.frame); }
  private frame=(t:number)=>{
    const ms=this.last ? t-this.last : 16.67; this.last=t;
    const i=this.frames%120; this.sum+=ms-this.buf[i];this.buf[i]=ms;this.frames++;
    this.average=this.sum/Math.min(120,this.frames);
    const elapsed=Math.min(.25,ms*.001);this.acc+=elapsed;
    while(this.acc>=STEP){this.tick(STEP);this.acc-=STEP}
    this.draw(elapsed);requestAnimationFrame(this.frame);
  };
}
