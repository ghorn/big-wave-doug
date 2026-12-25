// Independent incoming rays should agree on any alongshore-invariant bed.
import assert from 'node:assert/strict';
import {breaks, setBreak} from '../breaks.js';
import {approach} from '../approach.js';
import {section} from '../shape.js';
import {swell} from '../swell.js';

for (const site of breaks.filter(b=>!b.open)){
  setBreak(site.index);
  for(const [profile,sign] of [[(x,z)=>12-4*Math.tanh(z/20),0],[(x,z)=>10-4*Math.tanh(x/10),1],[(x,z)=>10+4*Math.tanh(x/10),-1]]){
    const map=approach(site,profile);
    for(let i=0;i<map.length;i+=3){
      const x=i-360;
      assert(Number.isFinite(map[i])&&Number.isFinite(map[i+1])&&map[i+1]>0&&Number.isFinite(map[i+2])&&map[i+2]>=0,site.id);
      if(!sign||x===0||Math.abs(x)>=site.length+site.width){
        assert.equal(Math.abs(map[i]),0);
        assert(Math.abs(map[i+1]-1)<1e-12);
      }else if(Math.abs(x)<site.length)assert.equal(Math.sign(map[i]),Math.sign(x)*sign);
    }
  }
  for(const x of [-357,356.99999999999994,357])assert(Number.isFinite(section(x,swell(5,0),true).h));
  console.log(site.id,'ray symmetry, phase sign, gain and bounds OK');
}

// The unforced reference should put the approach ray at the local
// onset of the spill or at the nominal first vertical tangent.
const {wasm}=await import('../native.js');
const {waveSpeed}=await import('../breaks.js');
for(const site of breaks.filter(s=>!s.open)){
  setBreak(site.index);
  const w=site.width,c=waveSpeed(site),base=w*(1+site.bank);
  const v=base/(base+site.rz);
  const station=x=>wasm.approach_station(site.index,x,c,w,v,site.pocket,site.focus??0,site.fade??0);
  if(site.shoreward){
    for(const x of [-60,-30,0,30,60]){
      let a=0,b=22;
      for(let i=0;i<22;i++){
        const m=(a+b)*.5;
        if(section(x,swell(m,0),true).spillAge<0)a=m;else b=m;
      }
      const r=section(x,swell(b,0),true);
      // The actual spill is delayed by the bed. Stay within one bank cell.
      assert(Math.abs(c*b-Math.PI*r.width*(1-r.shape)-station(x))<3);
    }
  }else{
    for(let x=0;x<=site.length;x+=3){
      const t=(station(x)+Math.PI*w*(1-v))/c;
      const d=x+10-wasm.swell_front(site.index,t);
      const focus=site.focus+(site.id==='jaws'?6:0);
      const roll=site.pocket*wasm.swell_roll(site.index,t)/(1+Math.exp((d-focus)/site.fade));
      assert(Math.abs(roll-v)<.00002,site.id+' '+x);
    }
  }
}
console.log('Nominal fold and two-way spill alignment OK');
