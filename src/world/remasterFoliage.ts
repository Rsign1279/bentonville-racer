import * as T from 'three';

export type FoliageQuality = 'performance' | 'balanced' | 'cinematic';

type Species = 'oak' | 'elm' | 'maple' | 'ornamental';

export type CanopyAnchor = {
  readonly id: string;
  readonly species: Species;
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly top: number;
  readonly spread: number;
  readonly limb: number;
  readonly tint: number;
  readonly seed: number;
};

export const OZARK_CANOPY_ANCHORS: readonly CanopyAnchor[] = [
  {id:'plaza-nw',species:'oak',x:-25,z:-23,base:4.6,top:17.4,spread:19,limb:4.1,tint:0x566b42,seed:0x21a7},
  {id:'plaza-ne',species:'elm',x:25,z:-23,base:5.0,top:18.3,spread:17.5,limb:4.1,tint:0x658148,seed:0x37c1},
  {id:'plaza-sw',species:'maple',x:-25,z:17.6,base:4.8,top:16.9,spread:16.6,limb:4.1,tint:0x7d9055,seed:0x59d3},
  {id:'plaza-se',species:'elm',x:25,z:17.6,base:5.0,top:18.1,spread:17.2,limb:4.1,tint:0x718a49,seed:0x71e5},
  {id:'north-maple',species:'maple',x:-1,z:-23.6,base:4.6,top:16.6,spread:15.7,limb:4.1,tint:0x789451,seed:0x447c},
  {id:'north-elm',species:'elm',x:12.1,z:-21.4,base:5,top:18.5,spread:16.1,limb:4.1,tint:0x5d7843,seed:0x139f},
  {id:'west-elm',species:'elm',x:-25.8,z:-4,base:5.1,top:18.0,spread:16.5,limb:4.1,tint:0x66874b,seed:0x9779},
  {id:'west-maple',species:'maple',x:-22,z:7.65,base:4.7,top:16.7,spread:16.4,limb:4.1,tint:0x6f8a3c,seed:0x9179},
  {id:'east-oak',species:'oak',x:28.9,z:-9.6,base:4.5,top:17.1,spread:18.8,limb:4.1,tint:0x536d3a,seed:0x44b9},
  {id:'east-maple',species:'maple',x:28.2,z:6.2,base:4.6,top:16.6,spread:16,limb:4.1,tint:0x718d49,seed:0x44fd},
  {id:'south-elm',species:'elm',x:8.2,z:22.0,base:5.2,top:18.4,spread:17,limb:4.1,tint:0x69884c,seed:0x689c},
  {id:'south-maple',species:'maple',x:-8.5,z:21.9,base:4.7,top:17.0,spread:15.7,limb:4.1,tint:0x779348,seed:0x72b3},
  {id:'walk-n',species:'ornamental',x:-24,z:44.8,base:1.3,top:4.5,spread:5.9,limb:1.95,tint:0x748852,seed:0x8a13},
  {id:'walk-c',species:'ornamental',x:.1,z:45.3,base:1.3,top:4.6,spread:6.0,limb:1.95,tint:0x748852,seed:0x8b27},
  {id:'walk-e',species:'ornamental',x:25.9,z:45.1,base:1.3,top:4.5,spread:5.9,limb:1.95,tint:0x748852,seed:0x8c3b},
  {id:'walk-w',species:'ornamental',x:-44,z:24.6,base:1.3,top:4.4,spread:5.8,limb:1.95,tint:0x748852,seed:0x8d4f},
  {id:'walk-nw',species:'ornamental',x:-44,z:-8.4,base:1.3,top:4.5,spread:5.9,limb:1.95,tint:0x748852,seed:0x8e63},
  {id:'walk-se',species:'ornamental',x:44.2,z:-23,base:1.3,top:4.5,spread:5.9,limb:1.95,tint:0x748852,seed:0x8f77},
];

type Form = {lobes:readonly [number,number]; squash:number; waist:number; cards:readonly [number,number,number]; card:number};

const FORM: Record<Species,Form> = {
  oak: {lobes:[12,15],squash:.84,waist:.60,cards:[430,660,900],card:.150},
  elm: {lobes:[11,14],squash:.72,waist:.40,cards:[420,650,890],card:.146},
  maple: {lobes:[10,13],squash:.80,waist:.70,cards:[430,660,910],card:.150},
  ornamental: {lobes:[7,9],squash:.60,waist:.82,cards:[110,170,230],card:.185},
};

