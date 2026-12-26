import {rollerDepth} from './roller-depth.js';
import {sceneryRandom} from './random.js';
import {clamp,smooth,mix} from './math.js';
import {surfaceTile,surfaceLight,movingSkin,waveTransport} from './surface-light.js';
import {transmission} from './transmission.js';
import {wasm,begin,end} from './native.js';
import {sprayState} from './spray-state.js';
import {showJetFeedback,makeJetSkin,jetSkinSampling} from './jet-visual.js';
import {solar,daylight,cloudLight} from './daylight.js';
import * as T from './vendor/three.module.min.js';
import {makeWhitewater} from './whitewater.js';
import {extraRows,crestShading,lipExtinction} from './crest.js';
import {plunge,layerWeight,layerZ,baseAngle} from './plunge.js';
import {flatAngle,profile as baseProfile,section} from './shape.js';
import {makeSplash} from './splash.js';
import {makeSpill} from './spill.js';
import {paintCoast} from './coast.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {ARC} from './eddies.js';
import {makeFoam,patch,W,H,SCALE,BASE} from './foam.js';
import {wakeAtlas} from './wake-atlas.js';
import {ACROSS,RANGE,SIZE,wakeMap} from './wake.js';

const {sin,cos,max} = Math;

// A tile of band-limited value noise. Its channels carry different frequency bands
// for the long swell, wind ripples and spray. Generated once, without image requests.
export function oceanNoise() {
  const n=512, data=new Uint8Array(n*n*4);
  const random=sceneryRandom(546118);
  function noise(f) {
    const grid=new Float32Array(f*f), out=new Float32Array(n*n);
    for(let i=0;i<grid.length;i++) grid[i]=random();
    for(let j=0;j<n;j++) {
      let v=j*f/n,b=Math.floor(v),p=b*f,q=(b+1)%f*f;v=smooth(v-b);
      for(let i=0;i<n;i++) {
        let u=i*f/n,a=Math.floor(u),c=(a+1)%f;u=smooth(u-a);
        out[j*n+i]=mix(mix(grid[p+a],grid[p+c],u),mix(grid[q+a],grid[q+c],u),v);
      }
    }
    return out;
  }
  const layers=[8,16,32,64,128,256,512].map(noise);
  for(let i=0;i<n*n;i++){
    for(let j=0;j<3;j++){
      let s=0,a=1,w=0;
      for(let k=j*2;k<7;k++){s+=layers[k][i]*a;w+=a;a*=.59;}
      data[i*4+j]=Math.round(255*clamp((s/w-.5)*1.45+.5));
    }
    data[i*4+3]=Math.round(255*layers[6][i]);
  }
  const tex=new T.DataTexture(data,n,n);
  tex.generateMipmaps=true;
  tex.wrapT=tex.wrapS=T.RepeatWrapping;
  tex.minFilter=T.LinearMipMapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}


// Render the pressure head on the actual mesh, rig and spray contacts.
function profile(a,r,s,p,water){
  baseProfile(a,r,s,p);
  if(a<1.6&&r.spillAge==null){
    const field=water||plunge(s);
    if(field)p.y+=layerWeight(a)*field.height(r.u,layerZ(a,r));
  }
  const d=patch(s)?.height(r.d,a)||0;
  if(d){
    const angle= Math.max(0,a);
    p.y+=d*cos(angle);p.z+=d*sin(angle);
  }
  return p;
}

export {profile,section};
// Used by individual filaments and spray. The indexed water mesh below
// resolves the contact more precisely against its own triangle edges.
const receivingPoint={};
export function receivingHeight(r,s,z){
  const a=z>=0?flatAngle(z,r):baseAngle(z,r);
  return profile(a,r,s,receivingPoint).y;
}
// The flats stretch to the horizon. Their coarser rows span several metres
// far out, so sampling the unsimplified chop can put a slow board well
// above or below the rendered water. Match the mesh between these rows.
export const trough=39;
const flats=Array.from({length:trough+1},(_,i)=>{
  const v=(i-trough)/trough;
  return v*(2.4+47*v**6);
});
export function surface(x,a,s) {
  const r=section(x,s),p=new T.Vector3();
  if(a>=0||a<=flats[0])return profile(a,r,s,p);
  const i=flats.findIndex(row=>row>=a),lo=flats[i-1],hi=flats[i];
  return profile(lo,r,s,p).lerp(profile(hi,r,s,new T.Vector3()),(a-lo)/(hi-lo));
}

const common = /*glsl*/`
uniform sampler2D uNoise;
uniform sampler2D coast;
uniform float shoreHand;
uniform vec3 uSun;
uniform float time,seaTime,previousPeriod;
uniform float travel,shoreSpeed;
uniform float lead;
uniform vec3 skyTint,deepTint,foamTint;
uniform float haze;
uniform vec4 coastMix; // Nazaré, Mavericks, The Wedge, Pipeline
varying vec3 vPos;
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float randomScreen(){return fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}
${daylight}
vec3 sky(vec3 d){
  vec3 hue=airLight(d,uSun);
  vec3 marine=tint(vec3(.75,.833,.915),vec3(.74,.481,.568),vec3(.726,.687,.814));
  return mix(hue*skyTint,marine,haze*(.64-.31*max(0.,d.y)));
}
// Atlas spans ±128° around +Z. Reflect chart X only for a right break.
// The transparent outer margins clamp to empty ocean on the offshore side.
vec3 distantSea(vec3 ray){
  float az=atan(ray.x,ray.z);
  float y=abs(ray.y);
  vec2 uv=vec2(.85*az,8.*y-.007*seaTime);
  float undulation=texture2D(uNoise,uv).r-.5;
  vec3 skyEdge=sky(normalize(vec3(ray.x,.04+.05*undulation,ray.z)));
  float sunPath=pow(max(0.,dot(ray.xz,normalize(uSun.xz))),62.);
  float silver=sunPath*(.22+.31*undulation)*exp(-5.*uSun.y);
  vec3 deep=seaLight(vec3(.041,.205,.28))+.085*undulation;
  return mix(deep,skyEdge,.51+.20*exp(-18.*y))+silver*lightTint();
}
vec2 shoreUV(vec3 d){
  return vec2(.5+atan(-d.x*shoreHand,d.z)/4.468,(d.y+.011)/.37);
}
`;
const skyFrag = common + cloudLight + /*glsl*/`
void main() {
  vec3 d=normalize(vPos-cameraPosition);
  vec3 color=cloudscape(sky(d),d,uSun,uNoise,vec2(-seaTime*.001,0.),haze*1.44+.11*coastMix.x);
  color=mix(color,sky(d),.31*coastMix.y);
  if(d.y<.0001) color=mix(distantSea(d),color,smoothstep(-.002,.0001,d.y));
  vec4 island=texture2D(coast,shoreUV(d));
  color=mix(color,landLight(island.rgb,d,uSun),island.a*smoothstep(-.009,.001,d.y));
  gl_FragColor=vec4(color+.012*(randomScreen()-.5),1.);
}
`;

