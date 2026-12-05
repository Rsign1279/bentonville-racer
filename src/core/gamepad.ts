type Layout={name:string;steering:number;walk:number;lookX:number;lookY:number;throttle:number;brake:number;curve:number;stickDeadzone:number;triggerDeadzone:number;buttons:Readonly<Record<number,string>>};
const standard:Layout={
  name:'standard',steering:0,walk:1,lookX:2,lookY:3,throttle:7,brake:6,curve:1.45,stickDeadzone:.12,triggerDeadzone:.025,
  buttons:{0:'Space',1:'KeyF',2:'KeyR',3:'KeyC',4:'KeyE',8:'KeyM',9:'KeyP'},
};
const profiles=[
  {test:/xbox 360|xinput standard gamepad/i, layout:{...standard,name:'xinput-360'}},
  {test:/xbox (wireless|one|series)|045e/i, layout:{...standard,name:'xbox-modern'}},
];
const clip=(n:number,min=0,max=1)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):0;
const button=(p:Gamepad,i:number)=>clip(p.buttons[i]?.value??0);
const axis=(p:Gamepad,i:number)=>clip(p.axes[i]??0,-1,1);
function stick(x:number,y:number,deadzone:number,curve:number){
  const len=Math.hypot(x,y),gain=len>deadzone?clip((len-deadzone)/(1-deadzone))**curve/len:0;
  return [x*gain,y*gain];
}
function profile(p:Gamepad){return p.mapping==='standard'?(profiles.find(a=>a.test.test(p.id))?.layout??standard):null}
function pads(){try{return [...(navigator.getGamepads?.()??[])].filter((p):p is Gamepad=>!!p?.connected&&!!profile(p))}catch{return []}}
type Rumble={at:number;reason:'wall'|'traffic';strength:number;result:string};
export class OzarkPad{
  steer=0;walk=0;lookX=0;lookY=0;throttle=0;brake=0;handbrake=false;scheme:'keyboard'|'controller'='keyboard';
  name='';rumble:Rumble|null=null;
  private selected?:number;
  private previous=new Map<number,boolean[]>();
  private lastRumble=-Infinity;
  constructor(private action:(code:string)=>void,private playing:()=>boolean){}
  keyboard(){this.scheme='keyboard'}
  update(){
    this.steer=this.walk=this.lookX=this.lookY=this.throttle=this.brake=0;this.handbrake=false;
    const available=pads(),snapshot=available.map(p=>{
      const spec=profile(p)!;
      const [x,y]=stick(axis(p,spec.steering),axis(p,spec.walk),spec.stickDeadzone,spec.curve);
      const [cx,cy]=stick(axis(p,spec.lookX),axis(p,spec.lookY),.16,1.25);
      const throttle=clip((button(p,spec.throttle)-spec.triggerDeadzone)/(1-spec.triggerDeadzone));
      const brake=clip((button(p,spec.brake)-spec.triggerDeadzone)/(1-spec.triggerDeadzone));
      const pressed=p.buttons.map((_,i)=>button(p,i)>.5),before=this.previous.get(p.index)??[];
      const edges=pressed.flatMap((on,i)=>on&&!before[i]?[i]:[]);
      this.previous.set(p.index,pressed);
      return {p,spec,x,y,cx,cy,throttle,brake,pressed,edges,active:Math.hypot(x,y,cx,cy)>.025||throttle>.036||brake>.036||edges.length>0};
    });
    for(const i of this.previous.keys())if(!available.some(p=>p.index===i))this.previous.delete(i);
    if(this.selected!==undefined&&!available.some(p=>p.index===this.selected)){this.selected=undefined;this.scheme='keyboard';this.name=''}
    const active=snapshot.find(p=>p.active),current=active??snapshot.find(p=>p.p.index===this.selected);
    if(!current)return;
    if(active){this.selected=active.p.index;this.scheme='controller';this.name=active.spec.name}
    if(this.scheme!=='controller')return;
    const {x,y,cx,cy,throttle,brake,pressed,edges,spec}=current;
    this.steer=x;this.walk=-y;this.lookX=cx;this.lookY=cy;this.throttle=throttle;this.brake=brake;this.handbrake=!!pressed[0];
    if(!this.playing()){
      const root=document.querySelector<HTMLElement>('.oz-menu:not([hidden]), .oz-veil:not([hidden])');
      const buttons=Array.from(root?.querySelectorAll<HTMLElement>('button:not([disabled]),select:not([disabled])')??[]).filter(b=>b.getClientRects().length);
      const at=buttons.indexOf(document.activeElement as HTMLElement);
      if(edges.includes(12)||edges.includes(13)){
        const step=edges.includes(12)?-1:1;
        if(buttons.length)buttons[((at<0?(step>0?-1:0):at)+step+buttons.length)%buttons.length]?.focus();
      }
      if(edges.includes(0))(at>=0?buttons[at]:buttons[0])?.click();
      if(edges.includes(1)||edges.includes(9))this.action('KeyP');
      return;
    }
    for(const i of edges){const action=spec.buttons[i];if(action)this.action(action)}
  }
  impact(speed:number,reason:'wall'|'traffic'){
    if(this.scheme!=='controller')return;
    const now=performance.now();
    if(now-this.lastRumble<120&&this.rumble?.reason===reason)return;
    const p=pads().find(p=>p.index===this.selected);
    if(!p?.vibrationActuator?.playEffect)return;
    const strength=clip(speed*.086,.20,.9);
    const signal:Rumble={at:now,reason,strength,result:'requested'};
    this.lastRumble=now;this.rumble=signal;
    try{void p.vibrationActuator.playEffect('dual-rumble',{duration:140,strongMagnitude:strength,weakMagnitude:strength*.58}).then(v=>{signal.result=String(v)},()=>{signal.result='rejected'})}
    catch{signal.result='unsupported'}
  }
}
