// Sample fixed world stations for an entire set. No launch or rider fixtures.
// Keep game time and the independent moving chart origin separate.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section,backScale,runAt,profile,slopeAt} from '../shape.js';
import {plunge,contactEdge} from '../plunge.js';
const {PI,abs,max}=Math;
let count=0,worst=0,wet=0;
for(const b of breaks.filter(b=>!b.open)){
  setBreak(b.index);
  let front=0,projected=0,maxH=0,hit=0,release=0,arrivals=new Set();
  for(let k=-120;k<=360;k++){
    const t=k/10,wave=swell(t,0);
    const water=plunge(wave);
    if(water?.frame.incoming>0)hit ||= t;
    for(let u=-52;u<=b.length+40;u+=4){
      const r=section(u,wave,true);
      const message=b.id+' '+u+'m '+t+'s';
      assert(r.h>0&&r.width>0&&r.shape>=0&&r.shape<=1&&r.broken>=0&&r.broken<=1,message);
      const peak=profile(PI,r,wave,{},true);
      assert(abs(peak.y-2*r.h)<1e-8&&abs(peak.z-r.shift-r.rz+runAt(PI,r))<1e-8,message);
      assert(Number.isFinite(peak.y+peak.z+r.edge),message);
      count++;
      if(b.shoreward){
        assert(r.edge===PI&&backScale(r)>0&&!water,message);
        if(r.breaking>.5)arrivals.add(Math.sign(u));
      }
      if(t<0)assert(r.edge===PI&&!r.breaking,message);
      if(r.edge>PI+1e-6){
        assert(backScale(r)<0,message);
        const a=contactEdge(r,wave);
        assert(a>=PI&&a<=r.edge,message);
        const lip=profile(a,r,wave,{},true);
        assert(lip.z>peak.z&&lip.y<=peak.y,message);
        projected=Math.max(projected,lip.z-peak.z);
        release ||= t;
        if(a<r.edge){wet++;arrivals.add(u)}
      }
      if(u===0)maxH=max(maxH,2*r.h);
      if(t===-6&&u===-24)front=2*r.h;
      if(k%10||u%12)continue;
      const a=1.32,delta=1e-5;
      const p=profile(a-delta,r,wave,{},true),q=profile(a+delta,r,wave,{},true);
      const n=slopeAt(a,r);
      worst=max(worst,abs(n.sine*n.radius-(q.y-p.y)/(2*delta)),abs(n.cosine*n.radius-(p.z-q.z)/(2*delta)));
    }
  }
  // The outer flank should no longer begin fully formed next to a small swell.
  if(['mavericks','jaws'].includes(b.id))assert(front<2*section(0,swell(-6,0),true).h,b.id);
  if(b.shoreward)assert(arrivals.has(-1)&&arrivals.has(1)&&!hit,b.id);
  else assert(hit>release&&release>0&&arrivals.size>1,b.id);
  console.log(b.id,{maxH,release,hit,projected,stations:arrivals.size});
}
console.log({count,wet,worst});
assert(worst<1e-6);
