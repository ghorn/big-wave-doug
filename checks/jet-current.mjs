// A point on the surface is independent of the board. Hull pressure,
// contact availability and the finite-footprint eddy filter may differ.
import assert from 'node:assert/strict';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {swell} from '../swell.js';
import {section,jetRun,jetPacket,runAt,rootBend} from '../shape.js';
import {rearPoint,rearA} from '../rear.js';
import {frame,sampleWater} from '../dynamics.js';
import {contactEdge} from '../plunge.js';
const {PI,abs,max}=Math;
let filtered=0,world=0,normal=0,tangent=0,independence=0,front=0,free=0,back=0;
for(const site of breaks.filter(b=>!b.open)){
  setBreak(site.index);
  const start=free;
  for(let t=4;t<21;t+=2)for(let d=-12;d<=12;d+=3){
    const x=d-swell(t,0).pocket,w=swell(t,x),r=section(0,w,true);
    function check(a,rear){
      const q={x,a,t,vx:0,va:0},f=frame(q,rear?rearPoint:undefined);
      const read=(length,point)=>sampleWater({backside:rear,board:{length,kg:60+length*8},shoreward:!!site.shoreward,foam:0},q,f,undefined,point);
      const u=read(1.4,true),v=read(3.8,true);
      independence=max(independence,u.water.distanceTo(v.water));
      assert.equal(u.contact,v.contact);
      const h=read(2.3,false);
      if(!rear&&h.water.distanceTo(u.water)>1e-5)filtered++;
      if(rear)world=max(world,h.water.distanceTo(u.water));
      normal=max(normal,abs(f.n.dot(u.water)-f.n.dot(f.T)));
      return {f,w:u.water};
    }
    for(const a of [.85,1.83,2.52,3.03]){
      check(a,false);front++;
    }
    if(site.shoreward)continue;
    const edge=contactEdge(r,w)-PI;
    for(const c of [-1,0,edge/3,edge*.8]){
      const z=waveSpeed()*t-runAt(PI,r)+(c<0?c:jetRun(r,c));
      const b=check(rearA(z,t),true);
      back++;
      if(c<=rootBend)continue;
      const p=jetPacket(r,c),e=b.f.up;
      // Exterior of the jet. Use the independently known material
      // label, rather than inverting the sampled position again.
      tangent=max(tangent,abs(b.w.dot(e)-((waveSpeed()+p.speed)*e.z+p.vy*e.y)));
      free++;
    }
  }
  if(!site.shoreward)assert(free>start,site.id);
}
console.log({front,back,free,filtered,independence,normal,world,tangent});
assert(filtered>0);
assert.equal(independence,0);
assert.equal(world,0);
assert(normal<1e-9);
assert(tangent<1e-5);
