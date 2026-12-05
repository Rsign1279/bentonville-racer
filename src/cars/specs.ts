export interface CarSpec {
  id:string; name:string; mass:number; power:number; drive:'RWD'|'FWD'|'AWD'; zero60:number; source:string;
  length:number; width:number; height:number; wheelbase:number; shape:'muscle'|'roadster'|'truck'|'hatch'|'rally';
  acceleration:number; steering:number; grip:number; braking:number; top:number; paint:number;
}
const inch=.0254,lb=.45359237;
export const cars:CarSpec[]=[
  {id:'camaro',name:'2016 Chevrolet Camaro SS',mass:3672*lb,power:455,drive:'RWD',zero60:4.0,source:'https://www.motortrend.com/reviews/2016-chevrolet-camaro-ss-first-test-review',
    length:188.3*inch,width:74.7*inch,height:53.1*inch,wheelbase:110.7*inch,shape:'muscle',acceleration:10.7,steering:.42,grip:2.05,braking:12,top:59,paint:0xe5b749}
];