const TAU=Math.PI*2, ATLAS=1024, CELL=512, INSET=12, BARK=0x725540;
const UP=new T.Vector3(0,1,0), SIDE=new T.Vector3(1,0,0);
const clamp01=(n:number)=>n<0?0:n>1?1:n;
const smooth=(n:number)=>{const t=clamp01(n);return t*t*(3-2*t)};

function seeded(seed:number){
  let t=seed>>>0;
  return ()=>{
    t+=0x6d2b79f5;
    t=Math.imul(t^t>>>15,t|1);
    t^=t+Math.imul(t^t>>>7,t|61);
    return ((t^t>>>14)>>>0)/4294967296;
  };
}

const INKS=[
  ['#3c5626','#688746','#a3b973'],
  ['#35521f','#5d7f3d','#94ad60'],
  ['#415c24','#6f8f48','#aabf6f'],
  ['#2f4d1c','#557a38','#8aa457'],
] as const;

function leafPath(c:CanvasRenderingContext2D,length:number,width:number){
  c.beginPath();
  c.moveTo(0,length*.5);
  c.bezierCurveTo(-width*.64,length*.27,-width*.6,-length*.22,0,-length*.5);
  c.bezierCurveTo(width*.6,-length*.22,width*.64,length*.27,0,length*.5);
  c.closePath();
}

function leafSheet():{map:T.Texture;normalMap:T.Texture;roughnessMap:T.Texture}{
  const paint=document.createElement('canvas'),relief=document.createElement('canvas');
  paint.width=paint.height=relief.width=relief.height=ATLAS;
  const pctx=paint.getContext('2d'),hctx=relief.getContext('2d');
  if(!pctx||!hctx)throw new Error('Ozark foliage requires a 2D canvas context');
  hctx.fillStyle='#000';hctx.fillRect(0,0,ATLAS,ATLAS);

  const rng=seeded(0x4a17c3);
  for(let q=0;q<4;q++){
    const ox=(q&1)*CELL,oy=(q>>1)*CELL,inks=INKS[q];
    const leaves=104+((rng()*16)|0);
    for(let i=0;i<leaves;i++){
      const length=27+rng()*21,width=length*(.39+rng()*.19),swing=rng()*TAU;
      const cx=ox+INSET+length*.5+rng()*(CELL-INSET*2-length);
      const cy=oy+INSET+length*.5+rng()*(CELL-INSET*2-length);

      pctx.save();
      pctx.translate(cx,cy);
      pctx.rotate(swing);
      const shade=pctx.createLinearGradient(0,length*.5,0,-length*.5);
      shade.addColorStop(0,inks[0]);
      shade.addColorStop(.45,inks[1]);
      shade.addColorStop(1,inks[2]);
      pctx.fillStyle=shade;
      leafPath(pctx,length,width);
      pctx.fill();
      pctx.strokeStyle='rgba(228,238,186,.20)';
      pctx.lineWidth=Math.max(1,length*.024);
      pctx.beginPath();
      pctx.moveTo(0,length*.4);
      pctx.lineTo(0,-length*.43);
      pctx.stroke();
      pctx.restore();

      hctx.save();
      hctx.translate(cx,cy);
      hctx.rotate(swing);
      const dome=hctx.createRadialGradient(0,0,0,0,0,width*.95);
      dome.addColorStop(0,'#ececec');
      dome.addColorStop(.62,'#a6a6a6');
      dome.addColorStop(1,'#383838');
      hctx.fillStyle=dome;
      leafPath(hctx,length,width);
      hctx.fill();
      hctx.strokeStyle='#f8f8f8';
      hctx.lineWidth=1.7;
      hctx.beginPath();
      hctx.moveTo(0,length*.42);
      hctx.lineTo(0,-length*.45);
      hctx.stroke();
      hctx.restore();
    }
  }

  const albedo=pctx.getImageData(0,0,ATLAS,ATLAS).data;
  const heights=hctx.getImageData(0,0,ATLAS,ATLAS).data;
  const normalCanvas=document.createElement('canvas'),roughCanvas=document.createElement('canvas');
  normalCanvas.width=normalCanvas.height=roughCanvas.width=roughCanvas.height=ATLAS;
  const nctx=normalCanvas.getContext('2d'),rctx=roughCanvas.getContext('2d');
  if(!nctx||!rctx)throw new Error('Ozark foliage requires a 2D canvas context');
  const normals=nctx.createImageData(ATLAS,ATLAS),rough=rctx.createImageData(ATLAS,ATLAS),mask=ATLAS-1;
  const height=(x:number,y:number)=>heights[(((y&mask)*ATLAS)+(x&mask))*4]/255;

  for(let y=0;y<ATLAS;y++){
    for(let x=0;x<ATLAS;x++){
      const i=(y*ATLAS+x)*4,h=height(x,y);
      const dx=(height(x-1,y)-height(x+1,y))*4.6,dy=(height(x,y-1)-height(x,y+1))*4.6;
      const inv=1/Math.sqrt(dx*dx+dy*dy+1);
      normals.data[i]=(.5+.5*dx*inv)*255;
      normals.data[i+1]=(.5+.5*dy*inv)*255;
      normals.data[i+2]=(.5+.5*inv)*255;
      normals.data[i+3]=255;
      const r=albedo[i+3]>96?.40+.46*(1-h):.97;
      rough.data[i]=rough.data[i+1]=rough.data[i+2]=r*255;
      rough.data[i+3]=255;
    }
  }
  nctx.putImageData(normals,0,0);
  rctx.putImageData(rough,0,0);

  const map=new T.CanvasTexture(paint);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=8;
  const normalMap=new T.CanvasTexture(normalCanvas);
  normalMap.anisotropy=4;
  const roughnessMap=new T.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy=2;
  return {map,normalMap,roughnessMap};
}

