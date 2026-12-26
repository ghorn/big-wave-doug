// Only the last raster pass moves to the GPU. Rust projects the same
// releases, transports the foam and sets packet width and dispersion.
// One instanced rectangle per footprint, strongest packet per texel.
import * as T from './vendor/three.module.min.js';
import {SIZE,wakePackets} from './wake.js';

const vertexShader=`
attribute vec4 bounds, axes, support, fan, packet, direction;
flat varying vec4 vAxes, vSupport, vFan, vPacket, vDir;
void main(){
  vec2 p=mix(bounds.xz,bounds.yw,position.xy);
  gl_Position=vec4(p*(2./float(${SIZE}))-1.,0.,1.);
  vAxes=axes; vSupport=support; vFan=fan;
  vPacket=packet; vDir=direction;
}`;

const fragmentShader=`
flat varying vec4 vAxes, vSupport, vFan, vPacket, vDir;
void main(){
  // Integer texel centers in stamp() in native/src/wake.rs.
  vec2 delta=gl_FragCoord.xy-.5-vAxes.xy;
  float along=dot(delta,vAxes.zw)/vSupport.z;
  float crossFlow=dot(delta,vSupport.xy),v=abs(crossFlow);
  if(abs(along)>1.||v>vDir.w)discard;
  float side=crossFlow>0.?1.:-1.;
  float taper=vSupport.w*(1.-along*along);
  float bias=1.+vFan.x*side;
  float d=(v-vFan.z)/vFan.w, k=v/vPacket.x;
  float bed=max(0.,1.-k*k);
  float foam=max(0.,1.-.56*d*d);
  float offset=v-vPacket.y;
  float envelope=max(0.,1.-.25*offset*offset/vPacket.z);
  float score=taper*(bed+.85*foam+.32*envelope);
  if(score<=0.)discard;
  // Monotone inverse rank in the depth buffer replaces the CPU weight
  // array. A single winner provides both the foam and signed slopes.
  gl_FragDepth=1./(1.+score);
  float slope=taper*envelope*envelope*bias*side*sin(vPacket.w*(v-vDir.x));
  vec2 slopes=128.+clamp(82.*slope*vec2(-vDir.z,vDir.y),-126.,126.);
  vec2 color=255.*taper*vec2(bed*(.8+.5*vFan.y),foam*bias*(1.-.18*vFan.y));
  gl_FragColor=floor(clamp(vec4(color,slopes),0.,255.))/255.;
}`;

export function wakeAtlas(renderer){
  const target=new T.WebGLRenderTarget(SIZE,SIZE,{depthBuffer:true});
  const scene=new T.Scene(),camera=new T.Camera();
  const geom=new T.InstancedBufferGeometry();
  geom.setIndex([0,1,2,2,3,0]);
  geom.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,1,1,0,0,1,0],3));
  const packets=new T.InstancedInterleavedBuffer(wakePackets(),24);
  packets.setUsage(T.DynamicDrawUsage);
  ['bounds','axes','support','fan','packet','direction'].forEach((name,i)=>{
    geom.setAttribute(name,new T.InterleavedBufferAttribute(packets,4,4*i));
  });
  const material=new T.ShaderMaterial({vertexShader,fragmentShader,
    blending:T.NoBlending,depthFunc:T.LessDepth,toneMapped:false});
  const mesh=new T.Mesh(geom,material);
  mesh.frustumCulled=false;
  scene.add(mesh);
  const gl=renderer.getContext(),blank=new Float32Array([0,0,128/255,128/255]);
  function draw(count){
    const prev=renderer.getRenderTarget(),auto=renderer.autoClear;
    try{
      renderer.setRenderTarget(target);
      renderer.autoClear=false;
      // Raw RGBA data, independent of sky color and premultiplication.
      gl.clearBufferfv(gl.COLOR,0,blank);
      if(count){
        renderer.clearDepth();
        geom.instanceCount=count;
        // The native producer rewrites this prefix. No draw reads the tail.
        packets.clearUpdateRanges();
        packets.addUpdateRange(0,count*packets.stride);
        packets.needsUpdate=true;
        renderer.render(scene,camera);
      }
    }finally{
      renderer.setRenderTarget(prev);
      renderer.autoClear=auto;
    }
  }
  return {texture:target.texture,draw};
}
