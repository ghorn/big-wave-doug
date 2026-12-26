import {dropLife,tipCapacity} from './wing-splash.js';
import {capHistory,capSpan} from './cap-history.js';
import {clamp as sat} from './math.js';
import {sceneryRandom} from './random.js';
import {windFleet} from './wind-fleet.js';
import {gateScene} from './golden-gate.js';
import {solar,daylight,cloudLight,droplets} from './daylight.js';
// Open water. Geometry samples the same seaHeight used for hull and
// foil contact. Capillaries, foam, cloud and horizon layers are visual.
import * as T from './vendor/three.module.min.js';
import {activeBreak} from './breaks.js';
import {airVelocity,seaHeight,seaSample,seaGrid,knot} from './conditions.js';
import {hasLocalWind,localAir} from './local-wind.js';
import {wasm,begin,end} from './native.js';
import {oceanNoise} from './sea.js';
import {surfaceTile,surfaceLight} from './surface-light.js';
import {paintBay} from './bay-coast.js';

const {cos,sin,hypot,abs,PI,exp}=Math;
const common=/* glsl */`
varying vec3 wp;
uniform sampler2D grain,panorama;
uniform vec2 along,origin;
uniform float wind,clockT,current,waveHeight;
uniform vec3 sun;
uniform float maui,south,strait;
float sat(float x){return clamp(x,0.,1.);}
float noiseScreen(){return fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;}
${daylight}
vec4 land(vec3 d) {
  if(strait>.5)return vec4(0.);
  float u=atan(-d.x,d.z)*.159154943+.615;
  vec2 uv=vec2(u,.094+d.y*2.173);
  // Longitude wraps at ±π. Differentiate along the short arc so a
  // two-pixel quad that spans this meridian doesn't sample the last mip.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
  vec4 coast=textureGrad(panorama,uv,dx,dy);
  return vec4(landLight(coast.rgb,d,sun),coast.a);
}
`;

const sky=common+cloudLight+/* glsl */`
void main(){
  vec3 v=normalize(wp-cameraPosition);
  vec2 drift=clockT*along*(.0005+.004*wind);
  vec3 col=cloudscape(airLight(v,sun),v,sun,grain,drift,wind);
  // Marine layer across the Golden Gate.
  float fog=(1.-maui)*(1.-.86*south)*smoothstep(.35,.74,texture2D(grain,v.xz*.38-.3*drift).r);
  vec3 mist=airLight(normalize(vec3(v.x,.03,v.z)),sun);
  col=mix(col,mist,.65*fog*(1.-smoothstep(.035,.14,v.y)));
  vec4 coast=land(v);
  col=mix(col,mix(coast.rgb,mist,.23*fog),coast.a);
  vec3 farWater=mix(seaLight(vec3(.04,.245,.31)),mist,.59);
  col=mix(farWater,col,smoothstep(-.002,.00015,v.y));
  gl_FragColor=vec4(col+.01*noiseScreen(),1.);
}`;