const SHEET_MID=new T.Color(0x6a8548);
const TONE=new Map<number,readonly [number,number,number]>();
function tone(hex:number):readonly [number,number,number]{
  let t=TONE.get(hex);
  if(!t){
    const c=new T.Color(hex);
    t=[Math.min(1.5,Math.max(.6,c.r/SHEET_MID.r)),Math.min(1.5,Math.max(.6,c.g/SHEET_MID.g)),Math.min(1.5,Math.max(.6,c.b/SHEET_MID.b))] as const;
    TONE.set(hex,t);
  }
  return t;
}

type Lobe={x:number;y:number;z:number;r:number};

function buildLobes(form:Form,reach:number,half:number,rng:()=>number):Lobe[]{
  const lobes:Lobe[]=[];
  const count=form.lobes[0]+Math.round(rng()*(form.lobes[1]-form.lobes[0]));
  const at=(nx:number,ny:number,nz:number,nr:number)=>{
    const t=clamp01((ny+1)*.5);
    const width=form.waist+(1-form.waist)*smooth(t/.55)*(1-.34*smooth((t-.72)/.28));
    lobes.push({x:nx*width*reach,y:ny*half,z:nz*width*reach,r:nr*reach});
  };
  at(0,(rng()-.5)*.18,0,.5);
  const bias=form.waist<.6?.12:-.1;
  for(let i=0;i<count;i++){
    const a=(i/count)*TAU+(rng()-.5)*.55;
    const out=.42+rng()*.38;
    at(Math.cos(a)*out,bias+(rng()-.5)*.9,Math.sin(a)*out,.25+rng()*.17);
  }
  const caps=2+((rng()*2)|0);
  for(let i=0;i<caps;i++){
    const a=rng()*TAU,out=rng()*.42;
    at(Math.cos(a)*out,.62+rng()*.3,Math.sin(a)*out,.21+rng()*.13);
  }
  const skirts=form.squash>.8?2:0;
  for(let i=0;i<skirts;i++){
    const a=rng()*TAU,out=.4+rng()*.3;
    at(Math.cos(a)*out,-.62-rng()*.25,Math.sin(a)*out,.26+rng()*.12);
  }
  return lobes;
}

const dir=new T.Vector3(),face=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3();
const corner=[0,1,2,3].map(()=>new T.Vector3());

