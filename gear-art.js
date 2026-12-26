import {craftWakes,profiles,skiRunout} from './craft-wake.js';
import {solar} from './daylight.js';
import {clamp as unit,smooth as blend} from './math.js';
// Equipment in deck coordinates. Board nose +X, rail +Z before the goofy
// reflection. All lengths in metres. Wing and tow-line poses are visual
// approximations; the forces come from the ride, never the render clock.
import * as T from './vendor/three.module.min.js';
import {foilPrint} from './foil-livery.js';
import {foilBlade,foilMast,frontBlade,tailBlade,fuselage,foilKeel,foilMount,foilBottom} from './foil-geometry.js';
import {outline,railPower} from './hull.js';
import {seaHeight,knot} from './conditions.js';
import {localAir} from './local-wind.js';
import {windMarks} from './wind-art.js';
import {waveSpeed} from './breaks.js';
import {section} from './shape.js';
import {grip,poseHandWing,wingStance} from './wing-pose.js';
import {wingLuffRadius,wingLuff,wingCloth,wingPanelPoint,panelSpans,panelChords,wingSpread} from './wing-shape.js';
export {wingStance} from './wing-pose.js';
import {towCourse} from './equipment.js';
import {rider,spray,surfaceProbe} from './traffic.js';
import {designKey,designValue,foilFields} from './design.js';

const {PI,sin,cos,sqrt,abs,max,min,sign,hypot}=Math;
const V=(...p)=>new T.Vector3(...p);
const X=V(1),Y=V(0,1);
const carbon=0x0d1825,sun=0xffc327,red=0xff4226;
const mastStock=foilFields.mast[2];
const tailStock=foilFields.tailAngle[2];

// Workshop designs are immutable and may be shared by replay and live
// state. Key the foil separately so changing the hand wing alone never
// uploads a new foil vertex buffer.
const artDesigns=new WeakMap();
function artDesign(design){
  const foil={
    frontArea:designValue(design,'frontArea'),aspect:designValue(design,'aspect'),
    tailAngle:designValue(design,'tailAngle'),mast:designValue(design,'mast')
  };
  const key=designKey(foil),wing=designValue(design,'wing');
  return {...foil,key,wing};
}
const stockArt=artDesign(undefined);
function kitFor(design){
  if(!design||typeof design!=='object')return stockArt;
  let kit=artDesigns.get(design);
  if(!kit){kit=artDesign(design);artDesigns.set(design,kit)}
  return kit;
}

// Combine the fabric panels, tubing, stitched seams and board graphics
// into a handful of vertex-coloured meshes. Geometry is built only once.
function builder(print){
  const uv=[],yarns=[];
  const points=[],indices=[],colors=[],rgb=new T.Color();
  function grid(rows,cols,point,paint){
    const start=points.length/3;
    for(let j=0;j<=rows;j++)for(let k=0;k<=cols;k++){
      const a=j/rows,b=k/cols,p=point(a,b);
      points.push(p.x,p.y,p.z);
      const dye=typeof paint==='function'?paint(a,b,p):paint;
      if(print){
        print.mapUV(uv,dye,p);
        yarns.push(dye);
      }else rgb.set(dye);
      colors.push(rgb.r,rgb.g,rgb.b);
      if(j&&k){
        const i=start+j*(cols+1)+k;
        indices.push(i-cols-2,i-cols-1,i,i-cols-2,i,i-1);
      }
    }
  }
  function tube(path,radius,paint,n=12,m=8){
    const axis=V(),side=V(),up=V();
    grid(n,m,(a,b)=>{
      if(!b){
        axis.subVectors(path(min(1,a+.001)),path(max(0,a-.001))).normalize();
        side.crossVectors(axis,abs(axis.y)>.96?X:Y).normalize();
        up.crossVectors(side,axis);
      }
      const r=typeof radius==='number'?radius:radius(a);
      return path(a).addScaledVector(side,r*cos(2*PI*b)).addScaledVector(up,r*sin(2*PI*b));
    },paint);
  }
  function rod(a,b,r,paint){tube(u=>a.clone().lerp(b,u),r,paint,1)}
  function mesh(options={}){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    if(print)print.attach(geometry,uv,yarns);
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return new T.Mesh(geometry,new T.MeshStandardMaterial({
      side:T.DoubleSide,vertexColors:true,map:print?.texture??null,roughness:.62,...options
    }));
  }
  return {grid,tube,rod,mesh,count:()=>points.length/3};
}

