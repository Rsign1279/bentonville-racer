import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {adapter,frames,launch,observe,start,state} from './browser.mjs';

const out=resolve(process.env.OUTPUT_DIR||'artifacts');
await mkdir(out,{recursive:true});
const selected=(process.env.PLAY_MISSIONS||'delivery,race,heist').split(',');
const mode=process.env.VERIFY_RENDERER||'hardware';
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
const gap=(s,x,z)=>Math.hypot(s.x-x,s.z-z);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const limits={delivery:180,race:100,heist:300};
const stashes=[35,30,45,45,40,65,65,50,85,75];

class Driver {
  held=new Set();
  escapedInCar=null;
  constructor(page,job){this.page=page;this.job=job;this.log=[];}
  state=()=>state(this.page);
  async keys(...want){
    for(const k of this.held)if(!want.includes(k)){await this.page.keyboard.up(k);this.held.delete(k)}
    for(const k of want)if(!this.held.has(k)){await this.page.keyboard.down(k);this.held.add(k)}
  }
  async wait(check,label,ms=4000){
    const end=Date.now()+ms;
    do {const s=await this.state();if(check(s))return s;await sleep(50)}while(Date.now()<end);
    throw Error(`Timeout: ${label}: ${JSON.stringify(await this.state())}`);
  }
  async event(label){
    const s=await this.state();
    const {x,z,vehicle,stars,cash,mission,speed,damage,clearTime,policeUnits,screen,interior}=s;
    const row={label,x,z,vehicle,stars,cash,phase:mission.phase,step:mission.step,left:mission.left,speed,damage,clearTime,policeUnits,screen,interior};
    this.log.push(row);console.log(this.job,label,`(${x.toFixed(1)},${z.toFixed(1)})`,`${stars}★`,`${cash}$`,`${mission.phase}/${mission.step}`,`${s.damage.toFixed(0)} damage`);
    return s;
  }
  async foot(x,z,{r=.8,sneak=false,carrySneak=false}={}){
    const steer=[['w'],['w','a'],['a'],['s','a'],['s'],['s','d'],['d'],['w','d']];
    let best=Infinity,progress=0,detourUntil=0,detourSide=1;
    try{
      while(true){
        const s=await this.state(),d=gap(s,x,z);
        if(d<r)return;
        if(s.screen!=='playing'||s.vehicle)throw Error(`Interrupted walking to ${x},${z}: ${JSON.stringify(s)}`);
        const now=s.mission.time;
        if(d<best-.15){best=d;progress=now}
        if(now-progress>7.5)throw Error(`Blocked on foot to ${x},${z}: ${JSON.stringify(s)}`);
        if(d>2&&now-progress>1.1&&now>detourUntil+1){detourUntil=now+.52;detourSide=-detourSide}
        const a=wrap(Math.atan2(x-s.x,z-s.z)-s.viewYaw+(now<detourUntil?detourSide*Math.PI/2:0));
        const keys=steer[(Math.round(a/(Math.PI/4))+8)%8].slice();
        if(sneak)keys.push('Control');else if(d>9)keys.push('Shift');else if(d<2.2)keys.push('Alt');
        await this.keys(...keys);await sleep(40);
      }
    }finally{await this.keys(...(carrySneak?['Control']:[]))}
  }
  async press(k){await this.page.keyboard.press(k)}
  async act(check,label){
    await this.press('f');return this.wait(check,label);
  }
  async mount(kind){
    await this.press('e');return this.wait(s=>s.vehicle===kind,`mounted ${kind}`,1600);
  }
  async leave(){
    await this.brake();
    await this.press('e');return this.wait(s=>!s.vehicle,'dismounted ride',1600);
  }
  async brake(){
    for(let i=0;i<100;i++){
      const s=await this.state();if(!s.vehicle||Math.abs(s.speed)<.62||s.screen!=='playing')break;
      await this.keys(s.speed>0?'s':'w','Space');await sleep(40);
    }
    await this.keys();
  }
  async ride(points,{limit=22,stop=true,allowResult=false,watchEscape=false,cautious=false,haltForWanted=false}={}){
    let i=0,best=Infinity,progress=Date.now(),reverseUntil=0,origin=null;
    const end=Date.now()+180000;
    try {
      while(i<points.length){
        const s=await this.page.evaluate(()=>({ ...window.__game.debug(),neighbors:window.__game.trafficAround?.() })),[x,z,r=4,max=limit]=points[i],d=gap(s,x,z),final=i===points.length-1;
        if(allowResult&&s.screen==='modal'&&s.modal==='result')return;
        if(s.screen!=='playing'||!s.vehicle||s.damage>=100)throw Error(`Interrupted driving to ${x},${z}: ${JSON.stringify(s)}`);
        if(haltForWanted&&s.stars)return i;
        if(watchEscape&&!this.escapedInCar&&s.stars===0&&Math.abs(s.speed)>.5){
          this.escapedInCar={x:s.x,z:s.z,vehicle:s.vehicle,speed:s.speed,odometer:s.odometer};await this.event('lost the pursuit while driving');
        }
        if(d<r&&(!final||!stop||Math.abs(s.speed)<1.15)){i++;best=Infinity;origin=[x,z];progress=Date.now();console.log(this.job,'waypoint',i,`(${s.x.toFixed(1)},${s.z.toFixed(1)})`,`${s.stars}★`,`${s.damage.toFixed(0)} dmg`);continue}
        if(d<best-.35){best=d;progress=Date.now()}
        if(Date.now()>end||Date.now()-progress>18500)throw Error(`Stuck on waypoint ${i+1}/${points.length} (${x},${z}): ${JSON.stringify(s)}`);
        let tx=x,tz=z;
        if(cautious){
          origin??=[s.x,s.z];const dx=x-origin[0],dz=z-origin[1],len=Math.hypot(dx,dz);
          if(len>10){const t=Math.min(1,Math.max(0,((s.x-origin[0])*dx+(s.z-origin[1])*dz)/(len*len))+9/len);tx=origin[0]+dx*t;tz=origin[1]+dz*t}
        }
        const angle=wrap(Math.atan2(tx-s.x,tz-s.z)-s.yaw),abs=Math.abs(angle),keys=[];
        if(i>0&&d>r&&abs>2.35&&Math.abs(s.speed)<3.5&&Date.now()-progress>2400&&Date.now()>reverseUntil+900)reverseUntil=Date.now()+1050;
        const reversing=Date.now()<reverseUntil;
        let target=final&&stop&&d<r?0:Math.min(max,abs>1.2?4.2:abs>.62?6.5:abs>.28?9.8:max,
          final&&stop?Math.sqrt(Math.max(0,d-r*.72)*12):Infinity);
        const sn=Math.sin(s.yaw),cs=Math.cos(s.yaw),speed=Math.abs(s.speed);
        for(const v of s.neighbors?.vehicles??[]){
          const dx=v.x-s.x,dz=v.z-s.z,ahead=dx*sn+dz*cs,side=dx*cs-dz*sn,along=v.vx*sn+v.vz*cs,cross=v.vx*cs-v.vz*sn;
          const futureSide=side+cross*Math.min(cautious?1.55:.60,Math.max(0,ahead)/Math.max(4,speed));
          if(ahead>0&&ahead<Math.max(cautious?16:10,speed*.62+6)&&(Math.abs(side)<(s.vehicle==='Bike'?1.7:2.15)||Math.abs(futureSide)<2.05))
            target=Math.min(target,Math.max(0,Math.min(along,12)+Math.max(0,ahead-4.8)*1.15));
        }
        for(const p of s.neighbors?.pedestrians??[]){
          const dx=p.x-s.x,dz=p.z-s.z,ahead=dx*sn+dz*cs;
          if(ahead>0&&ahead<Math.max(5,speed*.52+2)&&Math.abs(dx*cs-dz*sn)<1.82)
            target=Math.min(target,Math.max(0,(ahead-1.95)*1.7));
        }
        if(reversing)keys.push('s');
        else if(s.speed>target+(s.vehicle==='Bike'?2.6:1.25))keys.push(s.vehicle==='Bike'&&target>=1?'Space':'s');
        else if(s.speed<target-.25)keys.push(target>0?'w':s.speed>.55?'s':'Space');
        if(abs>.085&&target>0)keys.push((angle>0)!==reversing?'a':'d');
        await this.keys(...keys);await sleep(42);
      }
    }finally{await this.keys()}
    if(stop)await this.brake();
  }
  async saveMid(){
    await this.keys();
    const before=await this.state();assert.equal(before.mission.job,this.job);assert.ok(before.mission.left<limits[this.job]);
    await this.press('p');await this.wait(s=>s.screen==='pause','saved by pausing');
    await this.page.reload({waitUntil:'networkidle'});
    await this.page.getByRole('button',{name:'Continue game'}).click();
    const after=await this.wait(s=>s.screen==='playing'&&s.mission.job===this.job,'continued mid-contract');
    for(const key of ['job','phase','step','interior','taken'])assert.equal(after.mission[key],before.mission[key],key);
    assert.equal(after.cash,before.cash);assert.equal(after.vehicle,before.vehicle);assert.equal(after.stars,before.stars);
    assert.ok(gap(after,before.x,before.z)<.9,'save position');
    assert.ok(Math.abs(after.mission.left-before.mission.left)<1.25,'save timer');
    await this.event('save restored');
    return {phase:after.mission.phase,step:after.mission.step,vehicle:after.vehicle,interior:after.interior,timerBefore:before.mission.left,timerAfter:after.mission.left};
  }
  async result(title,before,delta,why){
    await this.keys();
    await this.page.getByRole('heading',{name:title,exact:true}).waitFor({timeout:7000});
    const description=await this.page.locator('[data-ui=card] p').innerText();
    assert.match(description,why);
    const s=await this.state(),added=s.mission.economy.collected&~before.mission.economy.collected;
    const pickups=stashes.reduce((sum,v,i)=>sum+((added&(1<<i))?v:0),0);
    assert.equal(s.cash-before.cash,delta+pickups,description);
    if(delta>0)assert.ok(description.includes(`+$${delta}`),description);
    await this.event(title);
    return {title,description,cashBefore:before.cash,cashAfter:s.cash,delta:s.cash-before.cash,contractAmount:delta,pickups};
  }
}

