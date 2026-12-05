export type Quality='performance'|'balanced'|'cinematic';
export const presets={
  performance:{shadows:0,resolution:.70,distance:180},
  balanced:{shadows:1,resolution:1,distance:265},
  cinematic:{shadows:1,resolution:1,distance:385},
} satisfies Record<Quality,{shadows:number;resolution:number;distance:number}>;

export function graphicsDefaults(gl:WebGLRenderingContext|WebGL2RenderingContext){
  const info=gl.getExtension('WEBGL_debug_renderer_info');
  const adapter=String(gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER));
  const software=/swiftshader|llvmpipe|softpipe|software|swrast|\bwarp\b|microsoft basic render/i.test(adapter);
  const request=new URLSearchParams(window.location.search).get('quality');
  const quality:Quality=request&&Object.hasOwn(presets,request)?request as Quality:software?'performance':'balanced';
  return {adapter,software,quality,...presets[quality],...(software?{shadows:0,resolution:.4,distance:180}:{})};
}