function canopyGeometry(tier:0|1|2):T.BufferGeometry{
  const position:number[]=[],normal:number[]=[],uv:number[]=[],color:number[]=[],wind:number[]=[];
  const quadU=[1,-1,-1,1],quadV=[1,1,-1,-1],uvU=[1,0,0,1],uvV=[1,1,0,0],order=[0,1,2,0,2,3];

  OZARK_CANOPY_ANCHORS.forEach((tree,index)=>{
    const form=FORM[tree.species],rng=seeded(tree.seed+index*7919);
    const reach=tree.spread*.5,foot=tree.base,tip=tree.top;
    const centerY=(foot+tip)*.5,half=(tip-foot)*.5;
    const lobes=buildLobes(form,reach,half,rng);
    for(const lobe of lobes){lobe.x+=tree.x;lobe.z+=tree.z;lobe.y+=centerY}
    const t=tone(tree.tint),jitter=1+(rng()-.5)*.06,sway=.9+rng()*.5;
    const heightK=Math.min(1.5,Math.max(.4,(tree.top-tree.base)/7.8));
    let total=0;
    for(const lobe of lobes)total+=lobe.r*lobe.r;

    for(let i=0;i<form.cards[tier];i++){
      let pick=rng()*total,lobe=lobes[0];
      for(const candidate of lobes){
        pick-=candidate.r*candidate.r;
        if(pick<=0){lobe=candidate;break}
      }
      const tilt=rng()*2-1,spin=rng()*TAU,ring=Math.sqrt(1-tilt*tilt);
      dir.set(Math.cos(spin)*ring,tilt,Math.sin(spin)*ring);
      const inner=rng()<.34,shell=inner?.34+rng()*.42:.92+rng()*.24;
      const drop=lobe.r*form.squash*.9;
      let px=lobe.x+dir.x*lobe.r*shell;
      let py=lobe.y+dir.y*drop*shell;
      let pz=lobe.z+dir.z*lobe.r*shell;

      face.set(dir.x,dir.y*.85,dir.z).lerp(UP,.1+rng()*.16).normalize();
      u.crossVectors(Math.abs(face.y)>.9?SIDE:UP,face).normalize();
      v.crossVectors(face,u);
      const roll=rng()*TAU,cr=Math.cos(roll),sr=Math.sin(roll);
      const ux=u.x*cr+v.x*sr,uy=u.y*cr+v.y*sr,uz=u.z*cr+v.z*sr;
      const vx=v.x*cr-u.x*sr,vy=v.y*cr-u.y*sr,vz=v.z*cr-u.z*sr;
      const detail=rng()<.38;
      const size=tree.spread*form.card*(detail?.50+rng()*.2:.72+rng()*.46)*(inner?.82:1);
      const slip=.06+rng()*.3,halfCard=size*.5;
      const skirt=foot+halfCard*1.05,rim=tip-halfCard*.30;
      py=py<skirt?skirt+(py-skirt)*.15:py>rim?rim+(py-rim)*.3:py;
      const offX=px-tree.x,offZ=pz-tree.z,offD=Math.hypot(offX,offZ),limit=reach-halfCard*.55;
      if(offD>limit){const k=limit/offD;px=tree.x+offX*k;pz=tree.z+offZ*k}

      const radial=clamp01(Math.hypot(px-tree.x,pz-tree.z)/reach);
      const heightAt=clamp01((py-foot)/(tip-foot));
      const exposure=clamp01(.34*radial+.7*heightAt+.24*(shell-.4));
      const depth=(inner?.34:.42)+.58*Math.pow(exposure,1.15);
      const phase=rng(),flutter=rng();
      const flex=(.4+.8*radial*(.55+.45*heightAt))*sway*heightK*(inner?.55:1);

      const cellU=(rng()*4|0)&1,cellV=(rng()*4|0)>>1;
      const flipU=rng()<.5,flipV=rng()<.5;
      const u0=cellU*.5+INSET/ATLAS,v0=cellV*.5+INSET/ATLAS,span=.5-INSET*2/ATLAS;

      for(let c=0;c<4;c++){
        const cu=quadU[c]*halfCard,cv=quadV[c]*halfCard;
        corner[c].set(
          px+ux*cu+vx*cv+face.x*slip,
          py+uy*cu+vy*cv+face.y*slip,
          pz+uz*cu+vz*cv+face.z*slip,
        );
      }

      for(const o of order){
        const c=corner[o];
        position.push(c.x,c.y,c.z);
        normal.push(face.x,face.y,face.z);
        uv.push(u0+span*(flipU?1-uvU[o]:uvU[o]),v0+span*(flipV?1-uvV[o]:uvV[o]));
        const k=depth*(.91+.09*(o&1))*(.86+.3*Math.max(0,face.y))*jitter*1.10;
        color.push(t[0]*k,t[1]*k,t[2]*k);
        wind.push(phase,flex*((o===0||o===2)?1.03:.97),flutter+(o&1)*.02);
      }
    }
  });

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new T.Float32BufferAttribute(color,3));
  geometry.setAttribute('aWind',new T.Float32BufferAttribute(wind,3));
  geometry.computeBoundingSphere();
  geometry.name=`ozark-canopy-${tier}`;
  return geometry;
}

