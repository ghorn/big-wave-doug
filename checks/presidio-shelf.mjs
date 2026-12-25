// The surveyed shoreward control points are distinct from the deep gate.
// Compare smoothed orbital geometry with the shared collision profile.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {beds,bedHeight} from '../bathymetry.js';
import {gateDepth,presidioShelf} from '../open-depth.js';
import {foilFlow,primarySwell,presets,seaHeight} from '../conditions.js';
import {crissyLaunch,project} from '../strait.js';

const site=breaks.find(b=>b.id==='crissy');
setBreak(site.index);
const weather=presets(site)[0].weather;
const [cx,cz,slope,innerX,outerX,innerZ,outerZ]=presidioShelf;
const near=(a,b,e=1e-9)=>assert(Math.abs(a-b)<=e,[a,b,e].join(' '));
let residual=0,minDepth=Infinity;
function sample(x,z){
  const depth=gateDepth(x,z),e=.02,t=1.2;
  near(primarySwell(weather,x,z).column,depth);
  // Collision retains the pre-existing small decorative seabed relief.
  near(-bedHeight(beds.crissy,x,z),depth,.65);
  const h=depth+seaHeight(x,z,t,weather);
  assert(h>0);
  const hx=(gateDepth(x+e,z)-gateDepth(x-e,z))/(2*e);
  const hz=(gateDepth(x,z+e)-gateDepth(x,z-e))/(2*e);
  const relative={x:0,y:0,z:0};
  foilFlow(x,z,t,weather,h,relative);
  residual=Math.max(residual,Math.abs(relative.y+hx*relative.x+hz*relative.z));
  minDepth=Math.min(minDepth,depth);
  return depth;
}
// Published depths are 4.4–4.9 m across the two sites. Use a broad
// neighborhood because deployment tides and survey datum are unspecified.
for(const point of [project(37.8085,-122.4679),project(37.807,-122.4507)]){
  const d=sample(...point);
  assert(d>=3 && d<=7);
}
for(const point of [[-2466,-1270],crissyLaunch]) assert(sample(...point)>100);
near(sample(-2466,-1270),113,.2);
// Sample either side of both flat/taper and taper/ambient joins. At
// these offsets a discontinuity would appear in the spatial derivative.
for(const sign of [-1,1])for(const edge of [innerX,outerX,innerZ,outerZ]){
  const cross=edge===innerZ||edge===outerZ;
  const fn=delta=>{
    const u=cross?0:sign*edge+delta;
    const v=cross?sign*edge+delta:0;
    return sample(cx+u,cz+slope*u+v);
  };
  const h0=fn(0),h1=fn(.05),h2=fn(-.05);
  near((h1-h0)/.05,(h0-h2)/.05,1e-5);
}
assert(residual<1e-6);
console.log({minDepth,residual});
