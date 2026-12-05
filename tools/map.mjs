import fs from 'node:fs';
import assert from 'node:assert/strict';
const origin=[36.372605,-94.208448], rad=6378137*Math.PI/180, east=rad*Math.cos(origin[0]*Math.PI/180);
const proj=(lat,lon)=>[Math.round((lon-origin[1])*east*100)/100,Math.round((origin[0]-lat)*rad*100)/100];
const os=JSON.parse(fs.readFileSync('data/osm/square.json','utf8'));
const nodes=new Map(os.elements.filter(e=>e.type==='node').map(n=>[n.id,n]));
const radius=process.argv.includes('--slice')?105:1500;
const roads=[],footprints=[],parks=[],points=[],checks=[];
const links=new Map;
const isTrail=h=>['footway','cycleway','path','pedestrian','steps','bridleway','track'].includes(h);
const close=(p,r)=>p.some(([x,z])=>Math.hypot(x,z)<r);
const number=(s)=>{const a=String(s??'').replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(ft|m|')?$/);return a?+a[1]*(a[2]==='ft'||a[2]==="'"?.3048:1):0};
const marks=new Map([[577226262,'Courthouse'],[211198877,'Five & Dime']]);
for(const w of os.elements.filter(e=>e.type==='way')){
  const t=w.tags??{},refs=w.nodes.map(id=>nodes.get(id));if(refs.some(x=>!x))continue;
  const pts=refs.map(p=>proj(p.lat,p.lon));
  if(t.highway&&t.area!=='yes'&&t.tunnel!=='building_passage'&&t.layer!=='-1'&&pts.length>1){
    const trail=isTrail(t.highway)||t.motor_vehicle==='no',width=number(t.width)||(trail?2.7:(Number(t.lanes)||(['service','living_street'].includes(t.highway)?1:2))*3.25);
    const laneCount=Number(t.lanes)||0,oneway=t.oneway==='yes'||t.oneway==='1'||t.junction==='roundabout'?1:t.oneway==='-1'?-1:0;
    let group=[],ids=[];
    for(let i=1;i<pts.length;i++){
      if(!close([pts[i-1],pts[i]],radius+14)&&Math.hypot((pts[i-1][0]+pts[i][0])*.5,(pts[i-1][1]+pts[i][1])*.5)>radius){push();continue}
      if(!group.length){group.push(pts[i-1]);ids.push(w.nodes[i-1])}
      group.push(pts[i]);ids.push(w.nodes[i]);
    }
    push();
    function push(){
      if(group.length>1){
        roads.push({id:w.id,p:group,nodes:ids,name:t.name??'',width,lanes:laneCount,oneway,trail,brick:t.surface==='paving_stones'||t.highway==='pedestrian',crossing:t.footway==='crossing'});
        if(!trail)for(const id of ids){if(!links.has(id))links.set(id,new Set);links.get(id).add(w.id)}
      }
      group=[];ids=[];
    }
  }
  if(!close(pts,radius+12)||pts.length<4||w.nodes[0]!==w.nodes.at(-1))continue;
  pts.pop();
  if(t.building){
    const center=pts.reduce((s,p)=>[s[0]+p[0]/pts.length,s[1]+p[1]/pts.length],[0,0]);
    const levels=number(t['building:levels']),tagH=number(t.height),landmark=marks.get(w.id);
    const h=tagH||levels*3.3||(landmark==='Courthouse'?14:landmark==='Five & Dime'?10.5:t.building==='house'||t.building==='residential'?5.9:7.5);
    footprints.push({id:w.id,p:pts,h,source:tagH?'OSM height':levels?'OSM levels × 3.3m':'estimated',type:t.building,landmark:landmark??'',near:Math.hypot(...center)<600});
  }else if(t.leisure==='park'||t.amenity==='parking')parks.push({id:w.id,p:pts,parking:t.amenity==='parking',square:w.id===493572832});
}
for(const [id,ways] of links)if(ways.size>=2){const n=nodes.get(id);checks.push({id,lat:n.lat,lon:n.lon,p:proj(n.lat,n.lon)})}
for(const n of nodes.values()){
  const p=proj(n.lat,n.lon);if(!close([p],radius)||!n.tags)continue;
  const t=n.tags;if(t.amenity==='fountain'||t.natural==='tree'||t.highway==='street_lamp'||t.highway==='crossing')points.push({p,type:t.amenity??t.natural??t.highway});
}
const elevation=fs.existsSync('data/osm/elevation.json')?JSON.parse(fs.readFileSync('data/osm/elevation.json','utf8')):[];
assert.ok(roads.length&&footprints.length&&parks.some(p=>p.square),'source extract lacks Square geometry');
fs.writeFileSync('src/world/map.json',JSON.stringify({origin,radius,source:os.source,roads,footprints,parks,points,checks,elevation}));
console.log(`${radius}m: ${roads.length} road sections, ${footprints.length} footprints, ${checks.length} shared junction nodes`);
