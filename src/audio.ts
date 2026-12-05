export class Motor {
  private context?:AudioContext;
  private filter?:BiquadFilterNode;
  private mix?:GainNode;
  private first?:OscillatorNode;
  private second?:OscillatorNode;
  volume=.22;
  start(){
    if(this.context){if(this.context.state==='suspended')void this.context.resume().catch(()=>{});return}
    const C=window.AudioContext;if(!C)return;
    const c=new C(),first=c.createOscillator(),second=c.createOscillator(),f=c.createBiquadFilter(),mix=c.createGain();
    f.type='lowpass';f.frequency.value=190;mix.gain.value=0;first.type='sawtooth';second.type='triangle';
    first.connect(f);second.connect(f);f.connect(mix);mix.connect(c.destination);first.start();second.start();
    this.context=c;this.first=first;this.second=second;this.mix=mix;this.filter=f;
    if(c.state==='suspended')void c.resume().catch(()=>{});
  }
  update(rpm:number,speed:number,throttle:number,ev:boolean,mute:boolean){
    if(!this.context)return;
    const now=this.context.currentTime,rate=ev?57+speed*8.5:Math.max(19,rpm/31),cut=ev?420+speed*19:110+rpm*.12+throttle*160;
    this.first!.frequency.setTargetAtTime(rate,now,.055);this.second!.frequency.setTargetAtTime(rate*(ev?2:1.49),now,.055);
    this.filter!.frequency.setTargetAtTime(cut,now,.09);this.mix!.gain.setTargetAtTime(mute?0:this.volume*(ev?.033:.070)*(.4+throttle*.6),now,.12);
  }
}