function foilBoard(print){
  const b=builder(print),{sections,half}=outline(4);
  const power=t=>sign(t)*abs(t)**railPower;
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],z=sections[i];
    b.grid(5,40,(u,v)=>{
      const [x,width,depth,h]=a.map((n,k)=>n+(z[k]-n)*u);
      return V(x,h+depth*power(cos(2*PI*v)),width*power(sin(2*PI*v)));
    },'deck');
  }
  // Square-edged tail and nose caps.
  for(const [x,w,d,h] of [sections[0],sections.at(-1)]){
    b.grid(1,40,(u,v)=>V(x,h+d*u*power(cos(2*PI*v)),w*u*power(sin(2*PI*v))),x<0?'mid':'accent');
  }
  const spanSteps=48,ringSteps=16,ringSize=ringSteps+1;
  const blade=(profile,tail)=>{
    b.grid(spanSteps,ringSteps,(u,v)=>V(...foilBlade(profile,foilBottom,2*u-1,2*PI*v)),
      u=>abs(2*u-1)>.89?'accent':abs(2*u-1)>.8?'light':tail?'mid':'carbon');
  };
  const keel=foilKeel,mount=foilMount,bottom=foilBottom,frontX=frontBlade.x,tailX=tailBlade.x;
  const mastStart=b.count();
  b.grid(40,16,(u,v)=>V(...foilMast(u,2*PI*v)),
    (u,v)=>u<.04||u>.95?'mid':u>.72&&u<.79?'accent':u>.66&&u<.70?'light':v<.18?'slate':'carbon');
  const fuselageStart=b.count();
  b.rod(V(fuselage.aft,bottom,0),V(fuselage.fore,bottom,0),fuselage.radius,'carbon');
  const frontStart=b.count();
  blade(frontBlade,false);
  const tailStart=b.count();
  blade(tailBlade,true);
  const board=b.mesh({roughness:.35});
  board.name='Foil board · 85 cm mast';
  const geometry=board.geometry;
  const positions=/** @type {T.BufferAttribute} */(geometry.attributes.position);
  positions.setUsage(T.DynamicDrawUsage);
  const original=positions.array.slice(),points=positions.array;
  // Measure the existing tapered planform in the actual mesh. Span and
  // mean chord set the requested design area even for a swept front wing.
  const station=i=>3*(frontStart+i*ringSize);
  const chord=k=>original[k]-original[k+3*ringSteps/2];
  let originalArea=0;
  for(let i=1;i<=spanSteps;i++){
    const a=station(i-1),z=station(i);
    originalArea+=(chord(a)+chord(z))*.5*(original[z+2]-original[a+2]);
  }
  const originalSpan=original[station(spanSteps)+2]-original[station(0)+2];
  let key;
  function resize(kit){
    if(kit.key===key)return;
    key=kit.key;
    points.set(original);
    const nextBottom=kit.mast===mastStock?bottom:-keel-kit.mast/100;
    const lift=nextBottom-bottom;
    const mastScale=(nextBottom-mount)/(bottom-mount);
    const area=kit.frontArea/10000,span=sqrt(area*kit.aspect);
    const spanScale=span/originalSpan,chordScale=area/(originalArea*spanScale);
    const angle=(kit.tailAngle-tailStock)*PI/180,c=cos(angle),s=sin(angle);
    for(let i=mastStart;i<positions.count;i++){
      const k=i*3;
      if(i<fuselageStart){
        if(lift)points[k+1]=mount+(original[k+1]-mount)*mastScale;
      }else{
        if(lift)points[k+1]=original[k+1]+lift;
        if(i>=tailStart&&angle){
          const x=original[k]-tailX,y=original[k+1]-bottom;
          points[k]=tailX+c*x-s*y;
          points[k+1]=nextBottom+s*x+c*y;
        }else if(i>=frontStart&&i<tailStart){
          points[k]=frontX+(original[k]-frontX)*chordScale;
          points[k+2]=original[k+2]*spanScale;
        }
      }
    }
    board.name='Foil board · '+kit.mast+' cm mast';
    positions.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  const l=builder(),rings=12,sides=8;
  l.tube(t=>V(-.91+.43*t-.21*sin(t*PI),.102+.098*t+.055*sin(2*PI*t),.29*sin(PI*t)-.047*t),.006,carbon,rings,sides);
  const leash=l.mesh();board.add(leash);
  let rest;
  function fitLeash(cuff){
    const position=leash.geometry.attributes.position;
    rest??=position.array.slice();
    const delta=cuff.clone().sub(V(-.48,.2,-.047));
    for(let i=0;i<position.count;i++){
      const weight=blend(Math.floor(i/(sides+1))/rings);
      position.setXYZ(i,rest[3*i]+delta.x*weight,rest[3*i+1]+delta.y*weight,rest[3*i+2]+delta.z*weight);
    }
    position.needsUpdate=true;
    leash.geometry.computeBoundingSphere();
  }
  return {board,leash,resize,fitLeash,hull:{foil:true,half,beam:.37,thickness:.14,keel}};
}

