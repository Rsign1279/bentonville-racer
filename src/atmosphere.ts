import * as T from 'three';
import {groundHeight,map} from './world/layout';

export type Weather='clear'|'overcast'|'fog'|'rain'|'storm';
export type Tier='performance'|'balanced'|'cinematic';

const DEG=Math.PI/180;
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
const ease=(k:number,dt:number)=>1-Math.exp(-k*dt);
const smooth=(a:number,b:number,t:number)=>{const x=clamp((t-a)/(b-a),0,1);return x*x*(3-2*x)};

type Key={
  el:number;zen:number;hor:number;sun:number;sunI:number;sky:number;ground:number;hemi:number;
  glow:number;cloudLit:number;cloudShade:number;stars:number;
};

const KEYS:Key[]=[
  {el:62,zen:0x2b64ab,hor:0xbcd3dd,sun:0xfff4e2,sunI:3.4,sky:0x9fc2dc,ground:0x8a8760,hemi:1.5,glow:.5,cloudLit:0xf4f7f9,cloudShade:0x8b9aa6,stars:0},
  {el:26,zen:0x356fae,hor:0xd2dfe1,sun:0xffeac2,sunI:3.2,sky:0xafcbe0,ground:0x8a8158,hemi:1.45,glow:.6,cloudLit:0xf7f2e8,cloudShade:0x8998a2,stars:0},
  {el:11,zen:0x3a69a2,hor:0xf0d3ac,sun:0xffd094,sunI:2.9,sky:0xc9c4bc,ground:0x7f7554,hemi:1.2,glow:1.5,cloudLit:0xffe3c2,cloudShade:0x88848c,stars:0},
  {el:4.5,zen:0x38598b,hor:0xffc489,sun:0xffb06c,sunI:2.4,sky:0xc4aaa0,ground:0x6d6042,hemi:1.0,glow:2.4,cloudLit:0xffc996,cloudShade:0x7a6e78,stars:.02},
  {el:.5,zen:0x2c4269,hor:0xf09c60,sun:0xff9454,sunI:1.7,sky:0x9a858b,ground:0x51482e,hemi:.8,glow:3.0,cloudLit:0xf0ad82,cloudShade:0x655a6b,stars:.08},
  {el:-4,zen:0x1f3155,hor:0xa7695f,sun:0xe07347,sunI:.5,sky:0x6a6682,ground:0x38352b,hemi:.55,glow:2.1,cloudLit:0xa87280,cloudShade:0x453f52,stars:.35},
  {el:-9,zen:0x1a2d50,hor:0x615b76,sun:0x8d80a8,sunI:.12,sky:0x36405c,ground:0x23231f,hemi:.48,glow:.9,cloudLit:0x333d58,cloudShade:0x232534,stars:.8},
  {el:-16,zen:0x0d1c33,hor:0x22303f,sun:0x93a9cf,sunI:.34,sky:0x1a2740,ground:0x171b23,hemi:.62,glow:.25,cloudLit:0x1d2838,cloudShade:0x101720,stars:1},
  {el:-40,zen:0x0a1730,hor:0x1c2b3b,sun:0x93a9cf,sunI:.34,sky:0x141f33,ground:0x161a21,hemi:.58,glow:.12,cloudLit:0x1a2432,cloudShade:0x0d131b,stars:1},
];

const WEATHER:Record<Weather,{sun:number;cloud:number;rain:number;gray:number;fog:number;wind:number;flash:number}>={
  clear:{sun:1,cloud:.22,rain:0,gray:0,fog:.0019,wind:.35,flash:0},
  overcast:{sun:.34,cloud:.78,rain:0,gray:.55,fog:.0031,wind:.8,flash:0},
  fog:{sun:.26,cloud:.45,rain:0,gray:.72,fog:.0105,wind:.15,flash:0},
  rain:{sun:.2,cloud:.9,rain:.75,gray:.7,fog:.0044,wind:1.1,flash:0},
  storm:{sun:.08,cloud:1,rain:1,gray:.84,fog:.006,wind:1.9,flash:1},
};