const ocean=common+surfaceLight+/* glsl */`
varying vec3 slope;
uniform sampler2D trail,whitecaps;
uniform vec2 capCorner;
uniform vec2 board,direction;
uniform float clearance,wing;
void main(){
  vec3 eye=cameraPosition-wp;
  float dist=length(eye);
  vec3 v=eye/dist;
  float near=1.-smoothstep(10.,35.,dist);
  vec2 uv=wp.xz+origin-vec2(current*clockT,0.);
  vec2 across=vec2(-along.y,along.x);
  vec2 q=vec2(dot(uv,along),dot(uv,across));
  vec2 field=texture2D(grain,uv*.0037-.001*along*clockT).rg;
  // Wavelets move against one another. Wind capillaries use a different
  // phase velocity from the long waves resolved by the physical surface.
  vec3 a=texture2D(grain,q*vec2(.023,.015)-vec2(clockT*.054,0.)).rgb;
  vec2 k=q+.67*(a.rg-.5);
  vec3 b=texture2D(grain,k*vec2(.109,.051)-vec2(.142,.025)*clockT).rgb;
  vec3 rip=texture2D(grain,(k+.19*(b.rg-.5))*vec2(.235,.133)+vec2(-.246,.068)*clockT).rgb;
  vec3 fleck=texture2D(grain,(q+.052*rip.xy)*vec2(.387,.276)-vec2(.33,.062)*clockT).rgb;
  vec2 small=.26*(a.rg-.5)+.31*(b.rg-.5)+.18*(rip.rg-.5)+.12*(fleck.rg-.5);
  small+=near*.023*vec2(cos(dot(k,vec2(5.07,1.58))-7.32*clockT),cos(dot(k,vec2(8.02,-4.13))-9.67*clockT));
  small*=mix(.36,1.,near)*(.069+1.03*wind);
  small+=wind*.065*(a.rg-.5)*(1.-near);
  vec2 d=wp.xz-board;
  vec2 wakeUV=.5+d/40.+.006*(rip.xy-.5)+.004*(b.rg-.5);
  vec3 wake=texture2D(trail,wakeUV).rgb;
  wake*=1.-smoothstep(.43,.5,max(abs(wakeUV.x-.5),abs(wakeUV.y-.5)));
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  // The short waves have uniform drift here. A single continuously
  // translated projection suffices on this non-overturning chart.
  vec2 capillary=uv-along*(1.14*wind*clockT);
  vec3 weights=planeWeights(n);
  Skin skin=tangentSkin(projectedSkin(vec3(capillary.x,wp.y,capillary.y),weights),
                        n,inversesqrt(dot(weights,weights)));
  n.xz+=.82*(along*small.x+across*small.y*.8)+((wake.r+wake.g)*.23)*(fleck.rg-.5);
  n=normalize(n-skin.gradient*(.02+.32*wind)*mix(.36,1.,near));
  vec3 r=reflect(-v,n);
  float fres=waterFresnel(dot(n,v));
  float glint=max(0.,dot(r,sun));
  float glintVariance=reflectedVariance(vec3(capillary.x,wp.y,capillary.y),(.02+.32*wind)*mix(.36,1.,near));
  float shine=(glintLobe(glint,42.,glintVariance)*.22+glintLobe(glint,330.,glintVariance)*.64+glintLobe(glint,1300.,glintVariance)*1.95)*(.73+.27*wind);
  vec3 deep=mix(vec3(.015,.169,.247),vec3(.006,.239,.411),maui);
  vec3 scatter=mix(vec3(.047,.410,.413),vec3(.009,.683,.661),maui);
  deep=mix(deep,vec3(.062,.224,.263),south*.78);
  scatter=mix(scatter,vec3(.398,.522,.432),south*.83);
  float height=wp.y/max(.21,waveHeight);
  float light=dot(n,sun);
  float transmission=sat(.23+.52*height+.38*(a.x-.5)+.44*light+.24*(b.x-.5));
  vec3 color=mix(deep,scatter,transmission);
  color+=vec3(.035,.13,.11)*maui*smoothstep(.31,.51,a.g)*(.53+.41*height);
  color+=.12*(field.x-.5)+.053*(field.y-.5);
  color=mix(color,vec3(.048,.182,.264),.34*smoothstep(12.,66.,dist));
  vec4 coast=land(r);
  vec3 reflection=mix(vec3(.08,.27,.38),airLight(r,sun),smoothstep(-.012,.061,r.y));
  reflection=mix(reflection,coast.rgb,.79*coast.a*smoothstep(-.034,.018,r.y));
  if(strait>.5){
    // Reflected rays against the main span and both towers in map metres.
    vec2 norm=vec2(.99203,-.126);
    vec2 offset=wp.xz+origin+vec2(2466.,1287.);
    float range=-dot(offset,norm)/min(-.0001,dot(r.xz,norm));
    if(dot(r.xz,norm)>.0001)range=-dot(offset,norm)/dot(r.xz,norm);
    float u=abs(dot(offset+range*r.xz,vec2(norm.y,-norm.x)));
    float level=wp.y+range*r.y;
    float tower=(1.-smoothstep(12.,22.,abs(u-640.)))*(1.-smoothstep(218.,230.,level));
    float road=(1.-smoothstep(6.,12.,abs(level-70.)))*(1.-smoothstep(875.,1060.,u));
    float reflectance=max(road,tower)*step(0.,range)*smoothstep(-1.,5.,level)*(1.-smoothstep(160.,2300.,range));
    reflection=mix(reflection,lightTint()*vec3(.46,.145,.093),.8*reflectance);
  }
  color=mix(seaLight(color),reflection,.069+.82*fres);
  color+=shine*lightTint()+lightTint()*.105*glintLobe(glint,19.,glintVariance);
  color+=.17*(small.x+small.y);
  // The same local breaking fraction drives the water velocity and
  // this foam. Tear the front edge into streaks running down the face.
  float spill=slope.z;
  float patches=.37*a.g+.31*b.g+.17*rip.x+.15*fleck.y;
  float lace=texture2D(grain,q*vec2(.14,.042)-vec2(.31,.012)*clockT+.025*b.rg).g;
  float fringe=smoothstep(.13,.92,spill+.35*(patches-.5)+.27*(lace-.44));
  float cap=fringe*(.6+.55*lace)+.34*spill+.15*wind*smoothstep(.55,.76,patches)*sat(height);

  // Delayed bubbles and porous foam rafts left after the breaking
  // crest has passed. The history texture and its fine stipple share
  // the current frame. Fade before the edge of the local chart.
  vec2 cell=(uv-capCorner)/${capSpan.toFixed(1)};
  float margin=1.-smoothstep(.24,.47,length(d)/${capSpan.toFixed(1)});
  vec2 residue=texture2D(whitecaps,cell).rg*margin;
  vec3 cells=texture2D(grain,q*vec2(.048,.087)).rgb;
  float flecks=texture2D(grain,q*vec2(.144,.286)+.051*(cells.gb-.5)).g;
  vec2 patchMass=texture2D(grain,q*vec2(.018,.011)).rg;
  float air=.45*cells.r+.13*cells.g+.27*flecks+.15*patchMass.g;
  // The broad spill proxy saturates across a whole ridge in steep seas.
  // Represent unresolved entrainment as patches within this envelope,
  // reserving the brightest foam for active, locally dense spill.
  float resolved=.62*air+.38*patchMass.r+.37*(patches-.5)+.14*(spill-.84);
  float dense=smoothstep(.32,.77,resolved);
  cap=min(cap,1.)*(.19+.87*dense);
  color+=vec3(.08,.19,.21)*spill*(.31+.69*dense);
  color=mix(color,seaLight(vec3(.25,.61,.66)),.54*residue.x);
  float raft=smoothstep(.54,.81,air+.24*residue.y);
  float spent=min(1.,1.80*residue.y)*(.051+.87*raft);
  float foam=cap+(1.-sat(cap))*spent+.82*wake.r+.64*wake.g;
  float bubbles=.21*rip.x+.35*fleck.g+.19*b.x+.25*skin.air.y;
  foam=smoothstep(.04,.94,foam*(.14+1.93*bubbles));
  color=mix(color,mistLight(vec3(.896,.985,1.))*(.60+.56*fleck.x+.16*bubbles),.98*foam);
  // Contact darkening drops away as the board flies. A broader shadow
  // drifts down-sun as the mast carries more of the board out of water.
  vec2 crossBoard=vec2(-direction.y,direction.x);
  vec2 keel=vec2(dot(d,direction),dot(d,crossBoard))*vec2(1.31,3.3);
  vec2 shadow=d+sun.xz*(clearance+.25);
  float shade=.30*exp(-dot(keel,keel)-4.*clearance)+.22*exp(-dot(shadow,shadow)*1.11);
  shadow=d+sun.xz*(clearance+2.05);
  shade+=.15*wing*exp(-.67*dot(shadow,shadow));
  color*=1.-shade;
  color=mix(color,airLight(-v,sun),smoothstep(62.,480.,dist)*.64);
  color=mix(color,mix(seaLight(vec3(.04,.245,.31)),airLight(-v,sun),.59),smoothstep(190.,505.,dist));
  gl_FragColor=vec4(color+.014*noiseScreen(),1.);
}`;