// Keep the rig legible on the opposite tack. A small portion of fabric
// directly in front of the rider becomes translucent at grazing angles.
function sightline(mesh,focus){
  mesh.material.transparent=true;
  mesh.material.forceSinglePass=true;
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.riderCenter={value:focus};
    shader.fragmentShader='uniform vec3 riderCenter;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 body=-(viewMatrix*vec4(riderCenter,1.)).xyz;
      vec2 delta=(vViewPosition.xy*body.z/vViewPosition.z-body.xy)*vec2(1.,.73);
      float occlusion=(1.-smoothstep(.28,.68,length(delta)))*smoothstep(.02,.24,body.z-vViewPosition.z);
      diffuseColor.a*=1.-.79*occlusion;
      #include <opaque_fragment>`);
  };
}
function windWing(scene,print,telltales=true){
  const frame=builder(print),cloth=builder(print),film=builder();
  const wing=new T.Group(),focus=V();
  wing.name='Hand wing';
  // Span coordinate a from centre to tip, chord b from luff to leech.
  const roots=[];
  let chordAngle=0;
  for(const side of [-1,1]){
    const radius=wingLuffRadius;
    const nose=a=>wingLuff(a,side);
    const clothAt=(a,b)=>wingCloth(a,b,side);
    // Tapered strut and leading edge. Dark valve patches and segmented
    // reinforcement tape show the structural path around each wingtip.
    frame.tube(nose,radius,a=>a>.93?'accent':a>.79?'mid':'ink',44,16);
    for(const a of [.01,.22,.43,.62,.79,.93,.98]){
      frame.tube(t=>nose(a+.009*t),radius(a)+.003,a>.91?'ink':a>.78?'light':'slate',2,16);
    }
    const end=side<0?0:1;
    roots[end]=clothAt(1,1);
    roots[2]=clothAt(0,1);
    const chord=clothAt(0,0).sub(roots[2]);
    chordAngle=Math.atan2(chord.y,chord.x);
    roots[3+end]=nose(1);
    const spans=panelSpans,chords=panelChords;
    // Offset the color boundaries along the seams for swept chevrons.
    const point=(a,b)=>wingPanelPoint(a,b,side);
    for(let i=1;i<spans.length;i++)for(let j=1;j<chords.length;j++){
      const a=spans[i],b=chords[j];
      const window=i===4&&j===4;
      const rim=!window&&i>=3&&i<=5&&j>=3&&j<=5;
      (window?film:cloth).grid(5,4,(u,v)=>point(spans[i-1]+u*(a-spans[i-1]),
        chords[j-1]+v*(b-chords[j-1])),window?0xc7f8ff:rim?'ink':'sail');
    }
    for(const a of [.055,.158,.456,.615,.736,.83,.935,1]){
      frame.tube(t=>point(a,t),a===1?.013:.003,'ink',18,5);
    }
    frame.tube(a=>clothAt(a,1),.007,'carbon',24,6);
    const mid=.248*side;
    for(const x of [mid-.136,mid+.136]){
      frame.rod(V(x,0,0),V(x+.038,.24,0),.016,'carbon');
    }
    frame.rod(V(mid-.15,0,0),V(mid+.15,0,0),.021,'accent');
    frame.rod(V(mid-.113,0,0),V(mid+.113,0,0),.023,'carbon');
  }
  frame.tube(u=>V(.806-1.98*u,.24-.103*u,0),u=>.097-.083*u,u=>u<.18?'accent':'ink',18,12);
  // A separate flag handle below the inflated leading edge.
  for(const x of [.692,.923])frame.rod(V(x,0,0),V(min(x,.863),.211,0),.014,'carbon');
  frame.rod(V(.692,0,0),V(.923,0,0),.018,'carbon');
  const sail=cloth.mesh(),spars=frame.mesh(),windows=film.mesh({transparent:true,opacity:.28,depthWrite:false});
  sightline(sail,focus);sightline(spars,focus);
  wing.add(sail,spars,windows);
  const nominal=foilFields.wing[2],spread=wingSpread();
  const marks=telltales?windMarks(scene,roots,print.threads):null;
  let area=0,size=1;
  function resize(next){
    if(next!==area){
      area=next;
      size=sqrt(next/nominal);
      marks?.hide();
    }
    return size;
  }
  return {wing,focus,marks,resize,spread,chordAngle,up:V(),correction:new T.Quaternion()};
}

