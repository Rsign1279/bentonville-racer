import raw from './map.json';
export type Point=number[];
export type Road=typeof raw.roads[number];
export type Footprint=typeof raw.footprints[number];
export const map=raw;
export const spawn={x:-46,z:30,yaw:Math.PI/2};
export const groundHeight=(x:number,z:number)=>{
  let h=0,w=0;
  for(const q of map.elevation as {x:number;z:number;y:number}[]){
    const k=1/(8000+(q.x-x)**2+(q.z-z)**2);h+=q.y*k;w+=k;
  }
  return w?h/w:0;
};