// An interleaved view of the native crest tracers. One draw for the strait.
function spindrift(scene,uniforms){
  const data=new T.InterleavedBuffer(new Float32Array(wasm.memory.buffer,
    wasm.open_caps(),wasm.open_capacity()*5),5).setUsage(T.DynamicDrawUsage);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.InterleavedBufferAttribute(data,3,0));
  g.setAttribute('sizeFog',new T.InterleavedBufferAttribute(data,2,3));
  const mat=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,vertexShader:`
    attribute vec2 sizeFog;
    varying float density;
    uniform float pixels;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*p;
      gl_PointSize=clamp(pixels*sizeFog.x*projectionMatrix[1][1]/max(.3,-p.z),1.,107.);
      density=sizeFog.y*smoothstep(.15,1.7,-p.z);
    }`,fragmentShader:`
    varying float density;
    ${droplets}
    void main(){
      vec2 d=gl_PointCoord*2.-1.;
      float m=max(0.,1.-dot(d,d));
      gl_FragColor=vec4(mistLight(vec3(.88,.96,1.)),density*m*m*.85);
    }`});
  const points=new T.Points(g,mat);
  points.onBeforeRender=r=>uniforms.pixels.value=.5*r.domElement.height;
  points.frustumCulled=false;scene.add(points);
  return (x,z,t,p,w)=>{
    const n=wasm.open_spindrift(x,z,t,w.current*knot,w.wind*knot);
    points.visible=n>0;
    if(!n)return;
    points.position.set(p.x,0,p.z);g.setDrawRange(0,n);
    data.clearUpdateRanges();data.addUpdateRange(0,n*5);data.needsUpdate=true;
  };
}

