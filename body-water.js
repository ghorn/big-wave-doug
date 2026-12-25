// Segment model in the same inertial frame as wash() and the free board.
// Added mass, form drag and planing coefficients below are illustrative.
// The prescribed flow can exchange momentum with the body, but the splash
// does not feed back into the offshore wave.
import {Vector3} from './vendor/three.module.min.js';
import {immersed} from './wash.js';
import {smooth} from './shape.js';
import {g,density} from './draft.js';

const V=()=>new Vector3();
const {min,max,sqrt,exp}=Math;

/**
 * @param {(point: Vector3, normal: Vector3, flow: Vector3, relative: Vector3,
 *           impulse: number, radius: number) => void} [emit]
 */
export function bodyWater(doll,emit=()=>{}){
  const {hip,skull,ribs,particles,chains}=doll;
  // Preserve the fitted silhouette's absolute drag and newly entrained
  // mass at equal geometry. Clear-water flotation still follows mass.
  const geometryScale=(doll.nominalMass??doll.mass)/doll.mass;
  const trunk=V(),u=V(),before=V(),surface=V(),tangent=V();
  const axes=particles.map(()=>trunk);
  for(const {mid,end} of chains)axes[mid.id]=axes[end.id]=V();
  let total=0,entry=null,skips=0,skim=false,flight=0,approach=0,separating=0;
  let wet=0,lift=0,age=0;
  let line=0,folded=false,clear=false,hand=Infinity,foot=Infinity,head=Infinity;
  const entryHip=V();
  let pendingEntry=null,pendingSubmerged=false,legFolded=false,tipBelowHip=false;
  const tips=particles.map(()=>0);
  for(const c of chains)tips[c.end.id]=c.leg?-1:1;
  // Move a small part of the displaced volume from the shins
  // and feet to the upper trunk. Fully immersed in clear water,
  // total Archimedes force stays identical in every pose.
  // The 0.6% transfer approximates a half-centimetre offset between
  // mass and buoyancy in a long reach. Common placeholder across rigs.
  const transfer=.006*doll.mass;
  const volume=particles.map(()=>1.035);
  volume[ribs.id]+=transfer/ribs.mass;
  for(const {end,mid,leg} of chains)if(leg){
    const delta=.5*transfer/(mid.mass+end.mass);
    volume[mid.id]-=delta;
    volume[end.id]-=delta;
  }
  const offset=V(),glide=V(),axialFlow=V();
  const palms=V();
  let liftFactor=0;
  function prepare(control=1){
    // Read a single pose before the solver advances any particle.
    trunk.subVectors(skull.p,hip.p).normalize();
    line=doll.lost.length?0:1;
    if(!entry){
      entryHip.copy(hip.p);
      legFolded=false;
      tipBelowHip=false;
    }
    for(const {root,end,mid,loose,leg} of chains){
      if(!entry&&leg&&!legFolded)
        legFolded=offset.subVectors(mid.p,root.p).normalize().dot(trunk)>-.58;
      if(loose)axes[root.id]=axes[mid.id];
      axes[mid.id].subVectors(end.p,root.p).normalize();
      // Projected reach on both sides. A folded leg or trailing arm
      // breaks the low-area outline, even at the same speed and pitch.
      const span=offset.subVectors(end.p,leg?hip.p:skull.p).dot(trunk)/doll.scale;
      line=min(line,leg?smooth((-span-.27)/.42):smooth((span-.03)/.20));
    }
    // When the diver is still gliding with a reach, extend wrists so
    // incident flow loads the palms. Resolve the preferred direction of
    // pitch into the plane orthogonal to the reach. No heading impulse.
    liftFactor=0;
    if(wet>.8&&line>0&&control>0){
      const rise=palms.set(0,1,0).addScaledVector(trunk,-trunk.y).length();
      const authority=control*line*smooth((wet-.8)*5)*smooth(rise/.25);
      const angle=15*Math.PI/180*authority;
      palms.normalize().multiplyScalar(Math.cos(angle)).addScaledVector(trunk,-Math.sin(angle));
      liftFactor=.5*density*Math.PI*(.07*doll.scale)**2*authority;
    }
    total=0;lift=0;
  }
  function load(a,w,dt){
    const {normal:n,velocity:flow}=w, axis=axes[a.id], r=a.radius;
    const prev=a.wet,foam=min(1,max(0,w.foam)),f=a.wet=immersed(w.depth,r)*(w.liquid??1);
    const mixture=w.mixture;
    const impactDensity=mixture??(1-.58*foam);
    const buoyancyDensity=mixture??(1-.28*foam);
    const dragDensity=mixture??(1-.55*foam);
    total+=a.mass*f;
    a.v.y+=dt*g*(f*((volume[a.id]??1.035)+(a.wingLift||0))*buoyancyDensity-1);
    a.slam=(a.slam||0)*exp(-dt/.07);
    before.subVectors(a.v,flow);
    const vn=before.dot(n),flat=1-axis.dot(n)**2;
    axialFlow.subVectors(doll.velocity,flow);
    const forward=trunk.dot(axialFlow);
    const aligned=line*smooth((forward/max(.01,axialFlow.length())-.78)/.18)
      *smooth((-trunk.dot(n)-.08)/.26+min(1,wet));
    // Record contact order after separation, not an ankle that was
    // already in the wash at takeoff. No label changes a force or pose.
    if(clear&&f>.04&&vn<0&&!entry){
      if(a===skull)head=min(head,age);
      if(tips[a.id]===1)hand=min(hand,age);
      if(tips[a.id]===-1)foot=min(foot,age);
      if(legFolded&&tips[a.id]&&tangent.subVectors(entryHip,a.p).dot(n)>.24*doll.scale)
        tipBelowHip=true;
    }
    if(a===ribs){
      approach=-vn;
      if(!entry&&f>.04){
        const speed=before.length();
        pendingEntry={age,speed,normal:max(0,-vn),leading:trunk.dot(before)/max(.001,speed),nose:-trunk.dot(n)};
        pendingSubmerged=age===0&&f>.5;
      }
    }
    if(!f)return;
    u.copy(before);
    // Momentum given to newly entrained water. A transverse segment
    // displaces more water on entry than the same segment end-on.
    const added=.72*geometryScale*max(0,f-prev)*(.16+.84*flat)*impactDensity;
    const entrainment=vn<0&&added>0?-vn*added/(1+added):0;
    if(entrainment){
      u.addScaledVector(n,entrainment);
      a.slam=max(a.slam,-vn*sqrt(max(0,flat))*(mixture??(1-.42*foam))*(1-aligned));
    }
    // Equivalent wetted cylinders. Projected area / displaced volume
    // is 2/(pi*r). Integrate quadratic drag implicitly on each axis.
    const k=geometryScale*dragDensity/(Math.PI*r),axial=u.dot(axis);
    u.addScaledVector(axis,-axial);
    u.multiplyScalar(1/(1+dt*f*k*(.38+u.length())));
    u.addScaledVector(axis,axial/(1+dt*f*k*.105*(.38+Math.abs(axial))));
    // Near the interface, a glancing body deflects water downwards.
    // Rotate relative momentum toward the surface normal. Lift alone
    // does no work, but the inclined patch and thrown spray cost speed.
    const speed=u.length(),normal=u.dot(n);
    tangent.copy(u).addScaledVector(n,-normal);
    const along=tangent.length();
    if(along>1e-6&&f<1){
      const wetBand=4*f*(1-f),exit=1/(1+8*max(0,normal)/along);
      const incidence=along*along/(speed*speed);
      const turn=min(Math.atan2(along,normal),dt*.53*k*speed*wetBand*flat*incidence*exit*(mixture===undefined?1-foam:1));
      const out=normal*Math.cos(turn)+along*Math.sin(turn);
      const deflection=out-normal;
      lift+=a.mass*deflection;
      // Pressure drag from slope + incidence, with a small wake loss
      // even at grazing angles. Limit by available momentum.
      const loss=deflection*(.12+Math.abs(axis.dot(n))+max(0,-normal)/speed);
      u.copy(tangent).multiplyScalar((along*Math.cos(turn)-normal*Math.sin(turn))/along)
        .addScaledVector(n,out).multiplyScalar(speed/(speed+loss));
    }
    if(aligned>0){
      // When the arms, head, trunk and legs trail in one wake, loading
      // every sphere as a separate planing surface kicks the arms back
      // and can flip the rider. Use a long submerged body instead.
      // The axial resistance is skin/form drag, crossflow is much
      // stronger. Motion around the mass centre entrains surrounding
      // water. Coefficients and effective radius are estimates.
      const drag=geometryScale*dt*f*dragDensity/(Math.PI*.16*doll.scale);
      glide.copy(axialFlow).addScaledVector(trunk,-forward);
      glide.multiplyScalar(1/(1+drag*(.38+glide.length())))
        .addScaledVector(trunk,forward/(1+drag*.105*(.38+forward)));
      // Preserve internal rotation, buoyancy and entry impulse. The
      // whole-body flow and the residual need separate scratch vectors.
      offset.copy(before).sub(axialFlow).addScaledVector(n,entrainment);
      glide.addScaledVector(offset,1/(1+drag*(forward+offset.length())));
      u.lerp(glide.clampLength(0,before.length()),aligned);
    }
    // A palm can be pitched for glide or swept for pressure. Sample
    // actual local hand velocity once. Both loads do nonpositive work
    // in the local water frame. Wrist angle and area are estimates.
    if(liftFactor>0&&tips[a.id]===1&&!a.palm){
      const rate=dt*liftFactor*aligned*f*dragDensity*u.length()/a.mass;
      u.addScaledVector(palms,-u.dot(palms)*rate/(1+rate));
    }
    if(a.palm){
      // Additional normal pressure on a broadside hand. Use its sampled
      // disc as a projected-area estimate. The spherical limb drag
      // already accounts for the feathered hand; add only the difference.
      // Implicit quadratic drag cannot reverse the relative component.
      const vn=u.dot(a.palm),projected=Math.PI*r*r*a.palmFraction;
      const drag=.5*density*projected*f*dragDensity*Math.abs(vn)*dt/a.mass;
      u.addScaledVector(a.palm,-vn*drag/(1+drag));
    }
    if(f>prev&&w.depth<=r){
      surface.copy(a.p).addScaledVector(n,w.depth);
      emit(surface,n,flow,before,a.mass*before.distanceTo(u),r);
    }
    a.v.copy(flow).add(u);
  }
  function finish(dt){
    if(!entry){
      // All particles have sampled the same pre-step pose by this point.
      // A same-tick leading contact remains a tie regardless of point order.
      if(tipBelowHip&&Math.abs(hand-foot)<=.08&&hip.wet<.04)folded=true;
      if(pendingEntry){
        const {nose,leading,age}=pendingEntry;
        const reach=min(hand,head);
        let kind=Math.abs(nose)<.5?'flat':'side';
        if(pendingSubmerged)kind='submerged';
        else if(approach<=0)kind='wash';
        else if(folded)kind='pike';
        else if((foot<reach&&foot<age-.025)||(nose<-.48&&leading<-.3&&reach===Infinity))kind='feet';
        else if(leading>.68&&(nose>.28||nose>0&&reach<age-.025&&reach<foot))kind='dive';
        entry={...pendingEntry,kind,
          hand:Number.isFinite(hand)?hand:null,head:Number.isFinite(head)?head:null,
          foot:Number.isFinite(foot)?foot:null};
        pendingEntry=null;
      }
    }
    age+=dt;
    wet=total/doll.mass;
    if(!entry&&particles.every(a=>a.wet<=.04))clear=true;
    // Observe a loaded skim followed by a genuine dry, outward arc.
    // No state here changes the velocity or requests a bounce.
    if(wet>.55||doll.impact>0)skim=false;
    else if(lift>0&&approach>0)skim=true;
    if(wet>0){flight=0;separating=0}
    else if(skim){
      flight+=dt;
      separating=max(separating,-approach);
      if(flight+1e-9>=.05&&separating>0){skips++;skim=false}
    }
  }
  return {prepare,load,finish,get wet(){return wet},get entry(){return entry},get skips(){return skips}};
}
