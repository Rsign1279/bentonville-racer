export interface CarSpec {
  id:string; name:string; mass:number; power:number; drive:'RWD'|'FWD'|'AWD'; zero60:number|null; zero100?:number;
  source:{mass:string;power:string;drive:string;acceleration:string;dimensions:string};
  length:number; width:number; height:number; wheelbase:number; shape:'muscle'|'roadster'|'truck'|'hatch'|'rally';
  acceleration:number; steering:number; grip:number; braking:number; top:number; paint:number;
}
const inch=.0254,lb=.45359237;
const camaro='https://www.motortrend.com/reviews/2016-chevrolet-camaro-ss-first-test-review',
  mr2='https://www.caranddriver.com/reviews/a15136999/toyota-mr2-spyder-smt-short-take-road-test/',
  cyber='https://www.caranddriver.com/news/a62244178/tesla-cybertruck-dual-tri-motor-acceleration-tests-compared/',
  cyberDims='https://www.caranddriver.com/tesla/cybertruck/specs/2024/tesla_pickup-truck_tesla-cybertruck_2024',
  ds='https://www.media.stellantis.com/uploads/uk/model-pricelist/ds3_price_and_specification_guide-6a27e801c3415.pdf',
  wrx='https://www.caranddriver.com/reviews/a40026459/2022-subaru-wrx-limited-by-the-numbers/';
const sources=(s:string,dimensions=s)=>({mass:s,power:s,drive:s,acceleration:s,dimensions});
export const cars:CarSpec[]=[
  {id:'camaro',name:'2016 Chevrolet Camaro SS',mass:3672*lb,power:455,drive:'RWD',zero60:4.0,source:sources(camaro),
    length:188.3*inch,width:74.7*inch,height:53.1*inch,wheelbase:110.7*inch,shape:'muscle',acceleration:10.7,steering:.42,grip:2.05,braking:12,top:59,paint:0xe5b749},
  {id:'mr2',name:'Toyota MR2 Spyder W30',mass:2280*lb,power:138,drive:'RWD',zero60:8.2,source:sources(mr2),
    length:153*inch,width:66.7*inch,height:48.8*inch,wheelbase:96.5*inch,shape:'roadster',acceleration:6.8,steering:.54,grip:2.25,braking:10.3,top:53,paint:0x688eaa},
  {id:'ds',name:'DS 3 E-Tense 156',mass:1550,power:154,drive:'FWD',zero60:null,zero100:9,source:sources(ds),
    length:4.118,width:1.791,height:1.534,wheelbase:2.558,shape:'hatch',acceleration:6.1,steering:.45,grip:1.83,braking:9.4,top:42,paint:0xa97c94},
  {id:'cyber',name:'2024 Tesla Cybertruck AWD',mass:6638*lb,power:600,drive:'AWD',zero60:3.9,source:sources(cyber,cyberDims),
    length:223.7*inch,width:80*inch,height:68.5*inch,wheelbase:143.1*inch,shape:'truck',acceleration:10.2,steering:.31,grip:1.54,braking:8.8,top:52,paint:0xa4afb0},
  {id:'wrx',name:'2022 Subaru WRX Limited',mass:3401*lb,power:271,drive:'AWD',zero60:5.5,source:sources(wrx),
    length:183.8*inch,width:71.9*inch,height:57.8*inch,wheelbase:105.2*inch,shape:'rally',acceleration:8.8,steering:.48,grip:2.30,braking:11.6,top:56,paint:0x426b9b}
];
