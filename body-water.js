// Segment model in the same inertial frame as wash() and the free board.
// Added mass, form drag and planing coefficients below are illustrative.
// The prescribed flow can exchange momentum with the body, but the splash
// does not feed back into the offshore wave.
import {Vector3} from './vendor/three.module.min.js';
import {immersed} from './wash.js';
import {g} from './draft.js';

const V=()=>new Vector3();
const {min,max,sqrt,exp}=Math;

/**
 * @param {(point: Vector3, normal: Vector3, flow: Vector3, relative: Vector3,
 *           impulse: number, radius: number) => void} [emit]
 */
export function bodyWater(doll,emit=()=>{}){
  const {hip,skull,ribs,particles,chains}=doll;
  const trunk=V(),u=V(),before=V(),surface=V(),tangent=V();
  const axes=particles.map(()=>trunk);
  for(const {mid,end} of chains)axes[mid.id]=axes[end.id]=V();
  let total=0,entry=null,skips=0,skim=false,flight=0,approach=0,separating=0;
  let wet=0,lift=0,age=0;
  function prepare(){
    // Read a single pose before the solver advances any particle.
    trunk.subVectors(skull.p,hip.p).normalize();
    for(const {root,end,mid,loose} of chains){
      if(loose)axes[root.id]=axes[mid.id];
      axes[mid.id].subVectors(end.p,root.p).normalize();
    }
    total=0;lift=0;
  }
  function load(a,w,dt){
    const {normal:n,velocity:flow}=w, axis=axes[a.id], r=a.radius;
    const prev=a.wet,foam=min(1,max(0,w.foam)),f=a.wet=immersed(w.depth,r);
    total+=a.mass*f;
    a.v.y+=dt*g*(f*(1.035+(a.wingLift||0))*(1-.28*foam)-1);
    a.slam=(a.slam||0)*exp(-dt/.07);
    before.subVectors(a.v,flow);
    const vn=before.dot(n),flat=1-axis.dot(n)**2;
    if(a===ribs){
      approach=-vn;
      if(!entry&&f>.04){
        const leading=trunk.dot(before)/max(.001,before.length());
        const nose=-trunk.dot(n);
        entry={age,speed:before.length(),normal:max(0,-vn),leading,nose,
          kind:age===0&&f>.5?'submerged':vn>=0?'wash':
            nose>.28&&leading>.68?'dive':nose<-.48&&leading<-.3?'feet':
            Math.abs(nose)<.5?'flat':'side'};
      }
    }
    if(!f)return;
    u.copy(before);
    // Momentum given to newly entrained water. A transverse segment
    // displaces more water on entry than the same segment end-on.
    const added=.72*max(0,f-prev)*(.16+.84*flat)*(1-.58*foam);
    if(vn<0&&added>0){
      u.addScaledVector(n,-vn*added/(1+added));
      a.slam=max(a.slam,-vn*sqrt(max(0,flat))*(1-.42*foam));
    }
    // Equivalent wetted cylinders. Projected area / displaced volume
    // is 2/(pi*r). Integrate quadratic drag implicitly on each axis.
    const k=(1-.55*foam)/(Math.PI*r),axial=u.dot(axis);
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
      const turn=min(Math.atan2(along,normal),dt*.53*k*speed*wetBand*flat*incidence*exit*(1-foam));
      const out=normal*Math.cos(turn)+along*Math.sin(turn);
      const deflection=out-normal;
      lift+=a.mass*deflection;
      // Pressure drag from slope + incidence, with a small wake loss
      // even at grazing angles. Limit by available momentum.
      const loss=deflection*(.12+Math.abs(axis.dot(n))+max(0,-normal)/speed);
      u.copy(tangent).multiplyScalar((along*Math.cos(turn)-normal*Math.sin(turn))/along)
        .addScaledVector(n,out).multiplyScalar(speed/(speed+loss));
    }
    if(f>prev&&w.depth<=r){
      surface.copy(a.p).addScaledVector(n,w.depth);
      emit(surface,n,flow,before,a.mass*before.distanceTo(u),r);
    }
    a.v.copy(flow).add(u);
  }
  function finish(dt){
    age+=dt;
    wet=total/doll.mass;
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
