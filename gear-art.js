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
import {frontTravel,rearTravel,carryCant} from './wing-grip.js';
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

// The solver's positive "across" is the board's left in the wave
// frame. The unreflected deck's +Z is its RIGHT. Only after that sign
// change do we apply the rider/canvas reflection. In the rig, +Z is
// the chest side for right foot forward, -Z for left foot forward.
// The fixed-step rider controller owns the exchange, even on skipped
// frames. The renderer just reflects it into the deck's coordinates.
export function wingStance(){
  return s=>s.wing?{side:s.wingTravel,tack:s.wingTravel*s.handedness,
    feet:s.footSide*s.handedness}:undefined;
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
  const span=1.695,roots=[];
  let chordAngle=0;
  for(const side of [-1,1]){
    const radius=a=>.105-.065*a**1.7;
    const nose=a=>V(.806-1.35*(a**2.37),.25+.423*a**1.73,side*span*a);
    const clothAt=(a,b)=>{
      const p=nose(a);
      const billow=.158*(1-.79*a*a)*sin(PI*b**.73);
      p.x+=(-1.175+.25*a**1.7-p.x)*b;
      p.y+=.74*radius(a)*(1-b)-.079*b+billow;
      p.z+=side*.019*sin(PI*b)*a;
      return p;
    };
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
    const spans=[0,.055,.158,.176,.439,.456,.615,.736,.78,.83,.935,1];
    const chords=[0,.063,.17,.193,.62,.643,.798,.905,.972,1];
    // Offset the color boundaries along the seams for swept chevrons.
    const point=(a,b)=>clothAt(a,b+.164*a*sin(b*PI));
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
  // Keep the stock handles exactly where the reach model expects.
  // Match the nominal cloth area by fitting span alone once, then scale
  // the entire rig proportionally for other sizes. For a triangle with
  // area vector A, scaling z by s gives area vector (s Ax, s Ay, Az).
  const a=V(),b=V(),c=V(),facets=[];
  for(const {geometry:{index,attributes:{position}}} of [sail,windows]){
    for(let i=0;i<index.count;i+=3){
      a.fromBufferAttribute(position,index.getX(i));
      b.fromBufferAttribute(position,index.getX(i+1)).sub(a);
      c.fromBufferAttribute(position,index.getX(i+2)).sub(a);
      b.cross(c);
      facets.push(b.x*b.x+b.y*b.y,b.z*b.z);
    }
  }
  const nominal=foilFields.wing[2];
  let spread=1;
  for(let j=0;j<4;j++){
    let area=0,gradient=0;
    for(let i=0;i<facets.length;i+=2){
      const n=sqrt(facets[i]*spread*spread+facets[i+1]);
      area+=.5*n;
      if(n>0)gradient+=.5*spread*facets[i]/n;
    }
    spread+=(nominal-area)/gradient;
  }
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

// Solve a single common bar position within both shoulders' reach, then
// place the wrists and elbows without stretching either arm. The local
// +Y points along each bone and the curled finger contacts are offset
// from the wrist by the dimensions of the existing hand mesh.
function grip(rig,center,axis,pull,spacing,swap,yaw,only=0,free=0,exchange=false){
  const {chest,limbs}=rig;
  // Handle spacing is specified in board metres. The reach solver
  // operates in the rider’s joint space.
  const size=rig.body.scale.x;
  spacing/=size;
  const restTurn=free?chest.quaternion.clone().invert():null;
  chest.rotateY(yaw);
  if(restTurn)restTurn.premultiply(chest.quaternion);
  const shoulders=limbs.map(l=>V(l.s*.209,.44,.009).applyQuaternion(chest.quaternion).add(chest.position));
  const plane=pull.clone().addScaledVector(axis,-pull.dot(axis)).normalize();
  const thumb=V().crossVectors(axis,plane);
  const mid=shoulders[0].clone().lerp(shoulders[1],.5);
  center.add(mid);
  const released=s=>s===sign(free)?0:abs(free);
  // Exchange hands in sequence. The incoming hand catches the front
  // handle next to the outgoing one before that hand reaches aft.
  const offsets=limbs.map(({s})=>{
    const aft=exchange?blend((-s*swap-.08)/.92):0;
    const together=exchange?1-blend(abs(swap)):0;
    const x=exchange?spacing*(1-2*aft)+.055*s*together:s*spacing*swap;
    return axis.clone().multiplyScalar(x)
      .addScaledVector(plane,-.075-.07*sin(PI*aft)).addScaledVector(thumb,-.03+.048*s*together);
  });
  // Leave flex in both elbows so a hand changing grip overhead can
  // pass the head without driving the upper arm through it.
  const reach=.485+.079*(1-abs(swap));
  for(let i=0;i<16;i++){
    const j=i%2,d=center.clone().add(offsets[j]).sub(shoulders[j]);
    if(only&&limbs[j].s!==only)continue;
    d.multiplyScalar(1-released(limbs[j].s));
    if(d.length()>reach)center.addScaledVector(d,reach/d.length()-1);
  }
  const basis=new T.Matrix4();
  function bone(node,a,b,across){
    const y=b.clone().sub(a).normalize(),z=V().crossVectors(across,y).normalize();
    node.position.copy(a);
    node.quaternion.setFromRotationMatrix(basis.makeBasis(V().crossVectors(y,z),y,z));
  }
  for(const [i,{s,upper,lower,hand}] of limbs.entries()){
    if(only&&s!==only)continue;
    const root=shoulders[i],wrist=center.clone().add(offsets[i]);
    // Release the back hand before swinging the sail downwind.
    const rest=released(s);
    if(rest)wrist.lerp(hand.position.clone().sub(chest.position).applyQuaternion(restTurn).add(chest.position),rest);
    const chord=wrist.clone().sub(root),length=max(.001,chord.length());
    chord.normalize();
    const pole=root.clone().sub(mid).multiplyScalar(4);
    pole.y-=.46;
    pole.addScaledVector(root.clone().sub(rig.head.position),12);
    if(exchange){
      // Keep the trailing elbow low, behind the ribs, so shortening the
      // shoulder-to-grip distance is a curl instead of a raised elbow.
      const rear=blend(-s*swap)*(1-abs(free));
      pole.lerp(V(-1,-.55,.22*swap).normalize().multiplyScalar(5),rear);
    }
    pole.addScaledVector(chord,-pole.dot(chord)).normalize();
    const along=(length*length+.308**2-.266**2)/(2*length);
    const elbow=root.clone().addScaledVector(chord,along)
      .addScaledVector(pole,sqrt(max(0,.308**2-along**2)));
    const lateral=V().crossVectors(chord,pole).multiplyScalar(s);
    bone(upper,root,elbow,lateral);
    bone(lower,elbow,wrist,lateral);
    hand.position.copy(wrist);
    hand.quaternion.slerp(new T.Quaternion().setFromRotationMatrix(basis.makeBasis(axis,plane,thumb)),1-rest);
    hand.children[0].morphTargetInfluences[0]=1-rest;
  }
  return center.multiplyScalar(size).add(rig.body.position);
}

// Desired wrists in deck coordinates, relative to their own shoulders.
// Solve the rigid strut between them, keeping the front wrist as anchor.
// The remaining distance error goes to the back hand, not arm stretch.
function rearPull(rig,twist,side,stroke){
  const shoulders=V(.418*side,0,0).applyAxisAngle(Y,twist).applyQuaternion(rig.chest.quaternion);
  const front=V(.165-frontTravel.x*stroke,.224-frontTravel.up*stroke,side*(.377-frontTravel.side*stroke));
  const rear=V(.130-rearTravel.x*stroke,.093-rearTravel.up*stroke,side*(.442-rearTravel.side*stroke));
  const axis=front.clone().sub(rear).add(shoulders).normalize();
  const span=shoulders.clone().add(front);
  return {anchor:front.addScaledVector(shoulders,.5),axis,span};
}

const wingNeutral=new T.Quaternion();
function trimBar(s,rig,cloth,pump,twist,weight){
  const {group}=rig,{wing}=cloth;
  // One equal-weight rotation step for chord and normal alignment.
  // Both targets are expressed in the deck frame before taking the
  // cross products (the goofy frame is reflected). A complete snap to
  // the force normal would sweep the tips underwater on a low reach.
  const inv=group.quaternion.clone().invert();
  const target=s.aimTarget.clone().applyQuaternion(inv).multiply(group.scale);
  const load=s.loadTarget.clone().applyQuaternion(inv).multiply(group.scale);
  const c=cos(cloth.chordAngle),z=sin(cloth.chordAngle);
  const chord=V(c,z,0).applyQuaternion(wing.quaternion);
  const panelNormal=V(-z,c,0).applyQuaternion(wing.quaternion);
  const turn=chord.cross(target).add(panelNormal.cross(load)).multiplyScalar(.5);
  const angle=turn.length()*weight*blend((s.stand-.45)/.49);
  if(angle>0){
    // Turn the shoulders around their own vertical axis with the
    // boom. The grip targets follow that turn so the back arm can
    // still flex on the pull. The residual tilt stays in the wrists.
    const before=X.clone().applyQuaternion(wing.quaternion);
    const bodyYaw=Y.clone().applyQuaternion(rig.chest.quaternion);
    turn.normalize();
    const yaw=turn.dot(bodyYaw)*angle;
    const rotate=new T.Quaternion().setFromAxisAngle(bodyYaw,yaw);
    twist+=yaw;
    pump.span.applyQuaternion(rotate);
    pump.anchor.applyQuaternion(rotate);
    before.applyQuaternion(rotate);
    wing.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(turn,angle));
    // Keep the front hand anchored. The opposite wrist lies on a
    // sphere around it, with radius equal to the handle spacing.
    // Therefore its extension is monotone in the angle between
    // the bar and the line from the back shoulder to the front grip.
    const u=pump.span.clone().normalize();
    const next=X.clone().applyQuaternion(wing.quaternion);
    const limit=before.dot(u);
    const dot=next.dot(u);
    if(dot<limit&&dot>-.999999){
      const goal=next.clone().addScaledVector(u,-dot).normalize()
        .multiplyScalar(sqrt(max(0,1-limit*limit))).addScaledVector(u,limit);
      const correct=new T.Quaternion().setFromUnitVectors(next,goal);
      wing.quaternion.premultiply(correct.slerp(wingNeutral,1-weight));
    }
  }
  return twist;
}

function flyWing(s,rig,cloth,tack,flag,hand,vane,size){
  const {wing,focus}=cloth;
  const sheet=unit(s.sheeting??.5),pull=unit(s.rearReach??s.handPull??0);
  const {group}=rig;
  const change=blend(flag/.32);
  const swap=max(-1,min(1,tack/.49))*(1-change)+change*hand;
  // Feather the canopy overhead as the hands change sides in a gybe.
  const held=s.rope?1:s.releasedAt?1-blend((s.elapsed-s.releasedAt)/.46):0;
  const pitch=(1-held)*.21+.10*held+.022*sin(2*s.t);
  const yaw=tack*(1-held)*.18;
  // Carry the wing higher until the hull lifts clear. The arms also
  // counter some of the deck bank. This is pose, not a tip collision.
  const low=1-blend((s.gap||0)/.4);
  const level=!s.open&&s.foilWet?.92*s.foilBank*group.scale.z:0;
  const roll=level+tack*((1-held)*carryCant(s,low,sheet,pull)+.155*held);
  const spacing=.248*size;
  wing.scale.set(size,size,size*cloth.spread);
  wing.rotation.set(roll,yaw,pitch,'YZX');
  if(s.open){
    // The hands can level the canopy independently of the foil. Express
    // world up in the reflected deck coordinates, then compensate the
    // actual heel and pitch together, before computing the grips. Leave
    // a little deck motion and limit the arms' correction to 30 degrees.
    const {up,correction}=cloth;
    up.copy(Y).applyQuaternion(correction.copy(group.quaternion).invert()).multiply(group.scale);
    correction.setFromUnitVectors(Y,up);
    const tilt=2*Math.acos(min(1,correction.w));
    correction.slerp(wingNeutral,1-min(.91,(PI/6)/max(tilt,1e-6)));
    wing.quaternion.premultiply(correction);
  }
  let twist=(1-held)*(1.04-1.18*tack*(1-change)-.46*change*hand)+.88*held;
  const weight=blend((abs(tack)-.37)/.50)*(1-change)*(1-held);
  const pump=weight&&rearPull(rig,twist,sign(tack),pull);
  if(pump){
    const from=X.clone().applyQuaternion(wing.quaternion);
    const align=new T.Quaternion().setFromUnitVectors(from,pump.axis);
    wing.quaternion.premultiply(align.slerp(wingNeutral,1-weight));
  }
  if(pump&&s.aimTarget)twist=trimBar(s,rig,cloth,pump,twist,weight);
  const feather=blend((flag-.13)/.87);
  if(feather){
    // In one hand the canopy streams out leech first. Build its
    // orientation from world up and air, including the goofy reflection.
    const inv=group.quaternion.clone().invert();
    const local=v=>v.applyQuaternion(inv).multiply(group.scale);
    const nose=local(V(-cos(vane),0,-sin(vane))),up=local(Y.clone());
    const frame=new T.Matrix4().makeBasis(nose,up,V().crossVectors(nose,up));
    wing.quaternion.slerp(new T.Quaternion().setFromRotationMatrix(frame),feather);
    // Align the actual middle cloth chord with the lagged apparent
    // wind, including rider heave. The bar is offset from this chord.
    wing.rotateZ(-feather*(cloth.chordAngle+(s.flagElevation||0)));
  }
  const axis=X.clone().applyQuaternion(wing.quaternion),normal=Y.clone().applyQuaternion(wing.quaternion);
  const overhead=1-tack*tack;
  const reach=V(.37-.48*overhead,.55+.23*overhead-.21*tack*tack,tack*.49);
  if(pump){
    // Subtract the grip location and wrist offsets used by grip().
    pump.anchor.addScaledVector(axis,-spacing).addScaledVector(normal,.075)
      .addScaledVector(V().crossVectors(axis,normal),.03);
    reach.lerp(pump.anchor,weight);
  }
  const upright=blend((s.stand-.45)/.49);
  const beside=V(-.12,-.197-min(.45,s.keel||0),tack*(2.19+1.695*(size*cloth.spread-1)));
  if(s.rope){
    // Flag the wing overhead in the free hand, the other holds the
    // tow bar. On release lower the wing into the loaded position.
    const point=grip(rig,V(.03,.536,.34*tack),axis,normal,0,1,0,-sign(tack)||-1);
    wing.position.copy(point).addScaledVector(axis,-spacing);
  }else if(upright){
    reach.lerp(V(-.218,.536,.34*tack),held);
    reach.lerp(V(0,.014,0).addScaledVector(axis,-.57*size),feather);
    reach.y+=.32*sin(PI*feather);
    reach.x+=(s.rigShift||0)/rig.body.scale.x;
    // The base torso already has about .53 rad of yaw. Bring the
    // sternum and shoulder line around with the handles, then let the
    // free arm relax when flagging instead of twisting behind the back.
    const point=grip(rig,reach,axis,normal,spacing*(1-feather),swap,twist,0,change*hand,true);
    point.addScaledVector(axis,-.808*feather*size);
    wing.position.lerpVectors(beside,point,upright);
  }else wing.position.copy(beside);
  if(upright<1)wing.quaternion.slerp(new T.Quaternion(),1-upright);
  if(wing.parent!==group)group.add(wing);
  wing.visible=true;
  // Follow the tilted torso, including rider scale and the lean on a jibe.
  rig.chest.localToWorld(focus.set(0,.36,0));
  cloth.marks?.draw(s,wing,group.position,s.apparentVector,upright);
}

// Static studio pose using the live deck, livery, canopy and grip solver.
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
    print.dress(group.name);
    rig.deck.visible=rig.leash.visible=false;
    board.add(foil.board);
    body.position.y+=.022;
    const rear=limbs.find(l=>l.s<0);
    const cuff=rear.ankle.clone().lerp(rear.shin.position,.13);
    foil.fitLeash(board.worldToLocal(body.localToWorld(cuff)));
    if(!canopy)return;
    flyWing({t,stand:1,open:true,sheeting:.58,rearReach:.24,gap:.42,
      apparentVector:V(8,0,2),speed:0},rig,canopy,stance.tack,0,-1,0,canopy.resize(kit.wing));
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
      print.dress(rig.group.name);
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
      flyWing(s,rig,canopy,tack,s.flagFraction,hand,vane,canopy.resize(kit.wing));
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