export function portraitGear(scene,winged,design){
  const print=foilPrint(),foil=foilBoard(print);
  const canopy=winged?windWing(scene,print,false):null;
  const kit=kitFor(design);
  foil.resize(kit);
  const stance=winged?{side:1,tack:-1,feet:1}:undefined;
  const cord=winged?new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:carbon,roughness:.7})):null;
  if(cord)cord.name='Wing wrist leash';
  function pose({rig},t){
    const {group,board,body,limbs}=rig;
    print.dress(group.name,group.userData.print);
    rig.deck.visible=rig.leash.visible=false;
    board.add(foil.board);
    body.position.y+=.022;
    const rear=limbs.find(l=>l.s<0);
    const cuff=rear.ankle.clone().lerp(rear.shin.position,.13);
    foil.fitLeash(board.worldToLocal(body.localToWorld(cuff)));
    if(!canopy)return;
    poseHandWing({t,stand:1,open:true,sheeting:.58,rearReach:.24,gap:.42,
      apparentVector:V(8,0,2),speed:0},rig,canopy,stance.tack,0,-1,0,canopy.resize(kit.wing));
    if(canopy.wing.parent!==group)group.add(canopy.wing);
    canopy.wing.visible=true;
    const wrist=limbs.find(l=>l.s===sign(stance.tack)).hand;
    const start=group.worldToLocal(wrist.localToWorld(V(0,.025,0)));
    const end=group.worldToLocal(canopy.wing.localToWorld(V(.71,.095,0)));
    const bend=start.clone().lerp(end,.55).add(V(-.09,-.16,.025));
    cord.geometry.dispose();
    cord.geometry=new T.TubeGeometry(new T.CatmullRomCurve3([start,bend,end]),12,.006,6,false);
    group.add(cord);
  }
  function detach(){
    foil.board.removeFromParent();
    canopy?.wing.removeFromParent();
    cord?.removeFromParent();
  }
  function dispose(){
    detach();
    for(const root of [foil.board,canopy?.wing,cord])root?.traverse(o=>{
      if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}
    });
    print.texture.dispose();
  }
  return {stance,pose,detach,dispose};
}

