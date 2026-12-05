import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {groundHeight} from './layout';

export function puddle(scene:T.Scene){
  const geometry=new T.PlaneGeometry(23,2.6);
  const surface=new Reflector(geometry,{textureWidth:512,textureHeight:256,multisample:0,clipBias:.001,
    shader:{
      name:'RoadPuddle',
      uniforms:{color:{value:new T.Color()},textureMatrix:{value:new T.Matrix4()},tDiffuse:{value:null},strength:{value:0}},
      vertexShader:`uniform mat4 textureMatrix;varying vec4 vProjection;varying vec2 vShape;
      void main(){vShape=uv;vProjection=textureMatrix*vec4(position,1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform sampler2D tDiffuse;uniform float strength;varying vec4 vProjection;varying vec2 vShape;
      void main(){
        vec2 p=vShape*2.-1.;float rag=.15*sin(p.x*25.)+.06*sin(p.x*67.0);
        float a=1.-smoothstep(.45,.98,p.x*p.x+pow((p.y+rag)*.98,2.));
        vec2 uv=vProjection.xy/vProjection.w;uv.x+=sin(p.x*36.)*sin(p.y*22.)*.003;
        vec3 rgb=texture2D(tDiffuse,uv).rgb;
        gl_FragColor=vec4(rgb*.79,a*strength*.59);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }});
  const x=-53,z=30.5;
  surface.rotation.x=-Math.PI/2;surface.position.set(x,groundHeight(x,z)+.067,z);
  const material=surface.material as T.ShaderMaterial;
  material.transparent=true;material.depthWrite=false;surface.visible=false;
  scene.add(surface);
  return (wet:number,quality:string,px:number,pz:number)=>{
    surface.visible=quality==='cinematic'&&wet>.19&&Math.hypot(x-px,z-pz)<106;
    material.uniforms.strength.value=Math.max(0,(wet-.19)/.81);
  };
}