async function delivery(d){
  await d.foot(8,27);
  await d.act(s=>s.mission.job==='delivery','started Market Express');
  await d.foot(12,32.8,{r:2.2});await d.mount('Courier');
  await d.wait(s=>s.mission.phase==='route','secured dispatch cargo');
  await d.event('Courier mounted');
  await d.ride([[23,36.5,2.5,6],[49,38.8,4,9],[95,38.8,4,13]],{limit:13});
  const saved=await d.saveMid();
  const cash=await d.state();
  await d.ride([[260,38.6,7],[363,38.6,5,7],[372,47,4,7],[372.8,147,7],[372.8,260,7],[372.8,430,7],[372.8,545,5,7],[382,559.5,5,7],[421,561,6],[446,559.5,4,6]],{limit:13,cautious:true,allowResult:true});
  return {saved,result:await d.result('Market Express complete',cash,360,/Market order delivered/)};
}

async function race(d){
  for(const [x,z] of [[35,34],[62,36],[74,40],[75,75],[76.7,77.5]])await d.foot(x,z,{r:1.4});
  await d.act(s=>s.mission.job==='race','started Greenway Sprint');
  await d.foot(75,74,{r:2});await d.mount('Bike');
  await d.wait(s=>s.mission.phase==='route','started cycling');
  await d.ride([[74,41,3,8],[48,32,3,6],[46.6,-29,3,8],[75,-35,3,6],[76,-55,4]],{limit:11});
  await d.wait(s=>s.mission.step===1,'first gate registered');
  const saved=await d.saveMid(),cash=await d.state();
  await d.ride([[119,-175,3.6],[150,-327,3.6],[169,-439,3.3],[177.7,-464,2.4],[178,-485,3.6]],{limit:13,stop:false,allowResult:true});
  return {saved,result:await d.result('Greenway Sprint complete',cash,460,/All four trail gates cleared/)};
}

