// One-sided derivatives of the *actual* carrier. A curvature corner
// produces a normal load jump proportional to speed squared.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {surface,swell} from '../dynamics.js';
import {section} from '../shape.js';
const {PI}=Math;
function tangent(x,t,d){
  const h=.00006;
  const [c,p,q,r]=[0,1,2,3].map(i=>surface(x,PI+d*h*i,t));
  const aa=c.clone().multiplyScalar(2).addScaledVector(p,-5).addScaledVector(q,4).sub(r).multiplyScalar(1/(h*h));
  const a=c.clone().multiplyScalar(-3).addScaledVector(p,4).sub(q).multiplyScalar(d/(2*h));
  return {a,aa};
}
for(const site of breaks.filter(s=>!s.open&&!s.shoreward)){
  setBreak(site.index);
  let count=0,peak=0;
  for(let t=.75;t<=9.5;t+=.5)for(const offset of [-28,-18,-10,0,10,18,28]){
    const x=offset-swell(t,0).pocket;
    if(section(0,swell(t,x),true).edge<PI+.09)continue;
    const l=tangent(x,t,-1),r=tangent(x,t,1);
    count++;
    assert(l.a.distanceTo(r.a)<.001);
    peak=Math.max(peak,l.aa.distanceTo(r.aa));
    assert(peak<.001,site.id+' curvature jump '+peak);
  }
  console.log(site.id,count,peak);
  if(['wedge','mavericks','teahupoo'].includes(site.id))assert(count>0);
}