const oceanFrag = common + transmission + lipExtinction + surfaceLight + movingSkin + jetSkinSampling + /*glsl*/`
varying vec4 vFlow; varying float vRearZ; varying vec2 vJet; varying float vThin; varying vec3 vn;
varying float vShade; varying vec4 vField; varying vec2 vCap; varying vec3 vHit;
uniform vec3 board;
uniform float wash;
uniform float formation,reefSlab;
uniform float advance;
// Wind chop, spill fraction, nominal scale and lip impact position.
uniform vec4 surf;
uniform float boardA,throughJet,backWake;
uniform float kickOut;
uniform vec2 boardAxis;
uniform vec3 railWash;
uniform sampler2D trail;
uniform sampler2D waterField;
uniform float fieldLeft;
// Old bubble rafts collect at boundaries between coalescing patches.
// The difference of the two shortest distances yields an irregular net.
// The wave and vortex fields warp the pattern independently of Doug.
float raftNet(vec2 p){
  vec2 cell=floor(p),q=fract(p);
  vec2 closest=vec2(8.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 i=vec2(float(x),float(y));
    vec3 h=fract((cell+i).xyx*vec3(.137,.142,.109));
    h+=dot(h,h.yzx+31.32);
    vec2 at=i-q+.11+.78*fract((h.xx+h.yz)*h.zy);
    float d=dot(at,at);
    closest=vec2(min(closest.x,d),min(closest.y,max(closest.x,d)));
  }
  return sqrt(closest.y)-sqrt(closest.x);
}
void main(){
  vec3 eye=cameraPosition-vPos;
  float dist=length(eye);
  vec3 V=eye/dist;
  float a=vField.x;
  float edge=vField.y;
  float height=vField.z;
  float depth=vField.w;
  float x=vPos.x+travel;
  float z=vPos.z;
  float d=lead+vPos.x;
  float face=smoothstep(-.3,.87,a);
  float cover=smoothstep(2.,3.5,a);
  float wall=smoothstep(.05,1.6,a)*(1.-smoothstep(1.65,3.45,a));
  // In a set the outer flat is also the previous member's rear.
  float joining=previousPeriod>0.?smoothstep(2.,8.,vFlow.x):0.;
  float offshore=(1.-smoothstep(-1.3,.08,a))*(1.-joining);
  vec2 coord=(vec2(d-fieldLeft,a*${ARC.toFixed(1)}+${BASE.toFixed(1)})*${SCALE.toFixed(1)}+.5)/vec2(${W.toFixed(1)},${H.toFixed(1)});
  vec4 dye=texture2D(waterField,coord);
  vec2 drift=(dye.rg*255.-128.)/78.;
  float eddy=dye.b;
  float head=(dye.a*255.-128.)/550.;
  // A material coordinate compresses in the fast return flow at the
  // trough and stretches at the lip. Vortex tracers fold both axes.
  float arc=a*${ARC.toFixed(1)};
  float rise=arc-.625*min(0.,arc)-2.5*(1.-exp(-.25*max(0.,arc)));
  rise-=.47*max(0.,arc-17.)+.29*max(0.,arc-23.);
  // Keep the wavelets in metre scale over the unusually long run
  // of a large swell. Blend across the trough with the flat-water UV.
  rise+=max(0.,arc)*(.26+.75*surf.y+.33*max(0.,surf.z-1.));
  float s=rise-1.65*time;
  // The front travels toward +Z. Leave the old foam in shore
  // coordinates on the flats. Extend its approximate arc length up
  // the face without stretching the trough into a horizontal seam.
  if(coastMix.x>.5){
    float front=smoothstep(-.15,.32,a);
    s=mix(surf.w-z,22.*a+3.*sin(a),front)-advance*time;
  }
  // Reserve the sheet chart for advected rafts. A folded surface has no
  // single-valued height or arc coordinate across the nose and underside.
  vec2 uv=vec2(x,s)-drift*.83;
  float shoulder=max(joining,smoothstep(.0,2.9,-vJet.x));
  vec3 geomN=dot(vn,vn)>.000001?normalize(vn):vec3(0.,-1.,0.);
  vec3 uphill=vec3(0.,-geomN.z,geomN.y)/max(.001,length(geomN.yz));
  vec3 world=vec3(x,vPos.y,vFlow.x+shoreSpeed*(seaTime-1.));
  vec3 dyeOffset=(drift.x*cross(geomN,uphill)+drift.y*uphill)*(1.-smoothstep(2.,2.95,a));
  vec3 materialPoint=world-dyeOffset;
  vec3 weights=planeWeights(geomN);
  Skin skin=traceSkin(materialPoint,geomN,weights,vec3(0.,vFlow.yz),vFlow.w,seaTime-1.);
  // Deep colour varies on a much longer scale than capillary relief.
  vec2 bulk=vec2(materialPoint.x+.19*materialPoint.y,.73*materialPoint.y-materialPoint.z);
  vec3 broad=texture2D(uNoise,bulk*.019+vec2(.004,-.002)*seaTime).rgb;
  vec2 bend=broad.xy-.5;
  vec3 chop=suspendedAir(uNoise,materialPoint+vec3(.28,-.43,.11)*seaTime+
                         vec3(bend,.0)*.44,weights);
  vec2 folded=uv+.61*bend+.17*(chop.rg-.5);
  vec3 grain=texture2D(uNoise,vec2(.39*bulk.x+.075*world.z,.23*world.y+.32*world.z)
                      +.009*chop.gr+vec2(.011,-.023)*seaTime).rgb;
  vec3 ripple=vec3(skin.air,grain.b);
  vec3 silk=vec3(.56*skin.air.x+.44*chop.r,chop.g,broad.b);
  vec3 fleck=vec3(grain.r,skin.air.y,grain.g);
  float wind=dot(chop-vec3(.5),vec3(.62,.51,.37))+.25*(ripple.y-.5);
  float streak=dot(silk-vec3(.5),vec3(.6,.47,.28));
  float surface=mix(wind,streak,.26*wall);
  float detail=1.-smoothstep(13.,48.,dist);
  float perturb=(.65+offshore*1.07+.68*eddy+.49*surf.x)*(.46+.54*detail);
  perturb*=1.-.38*coastMix.x-.22*coastMix.w;
  vec3 N=geomN;
  if(vJet.x<0.||joining>0.){
    // Long back rows cannot resolve the gradients of the short waves.
    // Differentiate rearChop (rear.js / sea.rs) in metres here instead
    // of stretching a vertex slope across a multi-metre triangle.
    vec3 kx=vec3(.7,2.4,3.2),kz=vec3(-1.2,1.94,-.72);
    float dt=joining>0.?previousPeriod:0.;
    vec3 phase=kx*x+kz*(vRearZ-dt*shoreSpeed)+vec3(2.13,3.73,-2.6)*(time-1.+dt);
    vec3 grad=vec3(.073,.055,.032)*cos(phase);
    // Treat the unresolved wind chop as a distribution of normals.
    // Its width attenuates coherent sun glints from the three resolved
    // harmonics as the projected area of a pixel increases.
    float strength=.12+.43*(1.-smoothstep(4.,34.,dist));
    float fade=max(joining,smoothstep(.28,4.4,-vJet.x))*(1.-smoothstep(76.,186.,dist))
                 *strength*sat(.48+.56*chop.r+wind*.37);
    N=normalize(N-N.y*fade*vec3(dot(grad,kx),0.,dot(grad,kz)));
    perturb+=shoulder*(.68+.34*detail)*(.53+.47*broad.g);
  }
  float glintVariance=reflectedVariance(materialPoint,.40*perturb);
  vec3 T=vec3(0.,N.z,-N.y)/max(.001,length(N.yz));
  vec3 B=cross(T,N);
  // The rolled-back skin uses a different parameter from the face.
  // On the shoulder use the same offshore metre coordinate as rearA.
  float wakeY=mix(a-boardA,(board.z-vPos.z)/10.,backWake);
  vec2 wakeUV=.5+vec2(vPos.x,wakeY*${ACROSS.toFixed(1)})/${(2*RANGE).toFixed(1)};
  vec4 track=texture2D(trail,wakeUV+.0044*(chop.rg-.5)+.0025*(ripple.rg-.5));
  float rearMask=vJet.y;
  float sideMask=mix(1.-smoothstep(2.92,3.18,a),rearMask,backWake);
  vec2 crestSlope=sideMask*(track.ba*255.-128.)/82.;
  track*=sideMask;
  float wakeEnergy=max(track.r,track.g);
  N=normalize(N-.27*(B*crestSlope.x+T*crestSlope.y));
  // Native winding points inward, hence a positive height derivative.
  // Keep the wakes resolved even in sheltered, nearly glassy water.
  N=normalize(N+perturb*(.40*skin.gradient+.076*(B*(chop.r-.5)+T*(chop.g-.5))));
  if (!gl_FrontFacing) N=-N;
  vec3 R=reflect(-V,N);
  float facing=sat(dot(N,V));
  float fresnel=waterFresnel(facing);
  float spark=max(0.,dot(R,uSun));
  float facingSun=max(0.,dot(-V,uSun));

  // Transmitted light through a thin crest and reflected sky over a
  // deeper, shadowed trough. The overhang screens the warm key light.
  float lit=mix(smoothstep(-5.,20.,d),.69-.53*depth,coastMix.x);
  float over=depth*formation;
  float barrel=over*wall;
  float silver=smoothstep(.62,1.05,height+.09*wind);
  float shafts=.35*broad.g+.38*chop.r+.27*skin.air.x;
  float blue=.08+wall*.15+.14*lit+.33*height+.09*surface+.13*bend.x;
  float jade=smoothstep(.21,1.,height+.06*wind+.075*bend.x);
  vec3 water=mix(vec3(.007,.07,.182),vec3(.002,.45,.56),sat(blue));
  water=mix(water,vec3(.009,.673,.656),sat(jade*.92+.11*lit));
  float light=.34+.48*shafts+.48*max(0.,N.z)+.14*N.y;
  water*=mix(1.,light,wall*.82);
  water*=1.-.43*barrel-.13*cover*over;
  water+=vec3(.11,.28,.22)*silver*(.20+shafts*.79);
  water+=vec3(.03,.13,.10)*jade*max(0.,2.*shafts-1.);
  water+=vec3(.078,.126,.109)*streak+.031*wind;
  water=mix(water,vec3(.023,.235,.34)+wind*.11,offshore*.79);
  water+=vec3(.02,.15,.128)*sat(eddy*1.7+head*1.1);
  // Long, refracted bands of light run down the face under the lip.
  // Keep the optical depth separate from the small advected ripples.
  vec2 beamUV=vec2(.093*x+.012*vPos.y-.018*z,.008*vPos.y+.021*z);
  vec3 beam=texture2D(uNoise,beamUV+.014*bend+vec2(.012,.007)*seaTime).rgb;
  float streaks=smoothstep(.28,.85,.53*beam.x+.23*beam.g+.24*silk.r);
  float scatter=(.3+silver*.51+streaks*.23)*(.78+.36*lit)*(1.-.39*over);
  water*=1.-wall*(.19+.12*surf.x)*(1.-streaks)-.09*surf.x*(1.-jade);
  water+=vec3(.079,.23,.175)*streaks*scatter*wall;
  water+=vec3(.19,.09,.045)*surf.y*smoothstep(.14,.98,height)*(.26+.51*beam.x);
  water=seaLight(water);
  vec3 skyR=sky(R);
  // Wind-roughened water resolves only broad shapes in the skyline.
  if(R.y>-.022 && R.y<.36 && R.z>-.60){
    vec4 coastR=textureLod(coast,shoreUV(R),3.4);
    skyR=mix(skyR,landLight(coastR.rgb,R,uSun),.76*coastR.a*smoothstep(-.022,.018,R.y));
  }
  float horizon=smoothstep(-.07,.22,R.y);
  vec3 reflection=mix(vec3(.019,.205,.31)+.061*wind,skyR,horizon);
  float skyVisible=smoothstep(-.38,.34,R.z+.32*lit-.37*cover-.30*over);
  vec3 opposite=mix(vec3(.008,.105,.185),vec3(.10,.58,.60),smoothstep(-.38,.96,R.y+wind*.08));
  reflection=mix(opposite,reflection,.15+.85*skyVisible);
  water=mix(water,reflection,(.047+.89*fresnel)*(.68+.32*skyVisible));
  water+=lightTint()*(.18*glintLobe(spark,24.,glintVariance)+.61*glintLobe(spark,142.,glintVariance)+2.6*glintLobe(spark,1200.,glintVariance))*skyVisible*(1.-.70*wall);
  float sheen=max(0.,dot(R,normalize(vec3(.27,.65,.5))));
  water+=vec3(.73,1.,1.)*(.11*pow(sheen,32.)+.34*pow(sheen,410.))*(1.-.58*over);
  // Stretch bubble filaments with the resolved currents. Persistent
  // tracer density determines where the fine white foam collects.
  vec3 lace=mix(texture2D(uNoise,folded*vec2(.082,.067)+.023*ripple.gr).rgb,
                vec3(chop.b,skin.air.y,grain.b),.74*smoothstep(.08,1.76,a));
  float veins=1.-smoothstep(.006,.105,abs(lace.x-.5)+.015*fleck.g);
  float threads=smoothstep(.18,.47,streak+.11*wind);
  float broken=smoothstep(.39,.77,broad.r*.58+chop.r*.42+.38*eddy);
  float filament=veins*(.36*ripple.x+.8*fleck.r)*smoothstep(.23,.61,silk.g);
  filament*=1.-.48*wall*(1.-eddy);
  water+=vec3(.43,.86,.76)*wall*((.28*threads+.21*filament)*(.3+broken)+.16*eddy);
  // Mottled silver air pockets in the moving green water.
  float glints=smoothstep(.58,.84,grain.g*.40+fleck.g*.32+ripple.g*.28);
  float froth=smoothstep(.32,.79,broad.r+.20*wind+.66*eddy);
  float threadLight=smoothstep(.49,.77,silk.g*.56+ripple.y*.44);
  water+=vec3(.34,.63,.62)*(.14*threadLight+glints*(.28+.41*froth)+.10*(grain.g-.5))*face;
  // Differing suspended load and transmission. Contrast is strongest
  // where the lip shields the pocket, weakest in flat reflected light.
  if(dot(coastMix,vec4(1.))>.5){
    float gleam=dot(water,vec3(.22,.63,.15));
    float flush=smoothstep(.3,.96,height+.16*streak-.18*(1.-shafts));
    float sunlight=sat(.40*lit+.38*streaks+.22*shafts-.42*barrel);
    float sand=smoothstep(-.54,.75,.5-a+1.65*bend.y+.31*wind);
    float trough=1.-smoothstep(.02,.83,a);
    vec3 atlantic=mix(vec3(.012,.078,.164),vec3(.014,.274,.367),sunlight+.2*flush);
    vec3 cold=mix(vec3(.018,.118,.122),vec3(.122,.438,.346),sunlight+.15*flush);
    vec3 wedge=mix(vec3(.018,.184,.209),vec3(.115,.432,.322),sunlight+.34*flush);
    wedge=mix(wedge,vec3(.376,.305,.249)+.21*shafts,.56*sand);
    vec3 pipe=mix(vec3(.014,.096,.232),vec3(.013,.346,.473),sunlight);
    pipe=mix(pipe,vec3(.38,.825,.793),flush*(.6+.32*shafts));
    vec3 localWater=atlantic*coastMix.x+cold*coastMix.y+wedge*coastMix.z+pipe*coastMix.w;
    float heavy=dot(coastMix,vec4(.76,.82,.70,.76));
    localWater*=1.-.32*barrel-.09*over;
    localWater+=dot(coastMix,vec4(.32,.27,.48,.47))*(gleam-.39);
    float reflected=sat(.46*fresnel+.24*offshore+.47*trough);
    localWater=mix(seaLight(localWater),skyR,.41*reflected);
    water=mix(water,localWater,heavy);
    water+=lightTint()*.42*glintLobe(spark,170.,glintVariance)*skyVisible;
    water+=.18*max(0.,gleam-.68);
    water+=.084*vec3(.78,.93,1.)*streaks*streaks*wall;
  }
  float foot=smoothstep(-2.5,.0,a)*(1.-smoothstep(-.06,.58,a));

  // vHit carries transported air and free-surface displacement.
  float breakers=vHit.x*(.22+.33*grain.g+.36*lace.g);
  float boiling=vHit.x;
  float border=1.-smoothstep(.01,1.7,edge+wind*1.68+streak*1.59-.75*eddy);
  border*=smoothstep(.025,.44,depth);
  float churn=border*(.17+.86*formation)+.17*cover*formation*depth+breakers*formation
        +boiling*.37*(1.-smoothstep(13.,22.,z))+foot*(.02+.24*(1.-lit))+.64*eddy;
  // The heavily aerated water behind a breaker drains across the
  // trough, thinning into broken chains of bubble rafts.
  float washline=1.-smoothstep(.19,1.04,abs(a+.07+wind*.28+streak*.18));
  float plume=vHit.x;
  // On the two peeling shoulders the wash follows the local fall of
  // the lip. Use the same breaking field as the airborne foam.
  if(coastMix.x>.5){
    plume=depth*smoothstep(.24,.98,depth);
    boiling=plume;
    churn=border*(.02+.95*depth)+.22*cover*depth+.54*eddy;
    churn+=.12*plume*washline;
  }
  float ribbons=smoothstep(.37,.73,.45*lace.g+.22*broad.g+.33*chop.x);
  churn+=(1.-.53*coastMix.x)*washline*plume*(.16+.27*ribbons+.30*veins)+.17*surf.x*wind*wind;
  // Remnants of entrained air run ahead of the rolling mass, leaving
  // a thinning fringe in contact with the underlying moving surface.
  float curtain=surf.y*smoothstep(.04,.52,depth)*smoothstep(-.27,.16,a-vCap.y+.20*wind+.21*streak);
  float runout=surf.y*plume*smoothstep(vCap.y-.43,vCap.y+.07,a);
  churn=churn*(1.-surf.y*.40*washline)+runout*(.15+.28*ribbons)+.09*wind+curtain*(.29+.21*lace.g);
  float aeration=churn+.28*lace.r+.30*chop.g+.135*fleck.r+.17*filament+.28*surface;
  // Fracture the white sheet into channels and let the dark water
  // show through the residual foam washing out on the flats.
  aeration-=.29*offshore*boiling;
  float foam=smoothstep(.76,.98,aeration)+.34*pow(max(0.,1.-edge*.18),2.)*threads;
  foam+=filament*sat(.72*eddy+.58*churn);
  foam+=froth*sat(.10+eddy*1.3+.37*silver)*(filament+.48*glints)*face;
  vec3 white=mix(vec3(.29,.61,.71),vec3(1.,.99,.938),
     sat(.28+.21*lit+.155*border+.20*N.y+.27*chop.x+.29*facingSun-.18*barrel));
  white+=.14*(fleck.r-.5)+.15*(ripple.b-.5);
  white*=.91+.17*chop.g+.06*wind-.17*over*(.7+wind);
  if(dot(coastMix,vec4(1.))>.5){
    // Oblique, broken lines of spent foam. A broad sand backwash runs
    // through the lower Wedge. The large Atlantic peak has isolated belts.
    vec2 ink=uv+1.84*bend+.45*(chop.gr-.5)+.14*(ripple.xy-.5)+.07*(fleck.gr-.5);
    vec2 p=vec2(ink.x+.34*ink.y,.96*ink.y-.36*ink.x);
    float band=texture2D(uNoise,p*vec2(.009,.028)+.015*bend).r;
    float patches=smoothstep(.36,.68,band+.13*wind);
    float toeWash=1.-smoothstep(.08,1.28,a+.4*bend.x);
    float old=.93*coastMix.z*sat(.29+.98*toeWash+.22*plume+.38*bend.y)
      +(.39+.26*toeWash)*coastMix.x*smoothstep(.52,.81,band+.16*chop.r)
      +.43*coastMix.y*sat(.14+.68*toeWash+.39*plume)+.27*coastMix.w*toeWash;
    float width=.036+.089*patches+.13*toeWash*coastMix.z;
    // Resolve bubble channels near the rider and fade their edges with distance.
    float network=raftNet(p*vec2(.32,.39));
    float net=(1.-smoothstep(.002,width+.05*grain.g,network+.083*(ripple.g-.52)))*(1.-smoothstep(38.,82.,dist*(1.-.75*coastMix.x)));
    float suds=sat(net*(.7+.48*fleck.y)+.46*patches*veins+.62*smoothstep(.68,.82,band+.2*wind));
    float foamLine=old*suds*(.29+.78*patches)*(1.-smoothstep(2.51,3.08,a));
    foam+=foamLine*(.78+.36*lace.g);
    // Runout from the pitching lip. Keep a ragged edge on the flats,
    // with more area and darker water between rafts at Mavericks.
    float advancing=smoothstep(.04,.74,vHit.x+.33*vHit.y+.18*wind+.21*bend.x);
    float spent=plume*(1.-coastMix.x);
    float gaps=sat(.35+.47*suds+.37*ribbons+.28*wind+.20*lace.y);
    foam+=spent*advancing*gaps;
    foam+=coastMix.y*plume*(.37+.52*lace.y+.17*fleck.y)*sat(.11+washline);
    white=mix(white,vec3(.77,.793,.831)+.27*(ripple.y-.43)+.09*wind,.64*coastMix.y);
    white=mix(white,vec3(.907,.838,.743)+.32*(grain.y-.51)+.11*streak,.49*coastMix.z);
    white*=1.-spent*sat(.97-gaps)*.81;
  }
  // Expose the cavities and raised leading rims of the impact wave.
  float bore=smoothstep(.014,.46,vHit.y+.13*wind)*sat(1.6*vHit.x+.3);
  // Wind-stretched foam rafts break up in the returning current.
  vec2 driftUV=vec2(x,z+2.7*time)-.73*drift+.58*vec2(vHit.y,-vHit.y);
  vec3 cells=texture2D(uNoise,.058*driftUV+.028*chop.rg).rgb;
  vec3 bubbles=texture2D(uNoise,.27*driftUV+.056*cells.rg).rgb;
  float frothEdge=.45*cells.r+.23*cells.g+.22*bubbles.r+.1*bubbles.g;
  float headroom=sat(.79*vHit.x+.63*bore);
  float holes=smoothstep(.27,.68,frothEdge+.12*headroom-.04);
  foam+=bore*(.29+.36*ribbons+.21*filament)+.27*vHit.x;
  foam*=1.-headroom*(1.-holes)*.91;
  white=mix(white,vec3(.16,.405,.46)+vec3(.89,.69,.62)*holes
    +.24*(bubbles.g-.5)+.21*(cells.g-.5),headroom);
  water*=1.-.18*sat(-4.*vHit.y);
  // Foam remains as the hollow section closes into a turbulent bore.
  float collapseFoam=smoothstep(.05,.88,vHit.z*(1.-smoothstep(1.56,3.14,a))+.43*(cells.x-.5)+.32*(bubbles.r-.5));
  foam+=collapseFoam*(.55+.42*holes+.38*bubbles.g+.16*filament);
  white=mix(white,vec3(.73,.87,.90)+.26*(cells.r-.4)+.22*(bubbles.g-.45),collapseFoam*.73);
  white=mistLight(white);
  water=mix(water,white,sat(foam)*(1.-.12*offshore));
  // Reduce the ambient term only where the projected sheet hides sky.
  float roof=vShade;
  water=mix(water,seaLight(vec3(.015,.074,.109))+.46*water,
            roof*(.79+.16*coastMix.w)*(1.-.62*sat(foam)));
  water=mix(water,seaLight(vec3(.022,.21,.29))+.10*wind+.49*skyR*fresnel,smoothstep(4.9,7.5,a)*.61);
  ${crestShading}
  if(shoulder>0.){
    // The back sees an open sky, with foam blown off the crest.
    float windward=sat(N.y*.50+.43*max(0.,dot(N,uSun))+.21*surface);
    vec3 lee=seaLight(mix(vec3(.008,.061,.126),vec3(.018,.29,.35),windward));
    // A ray below the horizon intersects the surrounding sea. Estimate
    // one more reflection about its mean plane, weighted at that second
    // interface. Resolve the sky in the reflected direction, averaging
    // out the second highlight. This omits occlusion by nearby crests.
    float down=max(0.,-R.y);
    float incidence=sqrt(down*down+glintVariance);
    vec3 bounce=mix(seaLight(vec3(.041,.205,.28)),sky(vec3(R.x,down,R.z)),
                    waterFresnel(incidence));
    vec3 mirror=mix(bounce,skyR,smoothstep(-.26,.24,R.y));
    lee=mix(lee,mirror,.10+.87*fresnel);
    lee+=lightTint()*(.21*glintLobe(spark,29.,glintVariance)+1.7*glintLobe(spark,330.,glintVariance))+.064*(grain.b-.5);
    float sprayBack=smoothstep(.44,.75,.32*chop.g+.25*silk.b+.23*ripple.g+.2*grain.x);
    float spindrift=sat((1.-smoothstep(.1,11.,-vJet.x))*depth*(.34+1.23*sprayBack));
    water=mix(water,mix(lee,white,spindrift),shoulder);
  }
  // Upwind spray seeds a ragged line just below the broad Atlantic crown.
  if(coastMix.x>.5){
    float fray=smoothstep(.92,1.014,height+.06*wind+.058*bend.x);
    float patches=smoothstep(.34,.78,wind+.75*streak+.65*lace.r+.19*chop.y);
    water=mix(water,white,fray*(.14+.86*depth)*(.25+.55*patches)*(.33+.67*silver));
  }
  // A low sheet of foam in the spent section catches backlight,
  // while slanting light barely reaches under the pitching lip.
  float residue=(1.-.58*coastMix.x)*plume*washline*sat(.59*ribbons+.37*threads+.54*veins+.23*fleck.r);
  water=mix(water,white,(1.-shoulder)*sat(.55*residue+.39*curtain*(.52+.45*filament)));
  // The dense Tahitian roof screens the sky. Use the live pitching
  // fraction and position along the face to leave the open face reflective
  // and the broken edge luminous. Keep foam and the wake legible.
  if(reefSlab>.5){
    float clearWater=(1.-sat(foam))*(1.-sat(2.*wakeEnergy));
    float shadow=roof;
    vec3 pool=seaLight(vec3(.004,.065,.12))+.56*water;
    water=mix(water,pool,clearWater*(.35*face+.52*sat(shadow)));
    water*=1.-.44*shadow*clearWater;
    // The chamber is sheltered from short cross chop. Fade the
    // highlights into the blue face before the lip starts to feather.
    float glaze=clearWater*(1.-shoulder)*smoothstep(-1.3,.74,a)*(1.-smoothstep(2.3,3.2,a));
    vec3 blueGlass=seaLight(mix(vec3(.004,.028,.06),vec3(.015,.17,.32),lit*(1.-.75*shadow)));
    water=mix(water,blueGlass,glaze*(.20+.28*shadow));
  }
  float subsurface=barrel*(1.-smoothstep(2.03,2.90,a));
  water*=1.-.22*subsurface*(.62+.51*beam.x)*(1.-sat(foam));
  // Distant spray merges with its own shadow before disappearing
  // into the atmospheric haze. Avoid a solid pale band to the horizon.
  float veil=surf.y*plume*smoothstep(85.,230.,dist);
  water=mix(water,vec3(.21,.405,.478)+vec3(.23,.26,.23)*height+.16*wind,.51*veil);
  float lightness=dot(water,vec3(.21,.63,.16));
  water*=mix(deepTint,foamTint,smoothstep(.32,.89,lightness)*smoothstep(.12,.76,water.r));
  water=mix(water,vec3(.072,.156,.196)+.74*lightness,.41*haze);
  if(wakeEnergy>.001){
    // The air left by a rail stretches and breaks into lace as the
    // packet travels. Quieter water inside the two ridges stays blue.
    float bubbles=sat(.39*grain.g+.31*ripple.x+.30*fleck.b);
    float density=.70*track.r+.76*track.g;
    float frothCover=smoothstep(.64,1.1,density+.56*bubbles+.36*veins+.32*wind);
    vec3 silvery=mix(vec3(.31,.74,.81),vec3(.96,1.,.98),sat(.62+bubbles*.65+.18*wind-.19*barrel));
    water=mix(water,vec3(.09,.61,.67),.38*sat(track.r+track.g));
    water=mix(water,mistLight(silvery),sat((.52+.81*frothCover)*density*(.42+.93*bubbles+.18*filament)));
    water+=vec3(.17,.42,.48)*wakeEnergy*filament;
  }
  vec2 dx=vec2(vPos.x-board.x, (board.z-vPos.z)*.87+(vPos.y-board.y)*.73);
  dx=vec2(dot(dx,boardAxis),dot(dx,vec2(-boardAxis.y,boardAxis.x)));
  float nearHull=1.-smoothstep(1.,2.5,length(vPos-board));
  float shade=nearHull*exp(-sq(dx.x*.94)-sq(dx.y*2.8));
  water*=1.-.56*shade;
  water+=nearHull*vec3(.17,.062,.011)*exp(-sq(dx.x*2.+surface)-sq((dx.y+.51)*.92))*(1.-foam);
  // Short ripples at the wet rails as the long spray trail dies away.
  if(railWash.z>0. && shade>.01){
    float along=dx.x/railWash.x;
    float band=abs(dx.y)-railWash.y+.08*along*along+.07*wind;
    float rim=exp(-sq(band*10.))*(1.-smoothstep(.56,1.,abs(along)));
    water=mix(water,white,railWash.z*rim*(.14+.53*smoothstep(.32,.71,fleck.y)));
  }
  // Retain the contrast of the face across the long shore lens.
  float airDistance=dist*(1.-.82*coastMix.x);
  float fog=1.-exp(-max(airDistance-15.,0.)*(.0033+.002*surf.x));
  water=mix(water,sky(-V),fog*.55);
  water=mix(water,seaLight(vec3(.62,.704,.78)),haze*smoothstep(12.,120.,airDistance));
  if(glassStrength>0. && (a>.26||vHit.x>.08||vHit.z>.05||surf.y>.5)){
    float hazeDepth=.32*sat(foam)+.31*abs(vCap.y)+.24*(1.-facing)+.27*barrel;
    water=throughWater(water,vPos,hazeDepth);
  }
  float span=max(abs(vPos.x),abs(vPos.z));
  if(span>153.)water=mix(water,distantSea(-V),smoothstep(153.,304.,span));
  gl_FragColor=vec4(water+.014*(randomScreen()-.5),1.);
}
`;