function towGear(scene,water,wakeWater){
  const group=new T.Group(),ski=rider({kind:'ski',seed:48},'jaws');
  group.name='Tow ski';
  const panel=builder();
  panel.rod(V(0,0,-.274),V(0,0,.274),.02,red);
  panel.rod(V(0,0,-.212),V(0,0,.212),.023,carbon);
  for(const end of [-1,1])panel.rod(V(0,0,end*.26),V(.42,0,0),.01,sun);
  const handle=panel.mesh(),rope=new T.BufferGeometry();
  const pts=new T.BufferAttribute(new Float32Array(3*33),3);
  rope.setAttribute('position',pts);
  const line=new T.Line(rope,new T.LineBasicMaterial({color:0xffc642}));
  line.frustumCulled=false;
  group.add(ski,handle,line);
  scene.add(group);
  let surface;
  const foam=spray(group,(x,z)=>water(surface,x,z),1,42);
  const wakes=craftWakes(scene,1,'Rescue ski wake');
  const held=V(),sunlight=V(),bar=new T.Quaternion();
  let run;
  const clear=()=>{group.visible=false;run=null;wakes.draw()};
  function origin(s){
    if(s.open)return {x:s.position.x,z:s.position.z};
    const r=section(0,s,false,true);
    return {x:s.travel,z:waveSpeed()*(s.t-1)-r.rz-r.shift};
  }
  function path(s,t){
    if(s.towExit&&t>=s.releasedAt)return skiRunout(s.towExit,t-s.releasedAt);
    const driver=s.driver??s.towExit?.wakeDriver;
    if(driver){
      const p=towCourse(s,t,driver);
      const ramp=driver.duration?unit(t/driver.duration):0;
      const turnRate=ramp>0&&ramp<1?(p.dx*driver.az-p.dz*driver.ax)*6*ramp*(1-ramp)/
        (driver.duration*p.speed):0;
      return {...p,angle:Math.atan2(-p.dz,p.dx),turnRate};
    }
    // Old recorded releases still supply a valid tangent history.
    return skiRunout(s.towExit,t-s.releasedAt);
  }
  function drawWake(s,wave,stop=Infinity,view=origin(wave)){
    const time=wave.open?wave.elapsed:wave.t-1+(wave.lead||0);
    const to=min(stop,s.towExit?s.releasedAt+11:Infinity);
    wakes.add(t=>path(s,t),time,(x,z)=>wakeWater(wave,x,z),view,profiles.rescue,{
      to,currentX:wave.open?wave.weather.current*knot:0,
    });
    wakes.draw(solar(wave,sunlight));
  }
  function hide(wave){
    group.visible=false;
    if(wave&&run&&(run.rope||run.towExit)&&run.wake===wave.wake)drawWake(run,wave,run.elapsed);
    else clear();
  }
  function draw(s,rig){
    const {group:deck}=rig;
    const direct=s.rope,release=s.towExit;
    const off=direct?0:s.elapsed-s.releasedAt;
    if(!direct&&!release){clear();return}
    surface=s;
    const height=(x,z)=>water(s,x,z);
    const view=origin(s),offset=V(-view.x,0,-view.z);
    // Evaluate both positions in the fixed launch frame, then translate
    // into the water mesh. Deck roll and steering cannot steer the ski.
    if(run!==s){
      run=s;held.set(0,.97,0);bar.identity();
    }
    drawWake(s,s,Infinity,view);
    if(off>11){group.visible=false;return}
    group.visible=true;
    // After release the spotter peels away from the exact hitch position,
    // on a tangent at release speed, even if a render frame was skipped.
    const {x,z,dx:c,dz,angle,speed}=path(s,s.elapsed),q=-dz;
    const loc=ski.position.set(x,deck.position.y,z).add(offset);
    const sample=(x,z)=>height(loc.x+x,loc.z+z);
    const y=sample(0,0);
    if(Number.isFinite(y))loc.y=y+.015;
    const dxdy=sample(.5,0)-sample(-.5,0),dzdy=sample(0,.5)-sample(0,-.5);
    const horizontal=V(c,0,-q),up=V(0,1,0),side=V();
    if(Number.isFinite(dxdy+dzdy)){
      horizontal.y=c*dxdy-q*dzdy;
      up.set(-dxdy,1,-dzdy).normalize();
    }
    side.crossVectors(horizontal.normalize(),up);
    ski.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(horizontal,up,side));
    ski.rotateZ(.044+.018*sin(s.t*8));
    const pin=V(-1.426,.32,0).applyQuaternion(ski.quaternion).add(loc);
    const pull=deck.worldToLocal(pin.clone()).normalize();
    const across=V().crossVectors(pull,abs(pull.y)>.99?X:Y).normalize();
    // Keep the wrist on the correct side even on a steep face.
    const localUp=V().crossVectors(across,pull).normalize();
    if(direct){
      const point=grip(rig,pull.clone().multiplyScalar(.521).addScaledVector(localUp,-.13),
        across.clone().negate(),pull,.12,1,.88);
      handle.position.copy(deck.localToWorld(point));
      const worldPull=pin.clone().sub(handle.position).normalize();
      const lateral=V().crossVectors(worldPull,Y).normalize();
      handle.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(
        worldPull,V().crossVectors(lateral,worldPull),lateral));
      held.copy(handle.position).sub(offset).sub(s.position);
      bar.copy(handle.quaternion);
    }else{
      const angle=blend(off/.87);
      const tip=handle.position.copy(release.p).add(offset).add(held).addScaledVector(release.v,off);
      tip.y-=4.905*off*off;
      tip.lerp(pin.clone().addScaledVector(horizontal,-max(.4,release.length-2)),angle);
      const h=height(tip.x,tip.z);
      tip.y=max(tip.y,Number.isFinite(h)?h+.046:loc.y);
      handle.quaternion.copy(bar).slerp(ski.quaternion,angle);
    }
    const gripEnd=V(.42,0,0).applyQuaternion(handle.quaternion).add(handle.position);
    const sag=direct?.048+1.1/(1+.055*direct.tension):2;
    const p=V();
    for(let i=0;i<=32;i++){
      const u=i/32;
      p.lerpVectors(gripEnd,pin,u);
      const level=height(p.x,p.z);
      p.y-=4*u*(1-u)*sag;
      if(Number.isFinite(level))p.y=max(level+.026,p.y);
      pts.setXYZ(i,p.x,p.y,p.z);
    }
    pts.needsUpdate=true;
    line.visible=handle.visible=true;
    const current=s.open?s.weather.current*knot:0;
    foam.add(loc.x,loc.z,{angle,speed:min(16,hypot(speed*c-current,speed*dz))},s.t);
    foam.draw(globalThis.innerHeight||720);
  }
  return {draw,hide};
}

