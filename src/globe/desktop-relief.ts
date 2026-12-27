import type {Camera} from "../domain/types";
import {atlasPhotoVeil,atlasReliefMask} from "./desktop-atlas-style";

const vertexSource = `#version 300 es
void main() {
  gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform vec3 disc;
uniform vec2 camera;
uniform sampler2D dayTex;
uniform sampler2D cloudTex;
out vec4 color;
void main() {
  vec2 p=(gl_FragCoord.xy-disc.xy)/disc.z;
  float distanceToCenter=length(p);
  if (distanceToCenter>1.+.5/disc.z) discard;
  float z=sqrt(max(0.,1.-dot(p,p)));
  float sp=sin(camera.y),cp=cos(camera.y);
  float lon=camera.x+atan(p.x,cp*z-sp*p.y);
  float lat=asin(clamp(p.y*cp+z*sp,-1.,1.));
  vec2 uv=vec2(.5+lon/6.2831853,.5-lat/3.14159265);
  float lod=max(.05,log2(float(textureSize(dayTex,0).y)/(3.14159265*disc.z))-.42);
  lod+=.64*log2(1./max(z,.08));
  vec3 day=textureLod(dayTex,uv,lod).rgb;
  float sea=smoothstep(.048,.215,day.b-day.r);
  vec3 light=normalize(vec3(.60,.74,.79));
  vec3 normal=vec3(p,z);
  float sunlight=smoothstep(-.45,.99,dot(normal,light));
  vec3 rock=mix(day,vec3(dot(day,vec3(.26,.62,.12))),.155)*vec3(.945,1.075,1.035)+vec3(.016,.032,.052);
  vec3 water=day*vec3(.6,.95,1.1)+vec3(.01,.08,.13);
  water+=pow(max(dot(normal,normalize(light+vec3(0.,0.,1.))),0.),28.)*vec3(.24,.32,.33);
  vec3 earth=mix(rock,water,sea);
  float cloud=textureLod(cloudTex,uv,lod).r;
  float shade=textureLod(cloudTex,uv+vec2(.0009,-.0013),lod+.3).r;
  earth=mix(earth*(1.-.33*shade),vec3(.975,.993,1.),smoothstep(.105,.96,cloud)*.91);
  earth*=.39+.71*pow(sunlight,.7);
  earth+=vec3(.023,.054,.112)*(1.-sunlight);
  earth=mix(earth,vec3(.2,.587,.888),pow(1.-z,2.)*(.46+.42*sunlight));
  earth=mix(earth,vec3(.85,.967,1.),pow(1.-z,6.)*(.36+.68*sunlight));
  color=vec4(earth,clamp((1.-distanceToCenter)*disc.z+.5,0.,1.));
}`;

const image = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

/** The RC-2 relief is projected into the workbench camera on its actual paint frame. */
export async function loadDesktopRelief() {
  const textures = await Promise.all([image("/atlas/earth-day.jpg"),image("/atlas/earth-clouds.jpg")]);
  const canvas=document.createElement("canvas");
  const gl=canvas.getContext("webgl2",{antialias:false,depth:false,alpha:true,preserveDrawingBuffer:true});
  if(!gl) return null;
  const program=gl.createProgram();
  if(!program) return null;
  for(const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]] as const) {
    const shader=gl.createShader(type);
    if(!shader) return null;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))return null;
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;
  gl.useProgram(program);
  const activeTextures=textures.flatMap((bitmap,i)=>{
    const texture=gl.createTexture();
    if(!texture)return [];
    gl.activeTexture(gl.TEXTURE0+i);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.uniform1i(gl.getUniformLocation(program,i===0?"dayTex":"cloudTex"),i);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    return [texture];
  });
  const disc=gl.getUniformLocation(program,"disc"), rotation=gl.getUniformLocation(program,"camera");
  const masked=document.createElement("canvas");
  const wash=masked.getContext("2d")!;
  return {
    draw(ctx:CanvasRenderingContext2D,camera:Camera,x:number,y:number,radius:number,width:number,height:number,elapsed:number) {
      if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height;}
      gl.viewport(0,0,width,height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3f(disc,x,height-y,radius);
      gl.uniform2f(rotation,camera.center[0]*Math.PI/180,camera.center[1]*Math.PI/180);
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(elapsed<=920){ctx.drawImage(canvas,0,0,width,height);return;}
      if(masked.width!==width || masked.height!==height){masked.width=width;masked.height=height;}
      wash.clearRect(0,0,width,height);
      wash.drawImage(canvas,0,0,width,height);
      wash.globalCompositeOperation="source-atop";
      wash.fillStyle=atlasPhotoVeil(wash,x,y,radius,elapsed);
      wash.fillRect(0,0,width,height);
      if(elapsed>1820){
        wash.globalCompositeOperation="destination-in";
        wash.fillStyle=atlasReliefMask(wash,x,y,radius,elapsed);
        wash.fillRect(0,0,width,height);
      }
      wash.globalCompositeOperation="source-over";
      ctx.drawImage(masked,0,0,width,height);
    },
    dispose() {
      for(const texture of activeTextures)gl.deleteTexture(texture);
      gl.deleteProgram(program);
    },
  };
}