// Concentrate vertices in the manoeuvring area. Diverging intervals
// outside it stand in for successively longer waves at the horizon.
function surface(scene,uniforms){
  const caps=spindrift(scene,uniforms);
  const row=wasm.open_init(),len=row*row;
  const grid=new T.BufferGeometry(),indices=[];
  const attribute=ptr=>new T.BufferAttribute(new Float32Array(wasm.memory.buffer,ptr,len*3),3)
    .setUsage(T.DynamicDrawUsage);
  const pos=attribute(wasm.open_positions());
  const slope=attribute(wasm.open_slopes());
  const history=capHistory(row,pos.array,slope.array);
  const capsMap=new T.DataTexture(history.pixels,history.size,history.size,T.RGFormat);
  capsMap.minFilter=capsMap.magFilter=T.LinearFilter;
  uniforms.whitecaps={value:capsMap};
  uniforms.capCorner={value:new T.Vector2()};
  for(let j=0;j<row-1;j++)for(let i=0;i<row-1;i++){
    const k=j*row+i;
    indices.push(k,k+row,k+1,k+1,k+row,k+row+1);
  }
  grid.setIndex(indices);grid.setAttribute('position',pos);grid.setAttribute('curvature',slope);
  const mat=new T.ShaderMaterial({uniforms,fragmentShader:ocean,side:T.DoubleSide,vertexShader:`
    attribute vec3 curvature;
    varying vec3 wp,slope;
    void main(){
      slope=curvature;wp=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
    }`});
  const mesh=new T.Mesh(grid,mat);
  mesh.frustumCulled=false;scene.add(mesh);
  return (s,p)=>{
    const weather=s.weather,x=s.position.x+p.x,z=s.position.z+p.z,t=s.elapsed;
    mesh.position.set(p.x,0,p.z);
    const start=begin();
    seaGrid(x,z,t,weather);
    end('water.openMesh',start);
    const foamStart=begin();
    if(history.update(s,t,x,z,weather.current*knot)){
      uniforms.capCorner.value.set(history.x,history.z);
      capsMap.needsUpdate=true;
    }
    end('water.openFoam',foamStart);
    const capStart=begin();caps(x,z,t,p,weather);end('water.openSpray',capStart);
    pos.needsUpdate=slope.needsUpdate=true;
  };
}