type Knobs={shadow:number;radius:number;env:number;lamps:number;rain:number;oct:number;envEvery:number;shadowType:T.ShadowMapType};
const TIERS:Record<Tier,Knobs>={
  performance:{shadow:1024,radius:38,env:0,lamps:2,rain:320,oct:2,envEvery:99,shadowType:T.PCFShadowMap},
  balanced:{shadow:2048,radius:44,env:64,lamps:4,rain:760,oct:3,envEvery:3.5,shadowType:T.PCFSoftShadowMap},
  cinematic:{shadow:2048,radius:50,env:128,lamps:6,rain:1300,oct:4,envEvery:2.2,shadowType:T.PCFSoftShadowMap},
};

type Uniforms=Record<string,{value:unknown}>;

const SKY_VERT=`varying vec3 vDir;void main(){vDir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
const SKY_FRAG=`
varying vec3 vDir;
uniform vec3 uZen,uHor,uGround,uSunColor,uCloudLit,uCloudShade,uSunDir,uMoonDir;
uniform float uGlow,uCloud,uStars,uMoon,uFlash,uTime,uOct,uSunSize,uCity;
float hash21(vec2 p){p=fract(p*vec2(127.1,311.7));p+=dot(p,p+34.56);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.0,0.0)),f.x),mix(hash21(i+vec2(0.0,1.0)),hash21(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm(vec2 p){float s=0.0,a=0.5;for(int i=0;i<4;i++){if(float(i)>=uOct)break;s+=a*noise(p);p=p*2.07+vec2(5.3,9.1);a*=0.5;}return s;}
void main(){
  vec3 d=normalize(vDir);
  float h=d.y;
  float up=1.0-exp(-max(h,0.0)*6.5);
  vec3 col=mix(uHor,uZen,up);
  col=mix(col,uGround,smoothstep(0.04,-0.30,h));
  float sd=max(dot(d,uSunDir),0.0);
  float disc=smoothstep(uSunSize,uSunSize+0.00010,sd);
  float halo=pow(sd,8.0)*0.16+pow(sd,150.0)*0.85;
  col+=uSunColor*(disc*2.4+halo*uGlow);
  col+=uSunColor*pow(sd,3.0)*0.20*uGlow*smoothstep(0.45,0.0,h);
  float md=max(dot(d,uMoonDir),0.0);
  float moonDisc=smoothstep(0.99955,0.99978,md);
  col+=vec3(0.86,0.90,1.0)*(moonDisc*1.4+pow(md,256.0)*0.30+pow(md,10.0)*0.028)*uMoon;
  if(uStars>0.002&&h>0.0){
    vec3 q=d*128.0;
    float rnd=fract(sin(dot(floor(q),vec3(12.9898,78.233,37.719)))*43758.5453);
    float star=smoothstep(0.44,0.16,length(fract(q)-0.5));
    float tw=0.72+0.28*sin(uTime*1.7+rnd*40.0);
    col+=vec3(0.82,0.88,1.0)*step(0.9865,rnd)*star*tw*uStars*1.25*smoothstep(0.02,0.30,h)*(1.0-uCloud*0.85);
  }
  if(uCloud>0.01&&h>-0.02){
    vec2 p=d.xz/max(h,0.055);
    float n=fbm(p*0.42+vec2(uTime*0.0055,uTime*0.0021));
    float th=1.0-uCloud*0.92;
    float cover=smoothstep(th,th+0.30,n);
    vec3 sdir=normalize(vec3(uSunDir.x,max(uSunDir.y,-0.05),uSunDir.z));
    float lit=clamp(dot(normalize(vec3(-d.x,0.42,-d.z)),sdir)*0.5+0.55,0.0,1.0);
    vec3 cc=mix(uCloudShade,uCloudLit,lit);
    cc+=uSunColor*pow(sd,6.0)*0.22*uGlow;
    col=mix(col,cc,cover*smoothstep(-0.02,0.16,h)*0.96);
  }
  col+=vec3(0.105,0.062,0.028)*uCity*smoothstep(0.24,0.0,h)*smoothstep(-0.06,0.03,h);
  col+=vec3(0.55,0.62,0.78)*uFlash;
  gl_FragColor=vec4(max(col,0.0),1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RAIN_VERT=`
uniform float uTime,uHeight,uSpan,uIntensity,uWind;
uniform vec3 uAnchor;
attribute vec4 aSeed;
attribute float aPart;
varying float vAlpha;
void main(){
  float speed=11.0+8.0*aSeed.w;
  float cycle=mod(aSeed.z*uHeight-uTime*speed,uHeight);
  float half_=uSpan*0.5;
  vec2 flat_=vec2((aSeed.x*2.0-1.0)*half_,(aSeed.y*2.0-1.0)*half_);
  vec3 p=vec3(uAnchor.x+flat_.x+uWind*cycle*0.16,uAnchor.y+cycle-aPart*(0.5+0.75*aSeed.w),uAnchor.z+flat_.y+uWind*cycle*0.025);
  float d=length(flat_)/half_;
  vAlpha=(1.0-smoothstep(0.45,1.0,d))*uIntensity*(0.45+0.55*aSeed.w);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}`;
const RAIN_FRAG=`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main(){
  gl_FragColor=vec4(uColor,vAlpha*uOpacity);
  #include <colorspace_fragment>
}`;

const MOON=new T.Color(0xa8bce4);
const scratch=new T.Color(),scratch2=new T.Color();

export class Atmosphere{
  hour=16.4;
  weather:Weather='clear';
  wet=0;
  readonly sun=new T.DirectionalLight(0xfff2e2,0);
  readonly hemi=new T.HemisphereLight(0xffffff,0xffffff,0);
  readonly sunDirection=new T.Vector3(0,1,0);
  readonly moonDirection=new T.Vector3(0,1,0);
  private readonly sky:T.Mesh;
  private readonly envScene=new T.Scene();
  private readonly rain:T.LineSegments;
  private rainGeometry:T.BufferGeometry;
  private readonly rainMaterial:T.ShaderMaterial;
  private readonly anchors:{x:number;y:number;z:number}[]=[];
  private readonly lamps:{x:number;y:number;z:number;light:T.PointLight;gain:number;target:number}[]=[];
  private readonly uniforms:Record<string,T.IUniform>;
  private readonly fog:T.FogExp2;
  private readonly lightDirection=new T.Vector3(0,1,0);
  private pmrem?:T.PMREMGenerator;
  private envTexture?:T.Texture;
  private shown=16.4;
  private clock=0;
  private elapsed=0;
  private elevation=0;
  private night=0;
  private rainAmount=0;
  private cloud=.22;
  private gray=0;
  private fogAmount=.0019;
  private wind=.35;
  private flash=0;
  private nextFlash=8;
  private tier:Tier|null=null;
  private knobs:Knobs=TIERS.balanced;
  private bakedHour=-99;
  private bakedWeather:Weather='clear';
  private bakeWait=0;
  private bakes=0;
  private bakeMs=0;
  private lampClock=0;
  private lampX=0;
  private lampZ=0;
  private diagnostics={candidates:0,active:0,env:0,shadow:0,rain:0};

  constructor(readonly scene:T.Scene,readonly renderer:T.WebGLRenderer){
    renderer.shadowMap.enabled=true;
    this.uniforms={
      uZen:{value:new T.Color()},uHor:{value:new T.Color()},uGround:{value:new T.Color()},
      uSunColor:{value:new T.Color()},uCloudLit:{value:new T.Color()},uCloudShade:{value:new T.Color()},
      uSunDir:{value:this.sunDirection},uMoonDir:{value:this.moonDirection},
      uGlow:{value:0},uCloud:{value:.3},uStars:{value:0},uMoon:{value:0},uFlash:{value:0},
      uTime:{value:0},uOct:{value:3},uSunSize:{value:.99986},uCity:{value:0},
    };
    const skyMaterial=new T.ShaderMaterial({uniforms:this.uniforms,vertexShader:SKY_VERT,fragmentShader:SKY_FRAG,side:T.BackSide,depthWrite:false,depthTest:false,fog:false,toneMapped:false});
    this.sky=new T.Mesh(new T.SphereGeometry(1200,48,24),skyMaterial);
    this.sky.frustumCulled=false;
    this.sky.renderOrder=-1000;
    scene.add(this.sky);
    const envMaterial=new T.ShaderMaterial({uniforms:this.uniforms,vertexShader:SKY_VERT,fragmentShader:SKY_FRAG,side:T.BackSide,fog:false,toneMapped:false});
    this.envScene.add(new T.Mesh(new T.SphereGeometry(40,24,12),envMaterial));

    this.sun.castShadow=true;
    this.sun.shadow.bias=-0.0004;
    this.sun.shadow.normalBias=.55;
    scene.add(this.sun,this.sun.target,this.hemi);

    this.fog=new T.FogExp2(0x9aa6a4,WEATHER.clear.fog);
    scene.fog=this.fog;
    scene.background=null;
    scene.environmentIntensity=.5;

    this.anchors=this.squareAnchors();
    this.diagnostics.candidates=this.anchors.length;

    this.rainMaterial=new T.ShaderMaterial({
      uniforms:{uTime:{value:0},uHeight:{value:24},uSpan:{value:34},uIntensity:{value:0},uWind:{value:.6},
        uAnchor:{value:new T.Vector3()},uColor:{value:new T.Color(0xdfe9f2)},uOpacity:{value:.5}},
      vertexShader:RAIN_VERT,fragmentShader:RAIN_FRAG,transparent:true,depthWrite:false,fog:false,
    });
    this.rainGeometry=this.rainGeometryFor(TIERS.balanced.rain);
    this.rain=new T.LineSegments(this.rainGeometry,this.rainMaterial);
    this.rain.frustumCulled=false;
    this.rain.visible=false;
    this.rain.renderOrder=10;
    scene.add(this.rain);
    this.applyTier('balanced');
  }

  /** 0 = daylight, 1 = full night; parents can key headlights and HUD off this. */
  get darkness(){return this.night}
  get sunElevation(){return this.elevation}
  get wetness(){return this.wet}
  signals(){
    return {
      hour:Number(this.shown.toFixed(2)),targetHour:this.hour,weather:this.weather,elevation:Number(this.elevation.toFixed(1)),
      night:Number(this.night.toFixed(3)),wet:Number(this.wet.toFixed(2)),rain:Number(this.rainAmount.toFixed(2)),
      cloud:Number(this.cloud.toFixed(2)),fog:Number(this.fog.density.toFixed(5)),tier:this.tier,
      pointLights:this.diagnostics.active,anchorSites:this.diagnostics.candidates,
      env:this.diagnostics.env,shadow:this.diagnostics.shadow,rainLines:this.diagnostics.rain,bakes:this.bakes,bakeMs:Number(this.bakeMs.toFixed(2)),
      sunIntensity:Number(this.sun.intensity.toFixed(2)),
    };
  }
  dispose(){
    this.scene.remove(this.sky,this.sun,this.sun.target,this.hemi,this.rain);
    for(const l of this.lamps)this.scene.remove(l.light);
    this.sky.geometry.dispose();
    (this.sky.material as T.Material).dispose();
    const env=this.envScene.children[0] as T.Mesh;
    env.geometry.dispose();
    (env.material as T.Material).dispose();
    this.rainGeometry.dispose();
    this.rainMaterial.dispose();
    this.envTexture?.dispose();
    this.pmrem?.dispose();
  }

  update(dt:number,x:number,z:number,tier:Tier):void{
    dt=clamp(dt,0,.12);
    this.clock+=dt;
    this.elapsed+=dt;
    if(tier!==this.tier)this.applyTier(tier);
    this.advanceHour(dt);

    const {el}=this.solar(this.shown);
    this.elevation=el;

    const w=WEATHER[this.weather];
    this.rainAmount+=((w.rain)-this.rainAmount)*ease(1.4,dt);
    this.cloud+=(w.cloud-this.cloud)*ease(.9,dt);
    this.gray+=(w.gray-this.gray)*ease(.7,dt);
    this.fogAmount+=(w.fog*(1+this.night*.22)-this.fogAmount)*ease(.8,dt);
    this.wind+=(w.wind-this.wind)*ease(.6,dt);
    const wetTarget=this.weather==='storm'?1:this.weather==='rain'?.88:this.weather==='fog'?.32:this.weather==='overcast'?.12:0;
    this.wet+=(wetTarget-this.wet)*ease(wetTarget>this.wet?.3:.06,dt);
    this.night=smooth(-2,-15,el)*(1-this.gray*.25);
    if(w.flash>0){
      this.nextFlash-=dt;
      if(this.nextFlash<=0){this.flash=.5+Math.random()*.4;this.nextFlash=5+Math.random()*9}
    }
    this.flash*=Math.exp(-dt*7);

    this.paintSky();
    this.fog.color.copy(this.uHor()).lerp(this.uZen(),.15);
    this.fog.density=this.fogAmount;
    this.placeSun(x,z);
    this.updateLamps(dt,x,z);
    this.sky.position.set(x,0,z);
    this.placeRain(x,z);
    this.bakeEnvironment(dt);
  }

  private uZen(){return this.uniforms.uZen.value as T.Color}
  private uHor(){return this.uniforms.uHor.value as T.Color}

  private applyTier(tier:Tier){
    this.tier=tier;
    this.knobs=TIERS[tier];
    const k=this.knobs;
    this.renderer.shadowMap.type=k.shadowType;
    const shadow=this.sun.shadow;
    if(shadow.mapSize.x!==k.shadow){
      shadow.mapSize.set(k.shadow,k.shadow);
      if(shadow.map){shadow.map.dispose();shadow.map=null as unknown as T.WebGLRenderTarget}
    }
    const cam=shadow.camera;
    cam.left=-k.radius;cam.right=k.radius;cam.top=k.radius;cam.bottom=-k.radius;
    cam.near=1;cam.far=380;cam.updateProjectionMatrix();

    while(this.lamps.length<k.lamps){
      const light=new T.PointLight(0xffc487,0,21,2);
      this.scene.add(light);
      this.lamps.push({x:0,y:-999,z:0,light,gain:0,target:0});
    }
    while(this.lamps.length>k.lamps){
      const l=this.lamps.pop()!;
      this.scene.remove(l.light);
      l.light.dispose();
      this.diagnostics.active--;
    }
    this.diagnostics.active=Math.min(this.diagnostics.active,k.lamps);

    if(!this.pmrem&&k.env>0)this.pmrem=new T.PMREMGenerator(this.renderer);
    if(k.env===0){
      this.envTexture?.dispose();
      this.envTexture=undefined;
      this.scene.environment=null;
    }
    this.bakedHour=-99;
    this.diagnostics.env=k.env;
    this.diagnostics.shadow=k.shadow;
    if(this.rainGeometry.getAttribute('aPart').count/2!==k.rain){
      const next=this.rainGeometryFor(k.rain);
      this.rain.geometry=next;
      this.rainGeometry.dispose();
      this.rainGeometry=next;
    }
    this.diagnostics.rain=k.rain;
    this.uniforms.uOct.value=k.oct;
  }

  private advanceHour(dt:number){
    const d=((this.hour-this.shown+36)%24)-12;
    if(Math.abs(d)<1e-4)this.shown=this.hour;
    else this.shown=(this.shown+d*ease(1.5,dt)+24)%24;
  }

  private solar(hour:number){
    const lat=36.37*DEG,dec=-22.5*DEG;
    const H=((hour-12)/24)*Math.PI*2;
    const sinEl=Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(H);
    const el=Math.asin(clamp(sinEl,-1,1))/DEG;
    const az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(lat)-Math.tan(dec)*Math.cos(lat));
    const e=el*DEG;
    this.sunDirection.set(Math.sin(az)*Math.cos(e),Math.sin(e),-Math.cos(az)*Math.cos(e)).normalize();
    this.moonDirection.set(-this.sunDirection.x*.72,.58+clamp((-el+6)/30,0,.3),-this.sunDirection.z*.72).normalize();
    return {el,az};
  }

  private paintSky(){
    const el=this.elevation;
    let a=KEYS[0],b=KEYS[KEYS.length-1];
    if(el>KEYS[0].el){b=KEYS[0]}
    else if(el<KEYS[KEYS.length-1].el){a=KEYS[KEYS.length-1]}
    else for(let i=0;i<KEYS.length-1;i++)if(el<=KEYS[i].el&&el>=KEYS[i+1].el){a=KEYS[i];b=KEYS[i+1];break}
    const span=Math.max(1e-4,a.el-b.el),t=a===b?0:clamp((a.el-el)/span,0,1);
    const zen=this.uZen(),hor=this.uHor();
    const ground=this.uniforms.uGround.value as T.Color;
    const sunCol=this.uniforms.uSunColor.value as T.Color;
    const lit=this.uniforms.uCloudLit.value as T.Color;
    const shade=this.uniforms.uCloudShade.value as T.Color;
    zen.setHex(a.zen).lerp(scratch.setHex(b.zen),t);
    hor.setHex(a.hor).lerp(scratch.setHex(b.hor),t);
    ground.setHex(a.ground).lerp(scratch.setHex(b.ground),t);
    sunCol.setHex(a.sun).lerp(scratch.setHex(b.sun),t);
    lit.setHex(a.cloudLit).lerp(scratch.setHex(b.cloudLit),t);
    shade.setHex(a.cloudShade).lerp(scratch.setHex(b.cloudShade),t);
    const sunI=a.sunI+(b.sunI-a.sunI)*t,hemi=a.hemi+(b.hemi-a.hemi)*t,glow=a.glow+(b.glow-a.glow)*t,stars=a.stars+(b.stars-a.stars)*t;

    const luma=hor.r*.2126+hor.g*.7152+hor.b*.0722;
    scratch2.setRGB(luma*1.04+.012,luma*1.03+.014,luma*1.06+.018);
    zen.lerp(scratch2,this.gray*.92);
    hor.lerp(scratch2,this.gray);
    ground.lerp(scratch2,this.gray*.55);
    sunCol.lerp(scratch2,this.gray*.72);
    lit.lerp(scratch2,this.gray*.66);
    shade.lerp(scratch2,this.gray*.8);

    const profile=WEATHER[this.weather];
    const flash=this.weather==='storm'?this.flash:0;
    this.uniforms.uGlow.value=glow*(1-this.gray*.85)*(1+flash*.5);
    this.uniforms.uCloud.value=this.cloud;
    this.uniforms.uStars.value=stars*(1-this.cloud*.95)*(1-this.gray*.7);
    this.uniforms.uMoon.value=this.night*(1-this.cloud*.85);
    this.uniforms.uCity.value=this.night*(1-this.cloud*.45);
    this.uniforms.uFlash.value=flash*.55;
    this.uniforms.uTime.value=this.elapsed;

    const sunAmount=sunI*profile.sun*smooth(-3,4,el)*(.35+.65*Math.sqrt(clamp(el/30,0,1)));
    const moonAmount=.5*this.night*(1-this.cloud*.55);
    const sunWeight=smooth(-9,-2,el);
    this.lightDirection.copy(this.sunDirection).multiplyScalar(Math.max(0,sunAmount)+.001)
      .addScaledVector(this.moonDirection,(moonAmount*.6+1e-3)*(1-sunWeight)).normalize();
    this.sun.color.copy(sunCol).lerp(MOON,(1-sunWeight)*.85);
    this.sun.intensity=sunAmount+moonAmount+flash*.6;
    this.hemi.color.copy(zen).lerp(scratch.setHex(0xffffff),.18).lerp(hor,.25);
    this.hemi.groundColor.copy(ground);
    this.hemi.intensity=hemi*(.55+.65*profile.sun)*(1+flash*1.4);
  }

  private placeSun(x:number,z:number){
    const focusY=groundHeight(x,z);
    const texel=(this.knobs.radius*2)/this.knobs.shadow;
    const fx=Math.round(x/texel)*texel,fz=Math.round(z/texel)*texel;
    this.sun.target.position.set(fx,focusY,fz);
    const lift=Math.max(.08,this.lightDirection.y);
    this.sun.position.set(fx+this.lightDirection.x*150,focusY+lift*150,fz+this.lightDirection.z*150);
  }

  private updateLamps(dt:number,x:number,z:number){
    const strength=smooth(7,-5,this.elevation)*(1-this.gray*.12);
    if(this.elapsed-this.lampClock>.25||Math.hypot(x-this.lampX,z-this.lampZ)>3){
      this.lampClock=this.elapsed;
      this.lampX=x;
      this.lampZ=z;
      const order=this.anchors.map((a,i)=>({i,d:(a.x-x)**2+(a.z-z)**2})).sort((p,q)=>p.d-q.d);
      for(let k=0;k<this.lamps.length;k++){
        const l=this.lamps[k],pick=order[k];
        if(!pick||pick.d>95*95||strength<.02){l.target=0;continue}
        const site=this.anchors[pick.i];
        if(Math.hypot(l.x-site.x,l.z-site.z)>4)l.gain=0;
        l.x=site.x;l.y=site.y;l.z=site.z;
        l.target=1;
      }
    }
    for(const l of this.lamps){
      l.gain+=(l.target-l.gain)*ease(2.4,dt);
      l.light.position.set(l.x,l.y,l.z);
      l.light.intensity=46*strength*l.gain;
    }
    this.diagnostics.active=this.lamps.filter(l=>l.gain>.02).length;
  }

  private placeRain(x:number,z:number){
    const intensity=clamp(this.rainAmount*1.1,0,1);
    this.rain.visible=intensity>.02;
    if(!this.rain.visible)return;
    const uni=this.rainMaterial.uniforms;
    uni.uTime.value=this.elapsed;
    uni.uIntensity.value=intensity;
    uni.uWind.value=this.wind;
    uni.uAnchor.value.set(x,groundHeight(x,z)-6,z);
    uni.uOpacity.value=.34+.26*intensity;
  }

  private bakeEnvironment(dt:number){
    const k=this.knobs;
    this.bakeWait-=dt;
    if(k.env===0||!this.pmrem)return;
    const moved=Math.abs(this.shown-this.bakedHour)>.12||this.weather!==this.bakedWeather||this.bakes===0;
    if(!moved||this.bakeWait>0)return;
    this.bakeWait=k.envEvery;
    this.bakedHour=this.shown;
    this.bakedWeather=this.weather;
    this.bakes++;
    const started=performance.now();
    const target=this.pmrem.fromScene(this.envScene,0,1,80,{size:k.env});
    this.bakeMs=performance.now()-started;
    this.envTexture?.dispose();
    this.envTexture=target.texture;
    this.scene.environment=this.envTexture;
  }

  private squareAnchors(){
    const square=map.parks.find(p=>p.square);
    if(!square)return [{x:0,y:4.5,z:0}];
    const n=square.p.length;
    const cx=square.p.reduce((s,p)=>s+p[0],0)/n,cz=square.p.reduce((s,p)=>s+p[1],0)/n;
    const out:{x:number;y:number;z:number}[]=[];
    for(const [dx,dz] of [[-26,19],[-26,-18],[25,19],[25,-18],[-12,13],[10,-13]])
      out.push({x:cx+dx,y:groundHeight(cx+dx,cz+dz)+4.55,z:cz+dz});
    for(const [dx,dz] of [[-33,-24],[33,-24],[-33,24],[33,24]])
      out.push({x:cx+dx,y:groundHeight(cx+dx,cz+dz)+3.1,z:cz+dz});
    return out;
  }

  private rainGeometryFor(count:number){
    const position=new Float32Array(count*2*3),aPart=new Float32Array(count*2),aSeed=new Float32Array(count*2*4);
    let s=0x5eed1234;
    const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
    for(let i=0;i<count;i++){
      const x=rnd(),y=rnd(),z=rnd(),len=rnd();
      for(let k=0;k<2;k++){
        aPart[i*2+k]=k;
        aSeed.set([x,y,z,len],(i*2+k)*4);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(position,3));
    g.setAttribute('aPart',new T.BufferAttribute(aPart,1));
    g.setAttribute('aSeed',new T.BufferAttribute(aSeed,4));
    return g;
  }
}
