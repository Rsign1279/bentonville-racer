export interface MapNode { id: string; x: number; z: number }
export interface MapEdge { a: string; b: string; width: number; speed: number; name: string; kind: 'street' | 'highway' | 'trail' }
export interface Footprint { x: number; z: number; w: number; d: number; h: number; style: string; face?: 'N' | 'E' | 'S' | 'W'; label?: string }
export type Point = {x: number; z: number}
export const nodes: MapNode[] = []
export const edges: MapEdge[] = []
export const buildings: Footprint[] = []
export const landmarks = [
  {name:'Bentonville Square',x:0,z:0}, {name:'Five & Dime',x:-49,z:5},
  {name:'Crystal Bridges',x:330,z:-742}, {name:'Compton Gardens',x:113,z:-317},
  {name:'Lawrence Plaza',x:107,z:-128}, {name:'Home Office Campus',x:-560,z:340},
  {name:'The Momentary',x:454,z:465}, {name:'8th Street Market',x:453,z:513},
  {name:'Razorback Regional Greenway',x:75,z:76}, {name:'Coler Mountain Bike Preserve',x:-1010,z:1030},
  {name:'Lake Bentonville North',x:-410,z:-1490}, {name:'Walton Boulevard',x:-360,z:36},
  {name:'I-49 Interchange',x:-1550,z:680}, {name:'Motor Works',x:147,z:178}
]
export const doors = { shop:{x:-45.4,z:5}, garage:{x:147,z:175.3}, museum:{x:429,z:-651} }
type View = {eye:[number,number,number]; look:[number,number,number]}
export const views: Record<'square'|'museum',View> = {
  square:{eye:[16,8.3,28.5],look:[-9.5,2.2,-11]}, museum:{eye:[201,17,-652],look:[332,5,-752]}
}
export function rand(seed:number) {
  let v=seed>>>0
  return () => {v=(Math.imul(1664525,v)+1013904223)>>>0;return v/4294967296}
}
const rng=rand(81817)
const rect=(x:number,z:number,w:number,d:number):Point[] => [{x:x-w/2,z:z-d/2},{x:x+w/2,z:z-d/2},{x:x+w/2,z:z+d/2},{x:x-w/2,z:z+d/2}]
export const districts = [
  {name:'Crystal Bridges',poly:rect(334,-748,470,400)},
  {name:'Compton Gardens',poly:rect(115,-330,200,360)},
  {name:'Lawrence Plaza',poly:rect(108,-123,110,116)},
  {name:'Downtown Square',poly:rect(0,0,365,332)},
  {name:'Market District',poly:rect(443,482,424,347)},
  {name:'Home Office District',poly:rect(-562,335,480,422)},
  {name:'Coler Preserve',poly:[{x:-1390,z:910},{x:-1110,z:665},{x:-681,z:1011},{x:-850,z:1550},{x:-1400,z:1432}]},
  {name:'Lake District',poly:rect(-420,-1500,940,680)},
  {name:'Interstate 49',poly:rect(-1560,0,225,4000)},
  {name:'Midtown',poly:rect(0,0,1850,1750)}
]
export function districtAt(x:number,z:number):string {
  for(const {name,poly:p} of districts){
    let inside=false
    for(let i=0,j=p.length-1;i<p.length;j=i++){
      const a=p[i],b=p[j]
      if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)inside=!inside
    }
    if(inside)return name
  }
  return z<-970?'North Woods':z>1070?'Bentonville South':x>830?'Orchard District':'West Bentonville'
}
const nx=[-1960,-1680,-1310,-900,-710,-460,-360,-215,-119,-36,36,175,258,375,587,788,1090,1440,1950]
const nz=[-1960,-1630,-1130,-930,-539,-400,-229,-153,-83,-36,36,103,166,240,388,559,680,922,1250,1565,1950]
const reserves=[rect(339,-759,452,402),rect(-416,-1490,425,380),rect(-560,338,171,128),rect(450,469,125,125),rect(-1062,1111,425,400),rect(108,-129,105,69),rect(110,-315,118,128)]
const reserved=(x:number,z:number,pad=0)=>reserves.some(p=>x>=p[0].x-pad&&x<=p[2].x+pad&&z>=p[0].z-pad&&z<=p[2].z+pad)
const byID=new Map<string,MapNode>()
function node(x:number,z:number){
  const id=`${x}:${z}`
  if(!byID.has(id)){const n={id,x,z};byID.set(id,n);nodes.push(n)}
  return id
}
function connect(x:number,z:number,X:number,Z:number,name:string,width:number,speed:number,kind:MapEdge['kind']='street'){
  edges.push({a:node(x,z),b:node(X,Z),name,width,speed,kind})
}
const xName=(i:number,x:number)=>x===36?'Main Street':x===-360?'Walton Blvd / US-71B':x===-36?'West Square':x===175?'NE J Street':['Elm Street','Orchard Avenue','Maple Street','A Street','Rainbow Road','Oak Avenue'][i%6]
const zName=(i:number,z:number)=>z===36?'Central Avenue':z===680?'14th Street':z===-539?'Tiger Boulevard':z===559?'8th Street':z===-36?'North Square':['Cedar Street','Park Avenue','Pine Street','Grove Street','Spring Street','Birch Street'][i%6]
function roadClear(x:number,z:number,X:number,Z:number){
  for(const p of reserves)if(Math.max(x,X)>p[0].x-4&&Math.min(x,X)<p[2].x+4&&Math.max(z,Z)>p[0].z-4&&Math.min(z,Z)<p[2].z+4)return false
  return true
}
for(let i=0;i<nx.length;i++)for(let j=0;j<nz.length;j++){
  const x=nx[i],z=nz[j],X=nx[i+1],Z=nz[j+1]
  const farX=Math.abs(x)>805,farZ=Math.abs(z)>875
  if(X!==undefined&&(!farX||j%3===1||[36,680,-539].includes(z))&&roadClear(x,z,X,z)){
    const wide=z===680||z===-539
    connect(x,z,X,z,zName(j,z),wide?18:z===36?12:9,wide?21:z===36?13:11)
  }
  if(Z!==undefined&&(!farZ||i%3===1||x===-360||x===36)&&roadClear(x,z,x,Z)){
    const wide=x===-360
    connect(x,z,x,Z,xName(i,x),wide?18:x===36?12:9,wide?21:12)
  }
}
const hwy=[[-1595,-1970],[-1530,-1390],[-1540,-930],[-1605,-360],[-1590,230],[-1552,540],[-1540,680],[-1535,830],[-1490,1250],[-1450,1950]]
for(let i=1;i<hwy.length;i++)connect(hwy[i-1][0],hwy[i-1][1],hwy[i][0],hwy[i][1],'Interstate 49',22,31,'highway')
connect(-1552,540,-1680,680,'14th Street off-ramp',8,16)
connect(-1535,830,-1310,680,'I-49 entrance',8,16)
connect(375,-539,428,-594,'Museum Way',9,10)
connect(428,-594,429,-632,'Museum Way',9,10)
const greenline=[[-120,780],[-70,613],[-68,497],[-15,405],[57,275],[72,184],[75,76],[76,-55],[119,-175],[150,-327],[175,-485],[190,-563],[213,-628],[154,-686],[149,-800],[189,-891],[288,-957],[342,-1060]]
export const greenwayPoints:Point[]=greenline.map(([x,z])=>({x,z}))
for(let i=1;i<greenline.length;i++)connect(...[...greenline[i-1],...greenline[i]] as [number,number,number,number],'Razorback Regional Greenway',4,7,'trail')
export const greenwayDetour:Point[]=[greenwayPoints[6],{x:74,z:41},{x:46.6,z:32},{x:46.6,z:-31},{x:76,z:-35},greenwayPoints[7]]
export function trailCenterline(e:MapEdge){
  return e.a==='75:76'&&e.b==='76:-55'?greenwayDetour:null
}
const coler=[[-900,922],[-963,965],[-1030,984],[-1100,1040],[-1170,1010],[-1218,1080],[-1182,1170],[-1110,1218],[-1030,1174],[-1080,1106],[-1010,1062],[-944,1058],[-963,965]]
for(let i=1;i<coler.length;i++)connect(...[...coler[i-1],...coler[i]] as [number,number,number,number],'Coler MTB Trail',3.4,6,'trail')
const segs=edges.flatMap(e=>{
  const line=trailCenterline(e)??[byID.get(e.a)!,byID.get(e.b)!]
  return line.slice(1).map((b,i)=>({a:line[i],b,r:e.width/2}))
})
const segCells=new Map<string,typeof segs>()
for(const s of segs)for(let ix=Math.floor((Math.min(s.a.x,s.b.x)-64)/100);ix<=Math.floor((Math.max(s.a.x,s.b.x)+64)/100);ix++)for(let iz=Math.floor((Math.min(s.a.z,s.b.z)-64)/100);iz<=Math.floor((Math.max(s.a.z,s.b.z)+64)/100);iz++){
  const k=`${ix}:${iz}`;const cell=segCells.get(k);if(cell)cell.push(s);else segCells.set(k,[s])
}
export function roadDistance(x:number,z:number){
  let v=Infinity
  for(const {a,b,r} of segCells.get(`${Math.floor(x/100)}:${Math.floor(z/100)}`)??[]){
    const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)))
    v=Math.min(v,Math.hypot(x-a.x-t*dx,z-a.z-t*dz)-r)
  }
  return v
}
const bCells=new Map<string,Footprint[]>()
export function buildingNear(x:number,z:number,w=0,d=w){
  for(const b of bCells.get(`${Math.floor(x/100)}:${Math.floor(z/100)}`)??[])if(Math.abs(b.x-x)*2<=b.w+w&&Math.abs(b.z-z)*2<=b.d+d)return true
  return false
}
function add(x:number,z:number,w:number,d:number,h:number,style:string,face:Footprint['face']='N',label?:string){
  const b={x,z,w,d,h,style,face,label};buildings.push(b)
  for(let i=Math.floor((x-w/2-58)/100);i<=Math.floor((x+w/2+58)/100);i++)for(let j=Math.floor((z-d/2-58)/100);j<=Math.floor((z+d/2+58)/100);j++){
    const k=`${i}:${j}`;const cell=bCells.get(k);if(cell)cell.push(b);else bCells.set(k,[b])
  }
}
add(81.7,4,55.6,47.9,17.2,'court','W','BENTON COUNTY COURTHOUSE')
add(-57,5,22,20,8.5,'dime','E','FIVE & DIME')
add(-60,-16,28,20,11.8,'mercantile','E','DRY GOODS')
add(-57,22,22,12,9.5,'shop','E','PAPER & INK')
add(-57,61,24,29,16,'hotel','N','OZARK HOTEL')
add(-28,59,15,25,10.6,'shop','N','SQUARE BOOKS')
add(-12,58,15.5,23,8.6,'mercantile','N','FIELD SUPPLY')
add(5,57,17,21,10,'cafe','N','OZARK COFFEE')
add(20.5,59,13.5,25,8.7,'shop','N','VINYL ROOM')
add(103,-49,17,20,11,'mercantile','S','GENERAL STORE')
add(124,-49,18,20,8.7,'cafe','S','DAYLIGHT BAKERY')
add(145,-49,17,20,7,'shop','S','FLOURISH')
add(-17,-58,23,23,11.4,'mercantile','S','HARDWARE')
add(7,-57,22,21,9.6,'shop','S','LANTERN STUDIO')
add(147,189,28,25,7,'garage','N','MOTOR WORKS')
add(451,467,72,44,11,'factory','S','THE MOMENTARY')
add(447,516,67,22,6,'market','S','8TH STREET MARKET')
add(-558,338,100,28,11.5,'campus','S','HOME OFFICE')
add(-619,311,31,39,9,'campus','E')
add(-507,306,46,19,7,'campus','S')
add(429,-670,38,34,6.5,'museum','S','CRYSTAL BRIDGES')
for(let i=0;i<nx.length-1;i++)for(let j=0;j<nz.length-1;j++){
  const x0=nx[i],x1=nx[i+1],z0=nz[j],z1=nz[j+1]
  for(let side=0;side<4;side++){
    const hor=side%2===0,a=hor?x0:z0,b=hor?x1:z1,constant=[z0,x1,z1,x0][side]
    const edgeA=hor?`${x0}:${constant}`:`${constant}:${z0}`,edgeB=hor?`${x1}:${constant}`:`${constant}:${z1}`
    if(!edges.some(e=>e.a===edgeA&&e.b===edgeB&&e.kind==='street'))continue
    for(let t=a+19;t<b-12;){
      const pos=t,near=Math.abs(hor?t:constant)<248&&Math.abs(hor?constant:t)<241
      const retail=!near&&(Math.abs(constant+360)<1||Math.abs(constant-680)<1)&&rng()<.48
      const frontage=near?13+rng()*12:retail?27+rng()*23:12+rng()*8
      const depth=near?14+rng()*8:retail?19+rng()*12:10+rng()*7
      t+=frontage+(near?1.4:retail?20:13+rng()*18)
      const setback=(retail?22:near?10:13+rng()*8)+depth/2
      const x=hor?pos:constant+(side===1?-setback:setback),z=hor?constant+(side===0?setback:-setback):pos
      const w=hor?frontage:depth,d=hor?depth:frontage
      if(x-w/2<x0+5||x+w/2>x1-5||z-d/2<z0+5||z+d/2>z1-5||Math.abs(x)<42&&Math.abs(z)<42||Math.abs(x)<80&&Math.abs(z)<32||reserved(x,z,Math.max(w,d)/2+5)||buildingNear(x,z,w+1,d+1))continue
      if(roadDistance(x,z)<Math.min(w,d)/2+1.5||[[-1,-1],[-1,1],[1,-1],[1,1]].some(([sx,sz])=>roadDistance(x+w*sx/2,z+d*sz/2)<1))continue
      if(!near&&!retail&&rng()<(Math.abs(x)>780||Math.abs(z)>920?.75:.28))continue
      const face=(['N','E','S','W'] as const)[side]
      add(x,z,w,d,near?6+rng()*8:retail?5+rng()*3:3.7+rng()*2.3,near?['shop','cafe','mercantile'][Math.floor(rng()*3)]:retail?(rng()<.29?'gas':'retail'):'house',face)
    }
  }
}
