import * as T from './vendor/three.module.min.js';
import {begin,end} from './native.js';
import {reflectionX} from './shape.js';

// A patch of transmitted light, including only the rider and board.
// Opaque surfaces still own their true depth. Never punch holes through
// the curtain to let the sky, coastline or unrelated objects through.
export const transmission=/* glsl */`
uniform sampler2D glassImage;
uniform mat4 glassMatrix;
uniform float glassStrength;
uniform vec3 glassEye;
vec3 throughWater(vec3 light, vec3 point, float turbidity){
  if(glassStrength<=0.||distance(cameraPosition,glassEye)>.001)return light;
  vec4 clip=glassMatrix*vec4(point,1.);
  vec2 uv=.5+.5*clip.xy/max(.001,clip.w);
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(clip.w<=0.||edge>=.5)return light;
  // Small refractive scatter, in the same moving pattern as the foam.
  vec2 shift=(light.rb-light.g)*.014;
  vec4 rig=texture2D(glassImage,uv+shift);
  float trans=glassStrength*(1.-smoothstep(.41,.5,edge))*rig.a
             *exp(-.24-.70*clamp(turbidity,0.,1.));
  vec3 wet=sqrt(max(rig.rgb,vec3(0.)))*vec3(.78,.93,.96)+vec3(.007,.065,.075);
  return mix(light,wet,trans);
}
`;

// The main pocket can be far away while the opposing jet crosses
// the lens. Bound the projection of the sightline onto the crest by
// the rider window and the eye, in the same local X as sea_build.
const riderHalf=2.55;
function reflectedCover(s,eye,body){
  if(!s.cross)return false;
  const seam=reflectionX(s);
  // Reflected release span from shape.rs, leading to trailing side.
  return Math.max(eye,body+riderHalf)>=seam-9.4 &&
         Math.min(eye,body-riderHalf)<=seam+17.5;
}

export function transmissionView(renderer,scene,sea){
  const uniforms=sea.uniforms;
  let target;
  const lens=new T.PerspectiveCamera(),focus=new T.Vector3(),clip=new T.Matrix4();
  const layer=9;
  // A second pass only when the view may cross the breaking crest.
  // Reuse a small offscreen buffer independently of screen resolution.
  return (camera,rig,s,at=null)=>{
    if(!s.open)sea.prepareDepth(camera);
    const w=uniforms.glassStrength;
    w.value=0;
    if(s.open||!rig.group.visible||s.developed<.24||rig.group.parent!==scene)return;
    const local=s.shoreward?Math.abs(s.pocket)<115:s.pocket<25&&s.pocket>-66;
    if(!local&&!s.kick&&!s.sheet&&!s.splash&&!at&&
       !reflectedCover(s,camera.position.x,rig.group.position.x))return;
    const start=begin();
    if(!target){
      target=new T.WebGLRenderTarget(320,320,{generateMipmaps:false});
      uniforms.glassImage.value=target.texture;
    }
    if(!rig.transmission){
      rig.group.traverse(o=>{if(o!==rig.submerged)o.layers.enable(layer)});
      scene.traverse(o=>{if(o.isLight)o.layers.enable(layer)});
      rig.transmission=true;
    }
    camera.updateMatrixWorld();
    focus.copy(at||rig.group.position);
    if(!at)focus.y+=.48*s.stand;
    focus.applyMatrix4(camera.matrixWorldInverse);
    if(focus.z>-.1)return;
    // Crop to the board, even if the main camera has a lens shift.
    // A square frustum with the same centre of projection is sufficient.
    lens.position.copy(camera.position);
    lens.quaternion.copy(camera.quaternion);
    lens.layers.set(layer);
    const k=camera.near/-focus.z,half=at?3.9:riderHalf;
    lens.projectionMatrix.makePerspective(k*(focus.x-half),k*(focus.x+half),
      k*(focus.y+half),k*(focus.y-half),camera.near,camera.far);
    lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
    lens.updateMatrixWorld();
    clip.multiplyMatrices(lens.projectionMatrix,lens.matrixWorldInverse);
    uniforms.glassMatrix.value.copy(clip);
    uniforms.glassEye.value.copy(camera.position);
    const alpha=renderer.getClearAlpha(),prev=renderer.getRenderTarget();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    renderer.render(scene,lens);
    renderer.setRenderTarget(prev);
    renderer.setClearAlpha(alpha);
    w.value=at?.88:1;
    end('water.transmission',start);
  };
}