async function heist(d){
  for(const [x,z,r] of [[36,36,1.5],[36,-170,2],[36,-399,2],[36,-539,1.3],[194,-539,2],[375,-539,1.6],[422,-588,1.8],[421,-615,1.2]]){
    await d.foot(x,z,{r});await d.event('museum approach');
  }
  await d.foot(421,-644,{r:1});
  await d.act(s=>s.mission.job==='heist'&&s.mission.phase==='enter','accepted the Closing Bell contract');
  const enter=async()=>{await d.foot(427.7,-649.1,{r:.6});await d.act(s=>s.interior==='museum'&&s.mission.phase==='collect','entered the gallery')};
  await enter();await d.event('entered for detection check');
  const cash=await d.state();
  try{await d.foot(6380,6205.6,{r:.4})}catch(e){if((await d.state()).modal!=='result')throw e}
  await d.wait(s=>s.modal==='result','standing in patrol cone triggered failure',23000);
  const failed=await d.result('After the Closing Bell failed',cash,-90,/The gallery patrol identified you/);
  await d.page.screenshot({path:resolve(out,'contract-heist-detected.png')});
  await d.page.getByRole('button',{name:'Retry contract'}).click();
  await d.wait(s=>s.mission.job==='heist'&&s.mission.phase==='enter','restarted from staging marker');
  await enter();const saved=await d.saveMid();
  for(const [x,z] of [[6391.4,6212.5],[6391.4,6186.2],[6380.5,6185.5]])await d.foot(x,z,{r:.38,sneak:true,carrySneak:true});
  await d.act(s=>s.mission.phase==='leave'&&s.mission.taken,'took the print while sneaking');
  await d.event('print lifted');
  for(const [x,z] of [[6391.4,6186.2],[6391.4,6214.5],[6380,6214.8]])await d.foot(x,z,{r:.38,sneak:true,carrySneak:true});
  await d.keys();await d.act(s=>s.mission.phase==='escape'&&!s.interior&&s.stars===2,'exited under two stars');
  await d.event('two-star escape began');
  await d.foot(430.5,-644,{r:3.4});const mounted=await d.mount('Wagon');
  assert.equal(mounted.stars,2,'mounted the getaway Wagon under pursuit');
  await d.event('Wagon mounted under two stars');
  const escape={limit:23,stop:false,watchEscape:true};
  await d.ride([[438,-638,3,8],[478,-644,5],[510,-661,5,18],[523,-674,3,9],[526,-700,3,15],[526,-725,3,14]],escape);
  const loop=[[535,-736,3,8],[548,-736,3,8],[556,-725,3,8],[556,-705,3,12],[545,-694,3,8],[534,-693,3,8],[525,-703,3,8],[526,-725,3,11]];
  for(let lap=0;lap<3&&(await d.state()).stars;lap++){
    await d.ride(loop,escape);await d.event('drove behind cover');
  }
  const s=await d.event('vehicle escape cleared');
  assert.equal(s.stars,0,'police lost before receiver');
  assert.equal(d.escapedInCar?.vehicle,'Wagon','lost the wanted level while moving in the Wagon');
  assert.ok(d.escapedInCar.odometer>30,'escape involved driving');
  const receiver=[
    [535,-736,3,8],[547,-737,3,8],[560,-728,3,9],[566,-711,4,10],[565,-673,4,14],[551,-646,4,14],[528,-631,4,14],[500,-618,4,14],
    [462,-596,4,14],[432,-583,4,12],[402,-565,4,11],[376,-540,4,8],
    [372.9,-522,4,8],[372.9,-414,4],[372.9,-392,5,7],[372.9,-243,4],[372.9,-219,5,7],[372.9,-94,4],
    [365,-85.2,3,7],[200,-85.1,3],[183,-84.8,3,7],[173,-72,4,7],[173,-49,4],[173,-26,4,7],[173,27,4],[173,46,5,7],
    [173,90,4],[173,113,5,7],[173,152,5],[165,164,4,8],[147,169,4,8],
  ];
  const interrupted=await d.ride(receiver,{limit:13,allowResult:true,cautious:true,haltForWanted:true});
  let receiverMode='Wagon';
  if(typeof interrupted==='number'){
    await d.event('a new road incident interrupted the receiver drive');
    await d.leave();receiverMode='on foot after driving escape';
    const footRoute=receiver.slice(interrupted);
    for(const [x,z] of footRoute){
      try{await d.foot(x,z,{r:2})}catch(e){if((await d.state()).modal==='result')break;throw e}
    }
  }
  return {saved,failed,escape:{mountedStars:mounted.stars,...d.escapedInCar},receiverMode,result:await d.result('After the Closing Bell complete',s,920,/receiver signed for the print/)};
}

