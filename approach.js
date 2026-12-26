// Incoming transects. These are *relative* corrections about the fitted
// central section, since the incident height, approach and peel already
// include the mean shoal. Never integrate the pre-existing focusing twice.
import {incidentCrest,swellCount} from './cross-swell.js';
import {applyCrest,applyRidge,ridgeMode} from './ridge.js';
import {breaks,waveSpeed} from './breaks.js';
import {beds} from './bathymetry.js';
import {wavenumber} from './shoaling.js';
import {wasm} from './native.js';
import {smooth} from './math.js';
const {PI,sqrt,sinh,max}=Math;
import {incidentPeriod as period} from './arrival.js';
const dx=3,first=-360,count=241;
const ref=new Set();
const mavericks=breaks.find(site=>site.id==='mavericks');
const canyon=new URLSearchParams(globalThis.location?.search).has('canyon');

// A weighted footprint removes grit, slots and relief too small for the
// long wave. Those features remain in the actual collision triangles.
function depth(profile,x,z,r){
  // Same support and second moment (r²/2 per axis) as the old
  // binomial stencil. Midpoints resolve narrow spurs between taps.
  let h=0;
  for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)h+=profile(x+.5*i*r,z+.5*j*r);
  return h/25;
}
function group(k,h,sigma){return .5*sigma/k*(1+2*k*h/sinh(2*k*h))}

export function approach(site,profile=beds[site.id].profile){
  const H=site.meters,w=site.width,omega=2*PI/period[site.id],c0=waveSpeed(site);
  const table=new Float64Array(count*3);
  // Pick a station ONCE on the incident ray at the nominal plunge line.
  // No moving observer, break clock, nearest-triangle depth or rider state.
  // Z is inertial. At vertical tangent the crest lags the trough by
  // pi * width * (1 - vertical). The other branch is a spilling peak.
  const base=w*(1+site.bank),vertical=base/(base+site.rz);
  const peel=(wasm.swell_front(site.index,12.5)-wasm.swell_front(site.index,7.5))/5;
  const approachLength=PI*w;
  const steps=16,dz=approachLength/steps;
  // The seabed datum is the trough. Half the nominal face height is
  // our mean level proxy. At Teahupoʻo the shelf offset is known.
  const datum=site.id==='teahupoo'?3:H*.5;
  const r=w*.5;
  for(let j=0;j<count;j++){
    const x=first+j*dx,active=1-smooth((Math.abs(x)-site.length)/w);
    if(!active){table[3*j+1]=1;continue}
    const z0=approachStation(site,x,vertical);
    let delay=0,gain=1,c=0;
    for(let i=0;i<=steps;i++){
      const z=z0-(steps-i)*dz;
      const h=depth(profile,x,z,r)+datum,hRef=depth(profile,0,z,r)+datum;
      // Booij effective depth h + H/2 for the phase of a large crest.
      // Apply only the differential delay. These short, independent rays
      // approximate a bent wavefront without solving ray convergence.
      const k=wavenumber(omega,h+.5*H),kRef=wavenumber(omega,hRef+.5*H);
      delay+=((i===0||i===steps) ? .5 : 1)*dz*(k-kRef)/omega;
      if(i===0||i===steps){
        // Linear incident energy flux, normalized to the same X=0 ray.
        const ratio=group(wavenumber(omega,hRef),hRef,omega)/group(wavenumber(omega,h),h,omega);
        gain*=i===0?1/sqrt(ratio):sqrt(ratio);
        c=omega/k;
      }
    }
    // In a translating chart z = c0 t - pi W(1 - roll L), L logistic.
    // At mid-fold its additional shore speed v is pi W roll * peel/(4 decay).
    // Its normal speed is (c0+v)/hypot(1,v/peel). Where the estimated
    // depth cannot carry this narrow fold, use a wider spatial transition.
    // This is a design scale for the incoming envelope. It never clamps
    // water, crest or rider speed. It ignores any caustic or reflected jet.
    let decay=site.fade||0;
    const v0=site.shoreward?0:PI*w*site.pocket*peel/(4*decay);
    if(!site.shoreward&&c>c0&&c<(c0+v0)/Math.hypot(1,v0/peel)){
      const v=(c*c-c0*c0)/(c0+c*sqrt(1+(c0*c0-c*c)/(peel*peel)));
      decay=max(decay,PI*w*site.pocket*peel/(4*v));
    }
    // No extrapolation of small-scale bank structure past the site.
    table[3*j]=delay*active;
    table[3*j+1]=1+(gain-1)*active;
    table[3*j+2]=(decay-(site.fade||0))*active;
  }
  return table;
}
function approachStation(site,x,vertical){
  return wasm.approach_station(site.index,x,waveSpeed(site),site.width,vertical,
    site.pocket,site.focus??0,site.fade??0);
}
// One active ocean per tab. Only a fresh launch can change it.
// Always start from the unmodified rays, including on return to stock.
let crestId=null;
export function selectedCrest(site){
  return site===mavericks?crestId:null;
}
export function selectCrest(site,id){
  if(site!==mavericks)return;
  if(id!==null&&(!Number.isInteger(id)||id<0||id>=swellCount))throw new RangeError('wave code');
  if(id===crestId)return;
  crestId=id;
  ref.delete(site);
}
export function prepareApproach(site){
  if(site.open||ref.has(site))return;
  // Set the offshore boundary before selecting the local shoaling stations.
  if(site.id==='nazare')wasm.canyon_incident(canyon?waveSpeed(site):0);
  const table=approach(site);
  if(site===mavericks){
    if(crestId!==null)applyCrest(table,first,dx,incidentCrest(crestId));
    else if(ridgeMode)applyRidge(table,first,dx,ridgeMode);
  }
  new Float64Array(wasm.memory.buffer,wasm.approach_ptr(site.index),table.length).set(table);
  if(site===mavericks)wasm.mavericks_incident(crestId!==null||!!ridgeMode);
  ref.add(site);
}