export function gearArt(scene,mesh){
  const surf=mesh&&surfaceProbe(mesh);
  const surfWake=mesh&&surfaceProbe(mesh,true);
  const prepare=wingStance();
  let print,foil,canopy,boat,prior,saved,run,at,loose;
  const water=(s,x,z)=>s.open?
    seaHeight(x+s.position.x,z+s.position.z,s.elapsed,s.weather):
    surf?surf(x,z):NaN;
  function update(s,doug,stance=prepare(s)){
    const {rig}=doug;
    const kit=kitFor(s.board?.design);
    loose=null;
    if(prior&&(rig!==prior||!s.foil)){
      foil.board.removeFromParent();
      prior.deck.visible=true;
      prior.hull=saved;
      prior=null;
    }
    if(s.foil){
      print??=foilPrint();
      foil??=foilBoard(print);
      foil.resize(kit);
      if(s.wing)canopy??=windWing(scene,print);
      print.dress(rig.group.name,rig.group.userData.print);
      if(rig!==prior){
        prior=rig;saved=rig.hull;
        rig.board.add(foil.board);
        rig.deck.visible=false;
        rig.hull=foil.hull;
      }
      rig.body.position.y+=.022;
      rig.leash.visible=false;
      foil.leash.visible=true;
    }
    run=s;at=s.t;
    if(s.rope||s.towExit||boat){
      boat??=towGear(scene,water,(w,x,z)=>w.open?water(w,x,z):surfWake?surfWake(x,z):NaN);
      boat.draw(s,rig);
    }
    if(s.wing){
      const {tack}=stance;
      const hand=s.flagHand||sign(tack)||1;
      const vane=s.flagHeading??Math.atan2(s.apparentVector.z,s.apparentVector.x);
      const upright=poseHandWing(s,rig,canopy,tack,s.flagFraction,hand,vane,canopy.resize(kit.wing));
      const {wing,focus,marks}=canopy,{group}=rig;
      if(wing.parent!==group)group.add(wing);
      wing.visible=true;
      rig.chest.localToWorld(focus.set(0,.36,0));
      marks?.draw(s,wing,group.position,s.apparentVector,upright);
    }else{
      if(canopy){canopy.wing.visible=false;canopy.marks.hide()}
    }
  }
  function hide(wave){
    if(foil)foil.leash.visible=false;
    boat?.hide(wave);
    if(!canopy?.wing.visible)return;
    canopy.marks.hide();
    const {wing,focus}=canopy;
    if(!wave||!run.wing){wing.visible=false;return}
    // Visual drift only. The canopy retains its release motion, loses
    // speed rapidly, heels over and settles onto the travelling surface.
    if(!loose){
      scene.attach(wing);
      const wind=localAir(run.weather,run.position?.x??0,run.position?.z??0,run.elapsed,V()).multiplyScalar(.28);
      const tip=X.clone().applyQuaternion(wing.quaternion);
      const flat=new T.Quaternion().setFromAxisAngle(Y,Math.atan2(-tip.z,tip.x));
      loose={start:wing.position.clone(),pose:wing.quaternion.clone(),flat,wind};

    }
    prior.chest.localToWorld(focus.set(0,.22,0));
    const {start,pose,flat,wind}=loose;
    const age=max(0,wave.t-at),decay=(1-Math.exp(-2.2*age))/2.2;
    const p=wing.position.copy(start).addScaledVector(run.velocity,decay).addScaledVector(wind,age-decay);
    if(!wave.open){p.x-=wave.travel-run.travel;p.z-=waveSpeed()*age}
    const waterline=water(wave,p.x,p.z);
    p.y=max(Number.isFinite(waterline)?waterline-.132:-.132,p.y-4.905*age*age);
    wing.quaternion.copy(pose).slerp(flat,blend(age/.82));
    wing.rotateX(.09*sin(4*age));
  }
  return {prepare,update,hide};
}
