export const jetTrial=new URLSearchParams(globalThis.location?.search).get('jetFeedback')==='1';
// Material-coordinate jet reaction, in world along-crest metres and seconds
// since the release clock's epoch. Cells contain perturbation momentum only.
export const defaultCells={width:.10,release:.012,capacity:512,lifetime:4,shiftX:0,shiftT:0};
const zero=()=>[0,0,0];
const add=(v,x,y,z)=>{v[0]+=x;v[1]+=y;v[2]+=z;};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const {floor,min,max}=Math;

// The CDF of the line projection of a uniform sphere (or ellipsoid).
// Evaluate exact cell integrals so a shifted grid still covers the same
// finite footprint. Truncate to the available sheet before normalizing.
function cdf(x){
  const u=max(0,min(1,.5+.5*x));
  return u*u*(3-2*u);
}
function axis(center,radius,spacing,offset,lower=-Infinity,upper=Infinity){
  const left=max(center-radius,lower),right=min(center+radius,upper);
  if(!(right>left))return [];
  const cdfAt=x=>cdf((x-center)/radius);
  const normal=cdfAt(right)-cdfAt(left),bins=[];
  for(let id=floor((left-offset)/spacing);id*spacing+offset<right;id++){
    const a=id*spacing+offset,b=a+spacing;
    const weight=(cdfAt(min(b,right))-cdfAt(max(a,left)))/normal;
    if(weight>0)bins.push({id,weight});
  }
  return bins;
}

// The release direction is the label-spacing tangent, not stream velocity.
// The first three dimensions are the ellipsoid's physical semi-axes.
export function footprint(parcel,radius,deck=null){
  const spacing=Math.hypot(parcel.vy,parcel.stretch);
  if(!deck)return {u:radius,release:radius/spacing};
  const {nose,across,normal,halfLength,halfBeam}=deck;
  const y=parcel.vy/spacing,z=parcel.stretch/spacing;
  const extent=(a,b,c)=>Math.hypot(halfLength*a,halfBeam*b,radius*c);
  return {u:extent(nose.x,across.x,normal.x),
    release:extent(nose.y*y+nose.z*z,across.y*y+across.z*z,normal.y*y+normal.z*z)/spacing};
}

// The longest affected detached drop lives under 0.91 s. Keep a little
// over one second of cumulative velocity at 120 Hz for causal launches.
export const visualBins=128;
const visualHz=120;
function visualHistory(cell,p,tick) {
  const prior=cell.history??[];
  const end=prior.at(-1)?.[0]===tick?prior.length-1:prior.length;
  const start=Math.max(0,end+1-visualBins);
  return [...prior.slice(start,end),[tick,p[0]/cell.m,p[1]/cell.m,p[2]/cell.m]];
}

export function jetPatch(prior,now,config=defaultCells,series=0,epoch=0,visual=false){
  const {width,release,shiftX=0,shiftT=0}=config;
  const staged=new Map();
  function stencil(u,t,flux,support){
    const along=axis(u,support.u,width,shiftX);
    const age=axis(t,support.release,release,shiftT,support.first,support.last);
    const weights=[],velocity=zero();
    let inverseMass=0;
    for(const {id:a,weight:f} of along)for(const {id:b,weight:g} of age){
      const id=series+':'+a+':'+b,w=f*g;
      let cell=staged.get(id);
      if(!cell){
        const old=prior?.cells.get(id);
        const m=flux*width*release;
        cell=old&&now-old.label<=config.lifetime
          ?old:{m,p:zero(),label:epoch+shiftT+(b+.5)*release,a,b,series};
        staged.set(id,cell);
      }
      const inv=w/cell.m;
      inverseMass+=w*inv;
      add(velocity,inv*cell.p[0],inv*cell.p[1],inv*cell.p[2]);
      weights.push({cell,id,w});
    }
    return {weights,velocity,inverseMass};
  }
  function commit(patches,gain){
    const cells=new Map(prior?.cells);
    const changes=new Map();
    const impulse=zero(),reaction=zero(),exported=prior?.exported.slice()??zero();
    // Remove expired cells before adding a new impulse to the same key.
    for(const [id,cell] of cells){
      if(now-cell.label>config.lifetime){
        add(exported,...cell.p);
        cells.delete(id);
      }
    }
    let ambientWork=0,perturbationWork=0;
    for(const {stencil:{weights},rate,relative,ambient} of patches){
      const j=relative.map(v=>v*rate*gain);
      if(!j.some(Boolean))continue;
      add(impulse,...j);
      ambientWork-=dot(j,ambient);
      for(const {id,w,cell} of weights){
        let p=changes.get(id);
        if(!p){
          p=cell.p.slice();
          changes.set(id,p);
        }
        add(p,-w*j[0],-w*j[1],-w*j[2]);
        add(reaction,-w*j[0],-w*j[1],-w*j[2]);
      }
    }
    const tick=Math.ceil((now-epoch)*visualHz-1e-9)/visualHz;
    for(const [id,p] of changes){
      const cell=staged.get(id);
      perturbationWork+=(dot(p,p)-dot(cell.p,cell.p))/(2*cell.m);
      // Reinsertion keeps the map ordered by last nonzero impulse.
      cells.delete(id);
      cells.set(id,visual?{...cell,p,history:visualHistory(cell,p,tick)}:{...cell,p});
    }
    for(const [id,cell] of cells){
      if(cells.size<=config.capacity)break;
      add(exported,...cell.p);
      cells.delete(id);
    }
    const riderTotal=prior?.riderTotal.slice()??zero();
    const ambientTotal=(prior?.ambientTotal??0)+ambientWork;
    const perturbationTotal=(prior?.perturbationTotal??0)+perturbationWork;
    add(riderTotal,...impulse);
    return {cells,exported,impulse,reaction,riderTotal,ambientWork,perturbationWork,ambientTotal,perturbationTotal};
  }
  return {stencil,commit};
}

// The set switches the local release clock at a chart handoff. Retire old
// momentum without exposing it to the next release or editing a saved state.
export function retireJet(prior){
  const exported=prior.exported.slice();
  for(const {p} of prior.cells.values())add(exported,...p);
  return {...prior,cells:new Map(),exported,impulse:zero(),reaction:zero(),
    riderWork:0,ambientWork:0,perturbationWork:0};
}
