import {activeBreak} from './breaks.js';
// Art-directed sky in the local launch frame, not an astronomical clock.
// Keep the sun fixed in the world across camera changes. The water, rig,
// shore and sky all use the same key direction and colour palette.
import * as T from './vendor/three.module.min.js';

const palettes={
  day:   {hour:0,beach:[-.76,.78,-.56],bay:[.55,.87,.79],key:0xfff5dd,sky:0xebf8ff,sea:0x93cbe5,rim:0xffedd3},
  sunset:{hour:1,beach:[-.89,.061,-.48],bay:[.215,.10,.977],key:0xffac65,sky:0xffd9d1,sea:0x7faacb,rim:0xffc69b},
  dawn:  {hour:2,beach:[.93,.079,.32],bay:[-.43,.078,.9],key:0xffceb1,sky:0xe9e6ff,sea:0x739dca,rim:0xffdbd4}
};
export function solar(s,dir){
  const c=palettes[s.timeOfDay]||palettes.sunset;
  dir.set(...(s.open?c.bay:c.beach)).normalize();
  // San Francisco's sky uses the same cardinal frame as the bridge.
  if(s.open&&activeBreak().id==='crissy'){
    if(c.hour===1)dir.set(-1,.055,-.16).normalize();
    if(c.hour===2)dir.set(1,.070,.17).normalize();
  }
  if(s.open&&activeBreak().id==='third'&&c.hour)dir.set(c.hour===1?-.71:.71,.09,c.hour===1?.71:-.71).normalize();
  if(s.open&&activeBreak().id==='hookipa'&&c.hour)dir.set(c.hour===1?1:-1,.08,.05).normalize();
  return c.hour;
}
export function sceneLight(scene){
  const fill=new T.HemisphereLight(),key=new T.DirectionalLight(),rim=new T.DirectionalLight();
  scene.add(fill,key,rim);
  let last=null,bay,location;
  return s=>{
    if(last===s.timeOfDay&&bay===s.open&&location===activeBreak())return;
    location=activeBreak();
    last=s.timeOfDay;bay=s.open;
    const c=palettes[last]||palettes.sunset;
    solar(s,key.position);
    fill.color.set(c.sky);fill.groundColor.set(c.sea);fill.intensity=c.hour?1.78:1.64;
    key.color.set(c.key);key.intensity=c.hour?3.64:2.74;
    rim.position.set(-key.position.z,.46,key.position.x);
    rim.color.set(c.rim);rim.intensity=c.hour?1.73:1.46;
  };
}

export const droplets=/*glsl*/`
uniform float hour;
vec3 tint(vec3 day,vec3 evening,vec3 morning){
  return hour<.5?day:hour>1.5?morning:evening;
}
vec3 mistLight(vec3 spray){
  return spray*tint(vec3(1.),vec3(1.08,.862,.811),vec3(1.02,.926,1.))
    +tint(vec3(0.),vec3(.055,.027,.053),vec3(.029,.011,.023));
}
`;
export const daylight=droplets+/*glsl*/`
vec3 lightTint(){
  return tint(vec3(1.,.96,.83),vec3(1.,.58,.24),vec3(1.,.77,.61));
}
// Fast sky radiance for both the dome and the rippled reflection.
vec3 airLight(vec3 dir,vec3 key){
  float view=max(0.,dot(dir,key));
  float halo=pow(view,6.);
  float h=max(0.,dir.y);
  vec3 horizon=tint(vec3(.81,.904,.976),vec3(1.,.52,.46),vec3(1.,.764,.684));
  vec3 glow=tint(vec3(1.,.974,.826),vec3(1.,.708,.28),vec3(1.,.916,.68));
  vec3 belt=tint(vec3(.416,.737,.936),vec3(.88,.364,.483),vec3(.776,.616,.764));
  vec3 high=tint(vec3(.092,.449,.769),vec3(.34,.286,.54),vec3(.364,.54,.794));
  vec3 top=tint(vec3(.029,.251,.526),vec3(.068,.134,.323),vec3(.098,.233,.498));
  vec3 sky=mix(mix(horizon,glow,halo),belt,smoothstep(.0,.235,h));
  sky=mix(sky,high,smoothstep(.095,.43,h));
  sky=mix(sky,top,smoothstep(.30,.86,h));
  return sky+lightTint()*(.18*pow(view,17.)+.56*pow(view,121.));
}
vec3 landLight(vec3 rgb,vec3 dir,vec3 key){
  float light=pow(max(0.,dot(dir,key)),8.);
  vec3 shade=tint(vec3(.91,1.,1.02),vec3(.52,.337,.523),vec3(.47,.517,.701));
  vec3 fog=tint(vec3(.041,.047,.051),vec3(.19,.075,.157),vec3(.17,.147,.215));
  return rgb*shade+fog+lightTint()*light*.13;
}
vec3 seaLight(vec3 water){
  return water*tint(vec3(1.,1.,1.),vec3(1.045,.731,.85),vec3(.967,.88,1.))
    +tint(vec3(0.),vec3(.017,.004,.051),vec3(.021,.013,.052));
}
`;

