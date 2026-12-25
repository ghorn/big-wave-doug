// The smooth bed is the bottom boundary for orbital motion. Keep the
// 1-D propagation depth distinct and omit rocks from the wave model.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {seaHeight,primarySwell,presets,foilFlow} from '../conditions.js';
import {ridgeDepth,ridges,bayDepth,reefDepth} from '../open-depth.js';
import {beds} from '../bathymetry.js';
const {abs,max}=Math;
for(const id of ['third','hookipa','crissy','hookipa','third']){
  const site=breaks.find(s=>s.id===id);
  setBreak(site.index);
  const w=presets(site)[0].weather;
  if(id==='crissy'){
    assert(primarySwell(w,-2466,-1270).column>111);
    continue;
  }
  const base=id==='third'?bayDepth:reefDepth;
  const h=(x,z)=>base(z)+ridgeDepth(ridges[id],x,z);
  let count=0,gap=0,residual=0;
  for(let i=-20;i<=20;i++)for(let j=-20;j<=20;j++){
    const x=13*i,z=9*j,D=h(x,z),t=2.6,e=1e-4;
    const u={x:0,y:0,z:0};
    if(id==='third')assert(abs(D-beds[id].profile(x,z))<1e-9);
    const col=primarySwell(w,x,z).column;
    gap=max(gap,abs(col-D));
    foilFlow(x,z,t,w,col+seaHeight(x,z,t,w),u);
    const dx=(h(x+e,z)-h(x-e,z))/(2*e),dz=(h(x,z+e)-h(x,z-e))/(2*e);
    residual=max(residual,abs(u.y+dx*u.x+dz*u.z));
    count++;
  }
  console.log({id,count,gap,residual});
  assert(gap<1e-9&&residual<1e-6);
}
