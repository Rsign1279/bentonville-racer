import * as T from 'three';
import {groundHeight} from './layout';

export function seasonalLights(scene:T.Scene){
  const positions:number[]=[],colors:number[]=[],c=new T.Color();
  const trees=[[-18,-18,1,0],[-18,8,.9,1],[13,-18,1.15,2],[16,7,1,0],[-7,-21,.88,2],[6,11,.8,1],[-21,-9,1.12,0],[24,-12,.9,1]];
  const emit=(x:number,y:number,z:number,ink:number)=>{
    positions.push(x,y,z);c.setHex(ink);colors.push(c.r,c.g,c.b);
  };
  for(const [x,z,s,k] of trees){
    const floor=groundHeight(x,z),radius=[2.97,1.98,2.55][k]*s,top=[6.3,7.4,7.15][k]*s;
    for(let j=0;j<49;j++)for(let i=0;i<36;i++){
      const t=i/35,h=top*t,a=j*.128228+i*.007,skirt=Math.sin(Math.PI*t)**.69;
      const rad=(t<.33?.25+(radius-.25)*Math.pow(t/.33,2.8):.12+radius*(.38+.62*skirt))*(.87+.15*Math.cos(a*5+x));
      emit(x+Math.cos(a)*rad,floor+.39+h,z+Math.sin(a)*rad,t<.23?0xee4b27:0xffdba1);
    }
  }
  for(const [x,z] of [[-15,4],[14,4],[-15,-15],[16,-15]])for(let j=0;j<20;j++)for(let i=0;i<30;i++){
    const a=x+(i-15)*.49,b=z+(j-10)*.43;
    if(Math.abs(b+4.8)<1.6||Math.abs(a+1.75)<1.6||Math.hypot(a+1.75,b+4.8)<8.9)continue;
    emit(a,groundHeight(a,b)+.16,b,0x35c485);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const mat=new T.ShaderMaterial({
    uniforms:{gain:{value:0},resolution:{value:950}},vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`uniform float resolution;varying vec3 vColor;void main(){
      vColor=color;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(resolution*.17/max(1.,-p.z),2.,19.);
    }`,
    fragmentShader:`uniform float gain;varying vec3 vColor;void main(){
      vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);float g=(.83*exp(-r*17.)+.17*exp(-r*4.))*gain;
      gl_FragColor=vec4(vColor,g);
      #include <colorspace_fragment>
    }`,
  });
  const lights=new T.Points(g,mat);lights.visible=false;scene.add(lights);
  const local=new T.PointLight(0xffbe69,0,43,1.7);local.position.set(-9,5,-9);scene.add(local);
  return (enabled:boolean,darkness:number,height:number)=>{
    lights.visible=enabled&&darkness>.15;mat.uniforms.gain.value=darkness;mat.uniforms.resolution.value=height;
    local.intensity=enabled?darkness*49:0;
  };
}
