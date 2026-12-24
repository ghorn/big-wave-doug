// Offshore water on the far side of a curling crest. Use the rendered
// outer shoulder's Gaussian roll-off. The horizontal coordinate is fixed
// relative to the moving trough, so an advancing lip cannot drag a board
// through space. a is a chart coordinate here, not the curl angle.
import {Vector3} from './vendor/three.module.min.js';
import {wasm} from './native.js';
import {waveSpeed} from './breaks.js';
import {section,runAt,smooth,jetSlope} from './shape.js';
import {swell} from './swell.js';
const {PI,sin,exp,max,min,sqrt}=Math;
export const rearScale=10;
export const rearA=(z,t)=>PI+(waveSpeed()*t-z)/rearScale;
export const reach=(r,z)=>-runAt(PI,r)-z;
export function rearHeight(r,z){
  const d=reach(r,z);
  const scale=sqrt((r.h+2)/8);
  // The far shoulder has inertia. Following the rapidly pitching
  // tip here creates a spurious spike in the normal acceleration.
  const mass=smooth((r.shape-.41)/.31);
  const cap=mass*scale*(.41+(.64+.64*r.slab)*r.breaking);
  // Travel on the exposed top of the jet. Never continue a flat
  // crown shoreward across the barrel. The chart ends at the nose.
  if(d<0){
    const c=-d/jetSlope(r);
    return r.h*(2-.58*c*c)+cap/(1+1.6*c*c);
  }
  if(r.datum>0)return wasm.reef_bench(d,r.u,r.h,cap,r.datum);
  const width=19;
  return r.datum+(2*r.h+cap-r.datum)*exp(-((d/(width*scale))**2));
}
export function rearChop(x,z,t){
  return .073*sin(.7*x-1.2*z+t*2.13)+.055*sin(2.4*x+1.94*z+t*3.73)
    +.032*sin(3.2*x-.72*z-t*2.6);
}
const rearProbe={};
export function rearPoint(x,a,t){
  const r=section(0,swell(t,x),true,false,rearProbe),z=(PI-a)*rearScale;
  return new Vector3(x,rearHeight(r,z),waveSpeed()*t+z);
}