const jobs={delivery,race,heist},summary={mode,contracts:{}};
const browser=await launch(mode);
try {
  for(const job of selected){
    assert.ok(job in jobs,`Unknown contract: ${job}`);
    const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
    const observer=observe(page),driver=new Driver(page,job),report={};
    try{
      await start(page);
      assert.equal(await page.evaluate(()=>typeof window.__game.travel),'undefined','playthrough cannot use staging hooks');
      await frames(page,15);report.adapter=await adapter(page);
      Object.assign(report,await jobs[job](driver));
      await page.screenshot({path:resolve(out,`contract-${job}-complete.png`)});
      observer.assertClean();
    } catch(e){
      process.exitCode=1;report.failure=String(e);report.finalState=await driver.state().catch(()=>null);
      console.error(e);
      await page.screenshot({path:resolve(out,`contract-${job}-failure.png`),timeout:5000}).catch(()=>{});
    } finally {
      report.events=driver.log;report.errors=observer.errors;report.externalRequests=observer.externalRequests;
      summary.contracts[job]=report;await writeFile(resolve(out,`contract-${job}.json`),JSON.stringify(report,null,2));await page.close();
    }
  }
}finally{
  await writeFile(resolve(out,'playthroughs.json'),JSON.stringify(summary,null,2));await browser.close();
}