const BARK_LINEAR=new T.Color(BARK);

function barkGeometry():T.BufferGeometry{
  const position:number[]=[],normal:number[]=[],color:number[]=[];
  const rings=3,sides=5;
  const axis=new T.Vector3(),mid=new T.Vector3(),pu=new T.Vector3(),pv=new T.Vector3(),ringPos:number[]=[];

  const limb=(a:T.Vector3,b:T.Vector3,control:T.Vector3,r0:number,r1:number,shade:number)=>{
    axis.subVectors(b,a);
    const controlNormal=Math.abs(axis.x)>Math.abs(axis.z)?new T.Vector3(0,0,1):new T.Vector3(1,0,0);
    pu.crossVectors(axis,controlNormal).normalize();
    pv.crossVectors(axis,pu).normalize();
    for(let i=0;i<rings;i++){
      const s=i/(rings-1),is=1-s;
      mid.set(
        is*is*a.x+2*is*s*control.x+s*s*b.x,
        is*is*a.y+2*is*s*control.y+s*s*b.y,
        is*is*a.z+2*is*s*control.z+s*s*b.z,
      );
      const radius=r0+(r1-r0)*s;
      ringPos.length=0;
      for(let j=0;j<sides;j++){
        const ang=j*TAU/sides,c=Math.cos(ang),sn=Math.sin(ang);
        ringPos.push(mid.x+(pu.x*c+pv.x*sn)*radius,mid.y+(pu.y*c+pv.y*sn)*radius,mid.z+(pu.z*c+pv.z*sn)*radius);
      }
      for(let j=0;j<sides;j++){
        position.push(ringPos[j*3],ringPos[j*3+1],ringPos[j*3+2]);
        const ang=j*TAU/sides;
        normal.push((pu.x*Math.cos(ang)+pv.x*Math.sin(ang)),(pu.y*Math.cos(ang)+pv.y*Math.sin(ang)),(pu.z*Math.cos(ang)+pv.z*Math.sin(ang)));
        color.push(BARK_LINEAR.r*shade,BARK_LINEAR.g*shade,BARK_LINEAR.b*shade);
      }
    }
    const ringStart=(position.length/3)-(rings*sides);
    for(let i=0;i<rings-1;i++)for(let j=0;j<sides;j++){
      const a0=ringStart+i*sides+j,a1=ringStart+i*sides+(j+1)%sides,a2=a1+sides,a3=a0+sides;
      const order=[a0,a1,a2,a0,a2,a3];
      for(const o of order){
        position.push(position[o*3],position[o*3+1],position[o*3+2]);
        normal.push(normal[o*3],normal[o*3+1],normal[o*3+2]);
        color.push(color[o*3],color[o*3+1],color[o*3+2]);
      }
    }
  };

  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  OZARK_CANOPY_ANCHORS.forEach((tree,index)=>{
    const form=FORM[tree.species],rng=seeded(tree.seed+index*7919);
    const reach=tree.spread*.5,centerY=(tree.base+tree.top)*.5,half=(tree.top-tree.base)*.5;
    const lobes=buildLobes(form,reach,half,rng);
    const scale=tree.species==='ornamental'?.42:1;
    const tipY=tree.base+(tree.top-tree.base)*.62;
    a.set(tree.x,tree.limb,tree.z);
    b.set(tree.x+(rng()-.5)*.5,tipY,tree.z+(rng()-.5)*.5);
    c.set((a.x+b.x)*.5+(rng()-.5)*.3,(a.y+b.y)*.5,(a.z+b.z)*.5+(rng()-.5)*.3);
    limb(a,b,c,.16*scale,.085*scale,.93);
    const sorted=[...lobes].sort((m,n)=>n.r-m.r).slice(0,tree.species==='ornamental'?3:6);
    sorted.forEach((lobe,i)=>{
      const t=.28+.6*(i/Math.max(1,sorted.length-1));
      const is=1-t;
      a.set(
        tree.x+(b.x-tree.x)*t,
        is*is* tree.limb+2*is*t*c.y+t*t*b.y,
        tree.z+(b.z-tree.z)*t,
      );
      b.set(tree.x+lobe.x*.82,centerY+lobe.y,tree.z+lobe.z*.82);
      c.set((a.x+b.x)*.5,(a.y+b.y)*.5-.12,(a.z+b.z)*.5);
      limb(a,b,c,.075*scale,.024*scale,.88+rng()*.1);
    });
  });

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(color,3));
  geometry.computeBoundingSphere();
  geometry.name='ozark-canopy-limb';
  return geometry;
}

