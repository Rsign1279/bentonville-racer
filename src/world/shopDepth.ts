import type {Footprint} from './mapData';
export const shopStyles=new Set(['shop','cafe','dime','hotel','mercantile']);
export const showroomDepth=(b:Footprint)=>shopStyles.has(b.style)&&Math.abs(b.x)<87&&Math.abs(b.z)<87?3.35:0;
