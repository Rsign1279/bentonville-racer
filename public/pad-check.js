(() => {
  const key = 'ozark-after-hours.pad-check.v1';
  const $ = id => document.getElementById(id);
  const make = (id,label,index,direction) => ({id,label,index,direction});
  const checks = [
    make('lsUp','Left stick up',1,-1),make('lsDown','Left stick down',1,1),
    make('lsLeft','Left stick left',0,-1),make('lsRight','Left stick right',0,1),
    make('rsUp','Right stick up',3,-1),make('rsDown','Right stick down',3,1),
    make('rsLeft','Right stick left',2,-1),make('rsRight','Right stick right',2,1),
    make('lt','LT · left trigger',6,'trigger'),make('rt','RT · right trigger',7,'trigger'),
    ...[[0,'A'],[1,'B'],[2,'X'],[3,'Y'],[4,'LB'],[5,'RB'],[12,'D-pad up'],[13,'D-pad down'],
      [14,'D-pad left'],[15,'D-pad right'],[9,'Start / Menu'],[8,'Back / View'],[10,'Left stick click'],[11,'Right stick click']]
      .map(([index,label])=>make(`b${index}`,label,index,'button')),
    make('rumble','Rumble',null,'rumble')
  ];
  let data;
  try {data=JSON.parse(localStorage.getItem(key)||'null')} catch {}
  if(data?.version!==1||!Array.isArray(data.devices)||!Array.isArray(data.connections))data={version:1,devices:[],connections:[]};
  const rows=new Map();
  for(const c of checks){
    const li=document.createElement('li'),mark=document.createElement('span'),label=document.createElement('strong'),value=document.createElement('output');
    li.dataset.input=c.id;mark.className='mark';mark.setAttribute('aria-hidden','true');label.textContent=c.label;
    li.append(mark,label,value);$('checks').append(li);rows.set(c.id,{li,mark,value});
  }
  let current=null,lastSeen=null,currentId=null,lastDraw=0,lastSaved=0,dirty=false,awaiting=null;
  const seenSlots=new Map();
  const iso=()=>new Date().toISOString(),fmt=n=>Number.isFinite(n)?n.toFixed(3):'—';
  const rounded=n=>Number.isFinite(n)?Number(n.toFixed(3)):0;
  const identity=p=>`${p.id}:${p.mapping}:${p.axes.length}:${p.buttons.length}`;
  function persist(force=false){
    if(!dirty)return;
    const now=performance.now();if(!force&&now-lastSaved<350)return;
    lastSaved=now;
    try{localStorage.setItem(key,JSON.stringify(data));dirty=false}
    catch{$('action').textContent='Browser storage is unavailable. Export this session before closing.'}
  }
  function changed(force=false){dirty=true;persist(force)}
  function connection(type,p,d){
    data.connections.push({type,at:iso(),device:d.key,index:p.index,mapping:p.mapping,axes:p.axes.length,buttons:p.buttons.length,transport:d.transport});
    changed(true);
  }
  function process(p,d){
    const at=iso(),a=Array.from(p.axes,rounded),b=Array.from(p.buttons,x=>rounded(x.value));
    const range=(values, ranges)=>values.forEach((v,i)=>{
      const r=ranges[i]??(ranges[i]={low:v,high:v});
      if(v<r.low){r.low=v;dirty=true}
      if(v>r.high){r.high=v;dirty=true}
    });
    range(a,d.axes);range(b,d.buttons);
    if(p.mapping!=='standard')return;
    for(const c of checks){
      if(c.direction==='rumble')continue;
      let e=d.inputs[c.id];
      if(typeof c.direction==='number'){
        const v=a[c.index]??0;
        if(v*c.direction>Math.max(0,(e?.peak??0)*c.direction)){e={...e,peak:v,index:c.index};d.inputs[c.id]=e;dirty=true}
        if(e&&!e.recordedAt&&e.peak*c.direction>=.65){e.recordedAt=at;changed(true)}
      }else if(c.direction==='button'){
        const v=b[c.index]??0;
        if(!e?.recordedAt&&v>=.55){d.inputs[c.id]={peak:v,index:c.index,recordedAt:at};changed(true)}
      }else{
        const v=b[c.index]??0;
        if(!e)e=d.inputs[c.id]={index:c.index,low:v,high:v,mid:false};
        if(v<e.low){e.low=v;dirty=true}
        if(v>e.high){e.high=v;dirty=true}
        if(!e.mid&&v>.07&&v<.93){e.mid=true;dirty=true}
        if(!e.recordedAt&&e.low<=.045&&e.high>=.95&&e.mid){e.recordedAt=at;changed(true)}
      }
    }
  }
  function render(){
    const p=current?.pad,d=current?.info;
    $('device').textContent=p?`${p.id||'Unidentified controller'} · ${p.mapping||'nonstandard mapping'} · ${p.axes.length} axes / ${p.buttons.length} buttons · ${d.transport||'transport not exposed by browser'}`:lastSeen?`Controller disconnected. Last saved: ${lastSeen.id}. Reconnect to continue.`:'Waiting for a controller…';
    $('rumble').disabled=!p;
    $('axes').textContent=p?p.axes.map((x,i)=>`axis ${String(i).padStart(2)}   ${fmt(x)}`).join('\n'):'—';
    $('buttons').textContent=p?p.buttons.map((x,i)=>`button ${String(i).padStart(2)}  ${fmt(x.value)} ${x.pressed?'pressed':''}`).join('\n'):'—';
    const active=d??lastSeen??data.devices.at(-1);
    let total=0;
    for(const c of checks){
      const e=active?.inputs[c.id],row=rows.get(c.id),ok=!!e?.recordedAt;
      if(ok)total++;
      row.li.classList.toggle('seen',ok);row.mark.textContent=ok?'✓':'○';row.li.setAttribute('aria-label',`${c.label}: ${ok?'recorded':'not yet recorded'}`);
      if(c.direction==='rumble')row.value.textContent=ok?'felt':e?.result??'—';
      else if(c.direction==='trigger')row.value.textContent=`B${c.index} ${fmt(p?.buttons[c.index]?.value)} · ${fmt(e?.low)}–${fmt(e?.high)}`;
      else if(c.direction==='button')row.value.textContent=`B${c.index} ${fmt(p?.buttons[c.index]?.value)}`;
      else row.value.textContent=`A${c.index} ${fmt(p?.axes[c.index])} / ${fmt(e?.peak)}`;
    }
    const complete=total===checks.length,progress=$('progress');
    progress.textContent=complete?'All inputs recorded. You can close this tab.':`${total} / ${checks.length} recorded`;
    progress.classList.toggle('complete',complete);
  }
  function frame(now){
    let pads=[];try{pads=Array.from(navigator.getGamepads?.()??[]).filter(p=>p?.connected)}catch{}
    for(const p of pads){
      const key=identity(p);let d=data.devices.find(x=>x.key===key);
      if(!d){
        const transport=/^(usb|bluetooth)$/i.test(p.transport??'')?p.transport:null;
        d={key,id:p.id||'Unidentified',mapping:p.mapping,axesCount:p.axes.length,buttonsCount:p.buttons.length,transport,firstSeen:iso(),axes:[],buttons:[],inputs:{}};
        data.devices.push(d);changed(true);
      }
      const was=seenSlots.get(p.index);
      if(was?.info.key!==key){if(was)connection('disconnect',was.pad,was.info);connection('connect',p,d)}
      const pBefore=was?.snapshot;
      const signal=(!pBefore||p.buttons.some((b,i)=>Math.abs(b.value-(pBefore.buttons[i]??0))>.12)||p.axes.some((a,i)=>Math.abs(a-(pBefore.axes[i]??0))>.16));
      if(currentId===null||signal)currentId=p.index;
      seenSlots.set(p.index,{pad:p,info:d,snapshot:{axes:[...p.axes],buttons:p.buttons.map(b=>b.value)}});
      process(p,d);
    }
    for(const [i,d] of seenSlots)if(!pads.some(p=>p.index===i)){
      connection('disconnect',d.pad,d.info);seenSlots.delete(i);
      if(currentId===i){lastSeen=d.info;currentId=null}
    }
    current=seenSlots.get(currentId)??seenSlots.values().next().value??null;
    if(current)lastSeen=current.info;
    if(now-lastDraw>80){lastDraw=now;render()}
    persist();requestAnimationFrame(frame);
  }
  $('rumble').onclick=async()=>{
    const p=current?.pad,d=current?.info;if(!p||!d)return;
    const actuator=p.vibrationActuator;
    const entry={at:iso(),result:'not supported'};d.rumbleTests??=[];d.rumbleTests.push(entry);changed(true);
    $('yes').hidden=$('no').hidden=true;
    if(!actuator?.playEffect){$('action').textContent='This browser or controller doesn’t expose a rumble actuator.';return}
    try{
      entry.result=await actuator.playEffect('dual-rumble',{startDelay:0,duration:320,weakMagnitude:.67,strongMagnitude:.86});
      awaiting={entry,d};
      $('action').textContent='The vibration request finished. Did you feel it?';$('yes').hidden=$('no').hidden=false;
    }catch(e){entry.result='rejected';$('action').textContent='Rumble was rejected. Keep the page focused and try again.'}
    changed(true);
  };
  function confirmRumble(yes){
    if(!awaiting)return;
    const {entry,d}=awaiting;entry.felt=yes;
    if(yes)d.inputs.rumble={result:entry.result,recordedAt:iso()};
    awaiting=null;changed(true);$('yes').hidden=$('no').hidden=true;
    $('action').textContent=yes?'Vibration confirmed.':'No vibration felt. You can retry.';
  }
  $('yes').onclick=()=>confirmRumble(true);$('no').onclick=()=>confirmRumble(false);
  const json=()=>JSON.stringify(data,null,2);
  $('download').onclick=()=>{
    persist(true);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json()],{type:'application/json'}));a.download='ozark-pad-check.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  $('copy').onclick=async()=>{
    persist(true);
    try{await navigator.clipboard.writeText(json());$('action').textContent='JSON copied.'}
    catch{$('action').textContent='Clipboard unavailable. Use Download JSON.'}
  };
  window.addEventListener('pagehide',()=>persist(true));document.addEventListener('visibilitychange',()=>{if(document.hidden)persist(true)});
  render();requestAnimationFrame(frame);
})();