function brush(size){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const tex=new T.CanvasTexture(canvas);
  tex.generateMipmaps=false;
  tex.minFilter=T.LinearFilter;
  tex.flipY=false;
  return {canvas,tex,c:canvas.getContext('2d')};
}

// Deposit wakes in world coordinates. Existing marks drift with the
// current after a turn. Hull spray drops to a thin mast trail in flight.
function trail(scene,uniforms) {
  const {tex,c}=brush(384);
  uniforms.trail={value:tex};
  const marks=[],drops=[],air=new T.Vector3();
  let prev=null,mist=0;
  const rnd=sceneryRandom(2731);
  const g=new T.BufferGeometry(),n=348,capacity=n+tipCapacity;
  const pos=new T.BufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage);
  const energy=new T.BufferAttribute(new Float32Array(2*capacity),2).setUsage(T.DynamicDrawUsage);
  const motion=new T.BufferAttribute(new Float32Array(3*capacity),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',pos);g.setAttribute('energy',energy);g.setAttribute('motion',motion);
  const pts=new T.Points(g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{hour:uniforms.hour},
    vertexShader:`
      attribute vec2 energy;
      attribute vec3 motion;
      varying vec4 streak;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        // A short smear along each drop's projected motion relative
        // to the rider makes the downwind drift legible at speed.
        vec3 v=mat3(modelViewMatrix)*motion;
        vec2 tangent=v.xy+v.z*eye.xy/max(.35,-eye.z);
        float speed=length(tangent),stretch=1.+min(1.85,speed*.105);
        vec2 axis=speed<.001?vec2(1.,0.):tangent*vec2(1.,-1.)/speed;
        gl_PointSize=clamp(energy.y*stretch*projectionMatrix[1][1]/max(.35,-eye.z),1.,50.);
        streak=vec4(axis,stretch,energy.x);
      }`,
    fragmentShader:`
      ${droplets}
      varying vec4 streak;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=length(vec2(dot(p,streak.xy),dot(p,vec2(-streak.y,streak.x))*streak.z));
        gl_FragColor=vec4(mistLight(vec3(.91,.99,1.)),streak.w*(1.-smoothstep(.06,.5,d)));
      }`
  }));
  scene.add(pts);pts.frustumCulled=false;
  return (s,p)=>{
    const {weather,position,velocity,elapsed:t}=s;
    const x=position.x+p.x,z=position.z+p.z;
    const localWind=weather.wind>0&&hasLocalWind(weather);
    airVelocity(weather,air);
    let dt=prev?t-prev.t:0;
    if(!prev||prev.s!==s||dt<0||dt>.32){
      marks.length=drops.length=0;
      dt=mist=0;
    }
    const local=seaSample(x,z,t,weather);
    const vx=velocity.x-local.u,vz=velocity.z-local.v,speed=hypot(vx,vz);
    const drift=sat(abs(s.slip||0)/3);
    const hull=sat(1-(s.gap||0)/.11);
    const mast=s.foil?sat(s.foilWet??1):0;
    const wet=sat(hull+.29*mast);
    const power=wet*sat((speed-.6)/5.5);
    const dx=cos(s.turn),dz=-sin(s.turn);
    const wide=hull*(.18+.41*drift);
    const tail=.33+.48*hull;
    const acrossX=-dz,acrossZ=dx;
    const waterX=x-tail*dx,waterZ=z-tail*dz;
    if(dt&&speed>.5&&wet>.03){
      if(!marks.length||t-marks.at(-1).t>.028)
        marks.push({t,x:waterX,z:waterZ,bx:acrossX,bz:acrossZ,power,wide,splay:.75*wide+.028*speed});
      // The mast still sheds a small fan after the hull clears. Sample
      // release times between frames rather than spawning a large clump.
      const flying=mast*(1-hull);
      mist+=dt*power*(210+450*flying+137*drift+120*sat(-s.normalSpeed/2||0));
      while(mist>=1&&drops.length<n){
        mist--;
        const side=rnd()<.5?1:-1;
        const kick=side*(1.2+rnd())*speed*(.046+.115*hull);
        const out=side*wide+(1.4*rnd()-.7)*.09;
        const age=dt*rnd();
        const sprayX=waterX+out*acrossX-velocity.x*age,sprayZ=waterZ+out*acrossZ-velocity.z*age;
        const start=seaHeight(sprayX,sprayZ,t-age,weather);
        const carried=.19+.34*rnd(),fine=rnd()<.31;
        // Freeze each short-lived drop's release air for analytic drift.
        const driftAir=localWind?localAir(weather,sprayX,sprayZ,t-age,air):air;
        drops.push({x:sprayX,z:sprayZ,y:start+.043,windX:driftAir.x,windZ:driftAir.z,
          u:local.u+vx*carried+kick*acrossX,
          v:local.v+vz*carried+kick*acrossZ,
          h:(1.24+.17*speed)*(rnd()+.18)*(.68+.32*hull)+local.dt*.65,
          t:t-age,drag:fine?6+5*rnd():.55+2.4*rnd(),
          size:fine?24+31*rnd():5+14*rnd(),alpha:fine?.32:.92});
      }
    }
    prev={s,t};
    while(marks.length&&t-marks[0].t>3.2)marks.shift();
    // Surface streaks follow the same finite-depth orbital velocity
    // as the board. Bound step length after slow frames. These marks
    // have no feedback on forces. Do not advect newborn marks twice.
    for(const m of marks){
      const span=Math.min(dt,t-m.t);
      if(span<=0)continue;
      const n=Math.ceil(span*24),step=span/n;
      for(let j=0;j<n;j++){
        const time=t-span+j*step;
        const a=seaSample(m.x,m.z,time,weather);
        const b=seaSample(m.x+.5*a.u*step,m.z+.5*a.v*step,time+.5*step,weather);
        m.x+=step*b.u;m.z+=step*b.v;
      }
    }
    c.setTransform(1,0,0,1,0,0);
    c.fillStyle='#000';c.fillRect(0,0,384,384);
    c.setTransform(9.6,0,0,9.6,192,192);
    c.lineCap='round';
    for(const side of [-1,0,1]){
      let last;
      for(const m of marks){
        const age=t-m.t,dist=side*(m.wide+age*m.splay);
        const X=m.x-x+dist*m.bx,Z=m.z-z+dist*m.bz;
        if(last&&m.t-last.t<.26){
          const bright=sat(m.power*exp(-age*.89)*(side?.78:1.7));
          c.beginPath();c.moveTo(last.X,last.Z);c.lineTo(X,Z);
          c.lineWidth=(.09+m.wide*.69+age*.38)*(side?1:1.5);
          c.strokeStyle=side?'#00ff00':'#ff0000';c.globalAlpha=bright;
          c.stroke();
        }
        last={X,Z,t:m.t};
      }
    }
    c.globalAlpha=1;tex.needsUpdate=true;
    let count=0;
    function write(d){
      // Analytic linear air drag and gravity in the world frame. Only
      // airborne particles drift with wind. The surface wake drifts with water.
      const age=t-d.t,flight=(1-exp(-age*d.drag))/d.drag,drift=age-flight;
      const X=d.x+d.u*flight+d.windX*drift,Z=d.z+d.v*flight+d.windZ*drift;
      const Y=d.y+d.h*flight-9.81*drift/d.drag;
      if(age>dropLife||Y<seaHeight(X,Z,t,weather)-.042)return false;
      pos.setXYZ(count,X-position.x,Y,Z-position.z);
      const memory=1-flight*d.drag;
      motion.setXYZ(count,d.windX+(d.u-d.windX)*memory-velocity.x,d.h*memory-9.81*flight-velocity.y,
        d.windZ+(d.v-d.windZ)*memory-velocity.z);
      energy.setXY(count,(1-age/dropLife)*d.alpha,d.size*(1+1.35*age));
      count++;
      return true;
    }
    for(const d of drops)if(write(d))drops[count-1]=d;
    drops.length=count;
    const tip=s.wake?.tip;
    if(tip&&t-tip.at(-1).t<=dropLife)for(const d of tip)write(d);
    pos.needsUpdate=energy.needsUpdate=motion.needsUpdate=true;g.setDrawRange(0,count);
  };
}

