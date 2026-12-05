export type SaveData={version:1,x:number,z:number,yaw:number,cash:number,health:number,hour:number,stars:number,activities:unknown,vehicle:null|{kind:string,color:number,damage:number,odometer:number}};
const key='ozark-after-hours.slot.1';
export const saveGame=(s:SaveData)=>{try{localStorage.setItem(key,JSON.stringify(s));return true}catch{return false}};
const vehicleKinds=new Set(['Courier','Wagon','Sprint','GT','Patrol','Bike']);
export function readSave():SaveData|null {
  try{
    const s=JSON.parse(localStorage.getItem(key)||'null');
    if(s?.version!==1||![s.x,s.z,s.yaw,s.cash,s.health,s.hour,s.stars].every(Number.isFinite))return null;
    const v=s.vehicle,vehicle=v&&vehicleKinds.has(v.kind)&&[v.color,v.damage,v.odometer].every(Number.isFinite)
      ?{kind:v.kind,color:v.color,damage:Math.max(0,Math.min(100,v.damage)),odometer:Math.max(0,v.odometer)}:null;
    return {version:1,x:s.x,z:s.z,yaw:s.yaw,cash:Math.max(0,s.cash),health:Math.max(1,Math.min(100,s.health)),hour:s.hour,stars:Math.trunc(Math.max(0,Math.min(3,s.stars))),activities:s.activities,vehicle};
  }catch{return null}
}
