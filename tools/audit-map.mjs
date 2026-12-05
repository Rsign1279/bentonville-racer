import fs from 'node:fs';
import assert from 'node:assert/strict';
const raw=JSON.parse(fs.readFileSync('data/osm/square.json','utf8')),built=JSON.parse(fs.readFileSync('src/world/map.json','utf8'));
const rawNodes=new Map(raw.elements.filter(x=>x.type==='node').map(n=>[n.id,n])),ways=new Map(raw.elements.filter(x=>x.type==='way').map(n=>[n.id,n]));
const k=6378137*Math.PI/180,e=k*Math.cos(built.origin[0]*Math.PI/180),p=(n)=>[(n.lon-built.origin[1])*e,(built.origin[0]-n.lat)*k];
const positions=new Map();
for(const road of built.roads)if(!road.trail)road.nodes.forEach((id,i)=>{
  if(!positions.has(id))positions.set(id,[]);
  positions.get(id).push({p:road.p[i],way:road.id,name:road.name});
});
const hits=[];
for(const [id,points] of positions){
  if(new Set(points.map(x=>x.name).filter(Boolean)).size<2)continue;
  const n=rawNodes.get(id);if(!n||points.some(x=>!ways.get(x.way)?.nodes.includes(id)))continue;
  const [x,z]=p(n);if(Math.hypot(x,z)>600)continue;
  hits.push({id,x,z,names:[...new Set(points.map(a=>a.name))].filter(Boolean),error:Math.max(...points.map(a=>Math.hypot(a.p[0]-x,a.p[1]-z)))});
}
hits.sort((a,b)=>a.id-b.id);
assert.ok(hits.length>=20,'fewer than twenty named intersection nodes');
const sample=Array.from({length:20},(_,i)=>hits[Math.floor(i*(hits.length-1)/19)]);
const worst=Math.max(...sample.map(a=>a.error));assert.ok(worst<=2,'projected centerline exceeds 2m');
const screen=(x,z)=>[500+x*.65,500+z*.65];
const poly=pts=>pts.map(q=>screen(...q).map(x=>x.toFixed(2)).join(',')).join(' ');
const rawWays=Array.from(new Set(built.roads.filter(x=>!x.trail).map(r=>r.id))).map(id=>ways.get(id)).filter(Boolean);
const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="#162326"/><text x="27" y="42" fill="#d9eabb" font-family="monospace" font-size="19">BENTONVILLE / RAW OSM vs GAME CENTERLINES • 20 JUNCTIONS</text><g fill="none">${rawWays.map(w=>`<polyline points="${poly(w.nodes.map(id=>p(rawNodes.get(id))))}" stroke="#ad88c3" stroke-width="3" opacity=".50"/>`).join('')}${built.roads.filter(x=>!x.trail).map(r=>`<polyline points="${poly(r.p)}" stroke="#d8ec79" stroke-width=".9" opacity=".88"/>`).join('')}</g>${sample.map((a,i)=>{const [x,y]=screen(a.x,a.z);return `<circle cx="${x}" cy="${y}" r="4" fill="#fff7cb"/><text x="${x+5}" y="${y-4}" fill="#fff7cb" font-size="12" font-family="monospace">${i+1}</text>`}).join('')}<text x="27" y="970" fill="#d9eabb" font-family="monospace" font-size="14">OSM contributors • ODbL • maximum sampled offset ${worst.toFixed(3)} m</text></svg>`;
fs.writeFileSync('docs/intersection-overlay.svg',svg);
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/map-audit.json',JSON.stringify({source:built.source,radius:built.radius,namedCandidates:hits.length,worstMetres:worst,sample},null,2));
console.log(`PASS 20 sampled shared intersections: max ${worst.toFixed(3)} m from the raw source geometry (${hits.length} candidates)`);