export function offshore(scene){
  const canvas=document.createElement('canvas');
  canvas.width=8192;canvas.height=600;
  const panorama=new T.CanvasTexture(canvas);
  panorama.wrapS=T.RepeatWrapping;
  let site=null,gate=null;
  const noise=oceanNoise();
  const uniforms={
    panorama:{value:panorama},grain:{value:noise},skinTile:{value:surfaceTile(noise)},slopeLoss:{value:surfaceTile(noise).userData.variance},
    along:{value:new T.Vector2()},origin:{value:new T.Vector2()},
    board:{value:new T.Vector2()},direction:{value:new T.Vector2()},
    hour:{value:1},sun:{value:new T.Vector3()},clearance:{value:0},wing:{value:0},
    clockT:{value:0},wind:{value:0},current:{value:0},waveHeight:{value:1},
    pixels:{value:1},strait:{value:0},south:{value:0},maui:{value:0}
  };
  const dome=new T.Mesh(new T.BoxGeometry(924,924,924),
    new T.ShaderMaterial({side:T.BackSide,uniforms,depthWrite:false,fragmentShader:sky,vertexShader:`
      varying vec3 wp;
      void main(){
        wp=position+cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
      }`}));
  dome.frustumCulled=false;dome.renderOrder=-10;scene.add(dome);
  const visitors=new T.Group();
  scene.add(visitors);
  const wake=trail(visitors,uniforms),fleet=windFleet(visitors);
  const water=surface(scene,uniforms);
  function update(s,p){
    const {id}=activeBreak(),{weather:w}=s;
    if(site!==id){
      site=id;
      if(id==='crissy')gate??=gateScene(scene,uniforms);
      else{paintBay(canvas.getContext('2d'),id);panorama.needsUpdate=true}
      uniforms.strait.value=Number(id==='crissy');
      if(gate)gate.visible=!!uniforms.strait.value;
      uniforms.maui.value=Number(site==='hookipa');
      uniforms.south.value=Number(site==='third');
    }
    if(gate?.visible)gate.position.set(-s.position.x,0,-s.position.z);
    uniforms.hour.value=solar(s,uniforms.sun.value);
    uniforms.origin.value.set(s.position.x,s.position.z);
    uniforms.along.value.set(cos(w.angle*PI/180),sin(w.angle*PI/180));
    uniforms.clockT.value=s.elapsed;uniforms.wind.value=sat(w.wind/30);
    uniforms.waveHeight.value=w.waves;uniforms.current.value=w.current*knot;
    uniforms.direction.value.set(cos(s.turn),-sin(s.turn));
    uniforms.board.value.set(s.watch?1e4:p.x,p.z);uniforms.clearance.value=s.gap||0;
    uniforms.wing.value=Number(!!s.wing);
    water(s,p);
    visitors.visible=!s.watch;
    if(!s.watch){wake(s,p);fleet(s,site,uniforms.hour.value)}
  }
  return {update};
}
