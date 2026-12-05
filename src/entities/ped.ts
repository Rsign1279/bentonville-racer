import {Models} from './models';
export const jackets=[0xe5933b,0xb8aaa0,0x456e70,0x995b50,0x7b8171,0xd0a568,0x69819a];
export const skins=[0xb98260,0xdca783,0x966247,0xe3ba92,0xa16c4e];
export class Ped {
  x=0;z=0;y=0;yaw=0;stride=0;pace=0;active=true;stun=0;crouch=false;rider=false;hero=false;cop=false;look=0;
  constructor(public variant=0){}
  animate(dt:number,speed:number){this.stride+=dt*speed*(this.rider?2:3.9);this.pace+=((Math.min(1,speed/2.4))-this.pace)*Math.min(1,dt*14)}
  draw(m:Models){
    if(!this.active)return;
    const phase=this.stride, swing=Math.sin(phase)*this.pace, bob=Math.abs(Math.cos(phase))*this.pace*.045;
    const pants=this.cop?0x242d3c:this.hero?0x333f42:0x45505a, shirt=this.cop?0x36495c:this.hero?0xc57236:jackets[this.variant%jackets.length],skin=skins[this.variant%skins.length];
    const drop=this.stun>0?-.65:this.crouch?-.3:0;
    m.at(this.x,this.y+drop+bob,this.z,this.yaw,this.stun>0?1.15:0);
    m.part('box',0,.99,0,.35,.28,.24,pants);
    m.part('box',0,1.29,.007,.43,.46,.29,shirt,this.crouch?.24:0);
    m.part('box',0,1.12,0,.426,.062,.294,this.hero?0x99623b:0x323c40);
    m.part('box',0,1.53,.025,.135,.1,.13,skin);
    m.part('round',0,1.685,.035,.15,.19,.14,skin);
    m.part('box',0,1.827,.016,.27,.12,.23,this.cop?0x222e3a:this.hero?0x31565a:0x493a2e);
    if(this.hero||this.cop)m.part('box',0,1.795,.135,.283,.035,.135,this.cop?0x222e3a:0x31565a);
    m.part('box',0,1.675,.165,.062,.065,.045,skin);
    if(this.hero){m.part('box',0,1.31,-.175,.325,.34,.14,0x31494b);m.part('box',-.134,1.37,.147,.044,.32,.018,0x365155);m.part('box',.134,1.37,.147,.044,.32,.018,0x365155);m.part('box',0,1.36,-.253,.16,.055,.014,0xe6bd76)}
    if(this.cop)m.part('lamp',.12,1.395,.157,.052,.068,.012,0xf4c15b);
    for(let s=-1;s<=1;s+=2){
      const hip=this.rider?-.88+swing*s*.38:-s*swing*(this.crouch?.35:.72)-(this.crouch?.65:0),knee=this.rider?1.34:this.crouch?1.1:Math.max(0,-s*Math.cos(phase))*.94*this.pace;
      const z1=-Math.sin(hip)*.39,y1=.92-Math.cos(hip)*.39,z2=z1-Math.sin(hip+knee)*.39,y2=y1-Math.cos(hip+knee)*.39;
      m.part('box',s*.108,(.92+y1)/2,z1/2,.17,.405,.195,pants,hip);
      m.part('box',s*.108,(y1+y2)/2,(z1+z2)/2,.14,.4,.155,pants,hip+knee);
      m.part('box',s*.109,y2-.045,z2+.052,.17,.115,.283,0x383736);
      const arm=this.rider?-1.04:s*swing*.62-(this.crouch?.4:.08),bend=arm-(this.rider?.32:.33+this.pace*.49),ay=1.447-Math.cos(arm)*.255,az=-Math.sin(arm)*.255;
      m.part('box',s*.271,(1.447+ay)/2,az/2,.142,.27,.159,shirt,arm);
      m.part('box',s*.271,ay-Math.cos(bend)*.107,az-Math.sin(bend)*.107,.12,.24,.123,skin,bend);
    }
  }
}