// Two cloud layers in projected sky coordinates. Lighting samples a
// nearby column towards the sun, grazing the up-sun edges of each bank.
export const cloudLight=/*glsl*/`
vec3 cloudscape(vec3 air,vec3 d,vec3 key,sampler2D grain,vec2 drift,float cover){
  float h=max(.001,d.y),ds=length(key-d);
  float sunward=max(0.,dot(key,d));
  vec2 plane=d.xz/(.135+h);
  vec2 q=plane*vec2(.132,.08)-drift;
  vec3 billow=texture2D(grain,q).rgb;
  vec2 detail=q*2.13+.027*(billow.rg-.5);
  vec3 small=texture2D(grain,detail+.3*drift).rgb;
  vec3 wisps=texture2D(grain,q*vec2(.37,1.63)+.15*small.rg+.43*drift).rgb;
  float mist=.66*wisps.r+.34*wisps.g;
  float density=.46*billow.r+.17*billow.g+.18*small.r+.1*small.g+.06*wisps.r+.03*small.b;
  float facing=texture2D(grain,q+.011*(key.xz-d.xz*.64)).r;
  float edge=clamp(.48+4.*(billow.r-facing)+.57*(small.r-.5),0.,1.);
  float depth=smoothstep(.435,.65,density+.048*cover);
  float opacity=smoothstep(.443,.542,density+.047*cover)*smoothstep(.008,.094,h);
  float glow=pow(sunward,5.);
  vec3 sunlit=tint(vec3(.998,.985,.923),vec3(1.,.487,.367),vec3(1.,.745,.751));
  vec3 blue=tint(vec3(.506,.647,.793),vec3(.177,.135,.315),vec3(.308,.366,.579));
  vec3 underside=tint(vec3(.864,.882,.932),vec3(.72,.283,.446),vec3(.65,.597,.751));
  float fringe=(1.-smoothstep(.25,.98,depth))*edge;
  vec3 cloud=mix(sunlit,mix(underside,blue,smoothstep(.025,.449,h+.3*depth)),depth);
  cloud+=lightTint()*((.16+.28*glow)*fringe+.12*glow+.14*(small.g-.5));
  cloud+=vec3(1.,.45,.35)*.49*glow*(1.-depth);
  vec3 col=mix(air,sunlit,.34*smoothstep(.44,.705,mist)*smoothstep(.02,.13,h));
  col=mix(col,cloud,.94*opacity);
  float radius=hour<.5?.026:.039;
  float disk=1.-smoothstep(radius-.0015,radius+.0015,ds);
  col+=lightTint()*exp(-8.6*ds)*(.68-.5*opacity);
  return mix(col,vec3(1.,1.,.891),disk*(1.-.71*depth*opacity));
}
`;