export function installOzarkFoliage(scene:T.Scene):(dt:number,quality:FoliageQuality)=>void{
  const sheet=leafSheet();
  const material=new T.MeshStandardMaterial({
    ...sheet,
    vertexColors:true,
    alphaTest:.42,
    side:T.DoubleSide,
    roughness:.86,
    metalness:0,
    normalScale:new T.Vector2(.8,.8),
    envMapIntensity:0,
  });
  material.name='ozark-canopy-leaves';

  const clock={uTime:{value:0},uWind:{value:1}};
  const declare=(shader:T.WebGLProgramParametersWithUniforms)=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
uniform float uTime;
uniform float uWind;
attribute vec3 aWind;`);
  };
  const wind=(shader:T.WebGLProgramParametersWithUniforms)=>{
    shader.uniforms.uTime=clock.uTime;
    shader.uniforms.uWind=clock.uWind;
    declare(shader);
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
{
  float travel=position.x*0.052+position.z*0.041;
  float gust=0.60+0.40*sin(uTime*0.71+travel);
  float wave=sin(uTime*1.21+travel*1.9+position.y*0.18);
  float branch=sin(uTime*0.57+aWind.x*3.1);
  float flutter=sin(uTime*3.4+aWind.z*37.0+position.y*1.2);
  float amp=aWind.y*uWind*(0.062*gust+0.034*wave+0.015*branch+0.007*flutter);
  transformed.x+=amp*0.87;
  transformed.z+=amp*0.49;
  transformed.y+=aWind.y*uWind*(0.022*wave*gust+0.006*flutter);
}`);
  };
  material.onBeforeCompile=wind;

  const depthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:sheet.map,alphaTest:.42,side:T.DoubleSide});
  depthMaterial.onBeforeCompile=wind;

  const barkMaterial=new T.MeshLambertMaterial({vertexColors:true});
  barkMaterial.name='ozark-canopy-bark';
  const bark=new T.Mesh(barkGeometry(),barkMaterial);
  bark.name='ozark-canopy-limbs';
  bark.castShadow=true;
  bark.receiveShadow=true;
  scene.add(bark);

  const meshes=([0,1,2] as const).map((tier,i)=>{
    const mesh=new T.Mesh(canopyGeometry(tier),material);
    mesh.name=`ozark-canopy-mesh-${i}`;
    mesh.castShadow=true;
    mesh.receiveShadow=false;
    mesh.customDepthMaterial=depthMaterial;
    mesh.visible=false;
    scene.add(mesh);
    return mesh;
  });

  let active=-1,time=0;
  const api=(dt:number,quality:FoliageQuality)=>{
    time=(time+(dt>0&&dt<.5?dt:0))%3600;
    clock.uTime.value=time;
    clock.uWind.value=.80+.26*Math.sin(time*.21);
    const next=quality==='performance'?0:quality==='cinematic'?2:1;
    if(next===active)return;
    active=next;
    meshes.forEach((mesh,i)=>{mesh.visible=i===next});
  };
  api(0,'balanced');
  return api;
}
