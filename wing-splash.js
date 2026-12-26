// The nose and wingtip tubes can skip along the water well away from the
// board. Sample the work done *there* during each accepted simulation step.
// The spray is a visual proxy. The solver has already applied the drag.
import {Vector3} from './vendor/three.module.min.js';
import {airVelocity,seaHeight} from './conditions.js';
import {localAir,hasLocalWind} from './local-wind.js';
import {seededRandom} from './random.js';
import {simulationHz} from './clock.js';

export const dropLife=.73;
const perTick=5;
export const tipCapacity=perTick*Math.ceil(dropLife*simulationHz);

export function recordWingSplash(s,dt){
  const {wake,wingWater:wet,elapsed:t,weather}=s;
  if(s.forecast||!wake||!wet?.loss||dt<=0)return;
  // Stratified along the wet perimeter by dissipated energy. Saturate
  // particle count at large impacts. Density and ejection angles are art
  // parameters, not a second source of fluid mass or a rider impulse.
  const random=seededRandom(Math.round(t*1e6)^0x376ad92);
  const intensity=Math.min(perTick,Math.sqrt(wet.loss*dt)*1.8);
  const count=Math.floor(intensity+random());
  if(!count)return;
  const drops=[];
  const weight=({force,relative})=>Math.max(0,-force.dot(relative));
  let k=0,end=weight(wet.receipts[k]);
  const wind=new Vector3(),local=hasLocalWind(weather);
  if(!local)airVelocity(weather,wind);
  for(let j=0;j<count;j++){
    const pick=wet.loss/wet.scale*(j+random())/count;
    while(pick>end&&k+1<wet.receipts.length)end+=weight(wet.receipts[++k]);
    const {arm,force,velocity,relative}=wet.receipts[k];
    const x=s.position.x+arm.x,z=s.position.z+arm.z;
    const y=seaHeight(x,z,t,weather);
    const cross=force.clone().normalize().negate();
    const speed=cross.dot(relative);
    const flow=velocity.clone().sub(relative);
    if(local)localAir(weather,x,z,t,wind);
    const along=speed*(.16+.47*random()),side=speed*(random()-.5)*.66;
    const fine=random()<.32;
    drops.push({t,x,y:y+.02,z,windX:wind.x,windZ:wind.z,
      u:flow.x+along*cross.x-side*cross.z,v:flow.z+along*cross.z+side*cross.x,
      h:flow.y+speed*(.14+.36*random()),drag:fine?6+4*random():.8+2*random(),
      size:fine?29+23*random():8+16*random(),alpha:fine?.34:.95});
  }
  // Rewind checkpoints share completed releases. Never mutate their list.
  const prior=wake.tip??[];
  let first=0;
  while(first<prior.length&&t-prior[first].t>=dropLife)first++;
  wake.tip=prior.slice(first).concat(drops).slice(-tipCapacity);
}
