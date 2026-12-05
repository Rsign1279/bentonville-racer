import {Models} from './models';
export function drawBike(m:Models,turn:number) {
  for(let s=-1;s<=1;s+=2){m.part('ring',0,.368,s*.65,.34,.34,.34,0x262b2a,0,Math.PI/2);m.part('wheel',0,.368,s*.65,.07,.29,.29,0x899590);m.part('wheel',0,.368,s*.65,.085,.24,.24,0x394b4b)}
  m.part('box',0,.56,0,.085,.085,1.32,0xe9a43d,-.13);
  m.part('box',0,.76,-.19,.085,.7,.1,0xce7d31,-.34);
  m.part('box',0,.81,.11,.085,.075,.9,0xffb34c,.14);
  m.part('box',0,.69,.56,.1,.79,.1,0x344744,-.19);
  m.part('box',0,1.06,-.29,.22,.07,.31,0x292e2c);
  m.part('box',0,1.13,.52,.65,.055,.07,0x475451,0,turn*.18);
}