export function makeSea(scene,land,renderer=null){
  // GPU transport trades an extra 576 KiB upload per 60 Hz tick for
  // less CPU work. Leave coarse-pointer devices on the measured CPU
  // fallback pending bandwidth and sustained battery tests.
  const pathOptions=new URLSearchParams(globalThis.location?.search);
  const onGPU=!pathOptions.has('foamCPU')&&(pathOptions.has('foamGPU')||
    globalThis.matchMedia?.('(pointer: fine)').matches);
  const {prepare,region,transport}=makeFoam(onGPU?renderer:null);
  const waterField=new T.DataTexture(new Uint8Array(region.pixels.buffer),W,H);
  waterField.magFilter=waterField.minFilter=T.LinearFilter;
  const map=new T.CanvasTexture(land);
  const gpu=renderer && new URLSearchParams(location.search).get('wakeAtlas')!=='cpu'
    ?wakeAtlas(renderer):null;
  const path=wakeMap(gpu?.draw);
  const trail=gpu?.texture??new T.DataTexture(path.data,SIZE,SIZE,T.RGBAFormat);
  trail.magFilter=T.LinearFilter;trail.minFilter=T.LinearFilter;
  let site=activeBreak().id;
  const noise=oceanNoise();
  const uniforms={
    glassEye:{value:new T.Vector3()},glassImage:{value:null},glassStrength:{value:0},glassMatrix:{value:new T.Matrix4()},
    coastMix:{value:new T.Vector4()},advance:{value:0},
    surf:{value:new T.Vector4()},
    hour:{value:1},skyTint:{value:new T.Vector3(1,1,1)},haze:{value:0},
    deepTint:{value:new T.Vector3(1,1,1)},foamTint:{value:new T.Vector3(1,1,1)},
    waterField:{value:transport?.texture??waterField},fieldLeft:{value:0},
    time:{value:0},seaTime:{value:0},previousPeriod:{value:0},travel:{value:0},shoreSpeed:{value:0},sprayFocus:{value:new T.Vector3()},lead:{value:0},board:{value:new T.Vector3()},
    trail:{value:trail},boardA:{value:0},backWake:{value:0},throughJet:{value:0},frameHeight:{value:720},kickOut:{value:0},boardAxis:{value:new T.Vector2()},wash:{value:0},formation:{value:1},reefSlab:{value:0},
    railWash:{value:new T.Vector3()},
    uNoise:{value:noise},skinTile:{value:surfaceTile(noise)},slopeLoss:{value:surfaceTile(noise).userData.variance}, uSun:{value:new T.Vector3(-1,.17,.06).normalize()},
    coast:{value:map},shoreHand:{value:activeBreak().hand}
  };
  const jetSkin=showJetFeedback?makeJetSkin(uniforms):null;
  const sky=new T.Mesh(new T.SphereGeometry(720,32,20),new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,vertexShader:`
      varying vec3 vPos;
      void main(){vPos=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}
    `,fragmentShader:skyFrag}));
  sky.renderOrder=2;
  scene.add(sky);

  const NX=wasm.sea_width()-1,NY=122;
  const geom=new T.PlaneGeometry(1,1,NX,NY+extraRows);
  // One fetch per vertex, 5 KiB uploaded per frame for all 59k vertices.
  const columns=new T.DataTexture(new Float32Array(wasm.memory.buffer,wasm.sea_skin(),12*(NX+1)),
    NX+1,3,T.RGBAFormat,T.FloatType);
  uniforms.columns={value:columns};
  // One breaking sea, one fixed Wasm allocation. Three reads the same
  // arrays after the batch, without an intermediate copy or per-point calls.
  const vertices=geom.attributes.position.count;
  const buffers=[];
  /** @type {[string,number,number][]} */
  const channels=[
    ['liquid',wasm.sea_liquid(),2],['jet',wasm.sea_jet(),2],['position',wasm.sea_xyz(),3],['normal',wasm.sea_normals(),3],
    ['field',wasm.sea_field(),4],['cap',wasm.sea_cap(),2],['hit',wasm.sea_hit(),3]
  ];
  for(const [name,ptr,width] of channels){
    const attribute=new T.BufferAttribute(new Float32Array(wasm.memory.buffer,ptr,vertices*width),width);
    geom.setAttribute(name,attribute);
    buffers.push(attribute);
  }
  const material=new T.ShaderMaterial({uniforms,side:T.DoubleSide,defines:showJetFeedback?{JET_SKIN:1}:{},
    vertexShader:`
      attribute vec2 liquid; attribute vec2 jet; attribute vec4 field; attribute vec2 cap; attribute vec3 hit;
      ${waveTransport}
      ${lipExtinction}
      uniform vec4 coastMix;
      // Diffuse irradiance from a uniform sky on a horizontal receiver.
      // An along-crest strip blocks half the difference of endpoint sines
      // in the cross section. Clip at the horizon and include the bend.
      float skyBoundary(vec2 d){
        d.x=max(d.x,0.);
        return d.y*inversesqrt(max(.0001,dot(d,d)));
      }
      float lipShade(vec2 receiver,float a){
        if(a>=3.14159265)return 0.;
        int i=gl_VertexID%textureSize(columns,0).x;
        vec3 mid=texelFetch(columns,ivec2(i,2),0).xyz;
        if(mid.z<=0.)return 0.;
        vec4 ends=texelFetch(columns,ivec2(i,1),0)-receiver.xyxy;
        vec2 bend=mid.xy-receiver;
        float a0=skyBoundary(ends.xy),a1=skyBoundary(bend),a2=skyBoundary(ends.zw);
        float strip=.5*(max(max(a0,a1),a2)-min(min(a0,a1),a2));
        // Average suspended load for the broad sky, using the same
        // RGB extinction as the close-up skin, at normal incidence.
        vec3 sigma=lipSigma(coastMix.y,.5,.5);
        float opacity=1.-dot(exp(-mid.z*sigma),vec3(.17,.59,.24));
        return strip*opacity*smoothstep(0.,.10,max(max(ends.x,ends.z),bend.x))
                             *(1.-smoothstep(2.35,3.14,a));
      }
      varying float vRearZ; varying vec2 vJet; varying float vThin; varying vec3 vn; varying float vShade; varying vec4 vField; varying vec2 vCap; varying vec3 vHit; varying vec3 vPos;
      void main(){
        vn=normal;
        vShade=lipShade(position.yz,field.x);
        // Non-plunging back rows carry a signed distance and wave-frame Z.
        vJet=vec2(jet.x,jet.x<0.?1.:jet.y);
        transport(position,normal,field.x,jet.x,liquid.x);
        vThin=liquid.y;
        vRearZ=jet.x<0.?jet.y:vFlow.x;
        vPos=position;
        vField=field;vCap=cap;vHit=hit;
        gl_Position=projectionMatrix*viewMatrix*vec4(vPos,1.);
      }`,
    fragmentShader:oceanFrag
  });
  const mesh=new T.Mesh(geom,material);
  mesh.renderOrder=-2; // Supply water depth to the submerged hull pass.
  mesh.frustumCulled=false;
  scene.add(mesh);
  const waterAt=wasm.water_at;
  const depthPass=rollerDepth(mesh,uniforms);
  let rollerVisible=false;
  const splash=makeSplash(scene,uniforms);
  const whitewater=makeWhitewater(scene,uniforms);
  const spill=makeSpill(scene,uniforms);
  // Art direction for each break, independent of the solver.
  /** @typedef {[number,number,number]} Tint */
  /** @type {Record<string,[sky:Tint,water:Tint,haze:number,wind:number,spill:number]>} */
  const styles={
    jaws:[[.94,1.012,1.075],[.74,.96,1.08],.046,.82,0],
    blacks:[[1.046,.989,.962],[.72,.85,.81],.12,.48,0],
    teahupoo:[[.97,1.035,1.06],[.65,.91,1.06],.045,.28,0],
    swamis:[[1.065,1.013,.947],[.68,.85,.86],.14,.21,0],
    nazare:[[.96,.985,1.052],[.71,.71,.89],.21,1.23,1],
    mavericks:[[.97,.99,1.04],[.83,.73,.71],.63,1.31,0],
    wedge:[[1.055,.972,.934],[1.07,.879,.799],.12,.69,0],
    pipeline:[[.96,1.03,1.05],[.71,.87,1.013],.019,.30,0]
  };
  function update(s,board,hull){
    uniforms.glassStrength.value=0;
    const id=activeBreak().id;
    if(id!==site){
      if(land.getContext)paintCoast(land.getContext('2d'));
      map.needsUpdate=true;site=id;
    }
    const [sky,water,haze,wind,spillFraction]=styles[id];
    const breaker=section(-s.pocket,s);
    const waterState=plunge(s);
    uniforms.surf.value.set(wind,spillFraction,s.height/12,breaker.rz);
    uniforms.reefSlab.value=+(id==='teahupoo');
    uniforms.coastMix.value.set(+(id==='nazare'),+(id==='mavericks'),+(id==='wedge'),+(id==='pipeline'||id==='teahupoo'));
    uniforms.advance.value=activeBreak().advance||0;
    uniforms.skyTint.value.set(...sky);
    uniforms.deepTint.value.set(...water);
    uniforms.foamTint.value.set(...sky);
    uniforms.haze.value=haze;
    prepare(s);
    uniforms.fieldLeft.value=region.offset;
    if(transport)uniforms.waterField.value=transport.texture;
    else waterField.needsUpdate=true;
    const time=s.t;
    jetSkin?.(s);
    uniforms.time.value=time;
    // Phase-lock the sky and detail textures to the entire session.
    uniforms.seaTime.value=time+(s.waveOffset||0);
    uniforms.previousPeriod.value=s.previousInterval||0;
    uniforms.wash.value=s.wash;uniforms.formation.value=s.developed;
    uniforms.travel.value=s.travel;
    uniforms.lead.value=s.pocket;
    uniforms.board.value.copy(board);
    uniforms.shoreSpeed.value=waveSpeed();
    uniforms.sprayFocus.value.copy(s.fallFocus||board);
    if(!s.fallFocus)uniforms.sprayFocus.value.y+=.25+.48*s.stand;
    uniforms.boardA.value=s.a;
    uniforms.backWake.value=+!!s.backside;
    uniforms.throughJet.value=smooth(max(s.sheet||0,s.splash||0)/.036);
    uniforms.kickOut.value=s.kick?smooth((s.elapsed-s.kick.elapsed)/.09):0;
    uniforms.boardAxis.value.set(cos(s.turn),sin(s.turn));
    if(hull){
      const depth=(s.sink||0)/hull.thickness;
      const awash=smooth((depth-.3)/.7)*(1-smooth(depth-1));
      uniforms.railWash.value.set(hull.half,hull.beam,awash*clamp((s.wet||0)/2));
    }else uniforms.railWash.value.z=0;
    uniforms.shoreHand.value=activeBreak().hand;
    uniforms.hour.value=solar(s,uniforms.uSun.value);
    path.paint(s);
    if(!gpu)trail.needsUpdate=true;
    const start=begin();
    sprayState(s);
    const layers=waterState?.mesh;
    const count=wasm.sea_build(time,s.developed,Boolean(spillFraction),region.meshPtr,region.offset,
      layers?.a||0,layers?.b||0,layers?.leftA||0,layers?.leftB||0,layers?.nx||0,layers?.f||0,s.series||0,s.nextInterval||0,waveSpeed(),s.previousInterval||0,!!layers?.detached,s.rearSpacing||0);
    columns.needsUpdate=true;
    for(const attribute of buffers)attribute.needsUpdate=true;
    end('water.mesh',start);
    spill(s);
    rollerVisible=whitewater(s,waterState);
    splash(s,waterState,count);
  }
  const prepareDepth=camera=>depthPass(renderer,camera,rollerVisible);
  return {update,uniforms,mesh,prepare,waterAt,prepareDepth};
}
