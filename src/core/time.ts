export const clamp = (n:number, lo:number, hi:number) => Math.max(lo,Math.min(hi,n));
export const angleDelta = (from:number,to:number) => Math.atan2(Math.sin(to-from),Math.cos(to-from));
export const STEP = 1/60;
