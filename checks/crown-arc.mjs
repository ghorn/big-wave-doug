// Verify the local bend from the supported shoulder into the free jet.
// Compare derivatives at fixed phase, not accelerations inferred from
// moving to a different section of a different wave.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section,jetPacket,jetRun,jetTime,rootSpeed,rootHeight} from '../shape.js';
import {jetStrip,bendSection,slices} from '../lip.js';
const {PI,min,max,hypot,abs}=Math;
let before=0,after=0,increases=0,maxWet=0,highest=0,worst={},maxExtra=0;
let n=0,bent=0,maxRise=0,minCos=1,minStretch=1,highestFill=0,maxSpeedError=0,maxNormal=0,volumeError=0;
for(const b of breaks.filter(b=>!b.open)){
  setBreak(b.index);
  for(const t of [-1,.5,2.65,4.74,6,7.92,10.55,14,17,20]){
    const wave=swell(t,0);
    for(let i=-24;i<36;i++){
      const r=section(-wave.pocket+i*.75,wave,true);
      const peak=rootHeight(PI,r);
      if(r.spillAge!=null)assert.equal(peak,0);
      assert(peak>=0&&peak<=1.3*(PI-2.5));
      if(r.edge<=PI+.02||!r.breaking)continue;
      const row=jetStrip(r,r.edge);
      assert(abs(row[0]-peak)<1e-12);
      for(let j=0;j<=slices;j++){
        const k=8*j,c=(r.edge-PI)*j/slices,a=PI+c,eps=1e-6;
        const pkt=jetPacket(r,c),d=rootHeight(a,r),tau=jetTime(r);
        const bend=bendSection(r,c,pkt,row[k+6],row[k+7]);
        const height=u=>rootHeight(PI+u,r)-.58*r.h*u*u;
        const dy=(height(c+eps)-height(c-eps))/(2*eps*tau);
        const dz=(jetRun(r,c+eps)-jetRun(r,c-eps))/(2*eps*tau);
        assert(abs(height(c)-row[k])<1e-9);
        assert(abs(pkt.vy-row[k+2])<1e-9);
        maxRise=max(maxRise,d);
        const projection=(row[k+6]+bend.shear*row[k+7])*bend.ny+row[k+7]*bend.nz;
        minCos=min(minCos,projection);
        assert(abs(projection*bend.stretch-1)<1e-12);
        minStretch=min(minStretch,bend.stretch);
        maxSpeedError=max(maxSpeedError,abs(dy-pkt.vy-bend.dv));
        maxNormal=max(maxNormal,abs(dy*bend.ny+dz*bend.nz));
        // Reference packet depth uses a 1 m/s floor at low speed.
        const reference=pkt.liquid*hypot(pkt.stretch,pkt.vy);
        const folded=pkt.liquid/bend.stretch*hypot(pkt.stretch,pkt.vy+bend.dv);
        volumeError=max(volumeError,abs(folded-reference));
        if(row[k+5]>0)highestFill=max(highestFill,pkt.liquid/(row[k+5]*bend.stretch*projection));
        const wet=pkt.liquid,depth=row[k+5];
        if(depth>0&&wet>0){
          highest=max(highest,wet/depth);
          const old=max(0,wet-depth),now=max(0,wet-depth*bend.stretch*projection);
          if(old>1e-10)before++;
          if(now>1e-10)after++;
          if(now>old+1e-9)increases++;
          maxWet=max(maxWet,wet);
          if(now-old>maxExtra){
            maxExtra=now-old;
            worst={site:b.id,c,t,wet,depth,old,now};
          }
        }
        if(c>=.65){assert.equal(d,0);assert.equal(rootSpeed(r,c),0)}
        else if(d>.02)bent++;
        n++;
      }
    }
  }
}
console.log({n,bent,maxRise,minCos,minStretch,highestFill,highest,before,after,increases,maxExtra,worst,maxWet,maxSpeedError,maxNormal,volumeError});
assert(bent>100&&minCos>0&&minStretch>0&&volumeError<1e-10);
assert(maxSpeedError<.0001&&maxNormal<.0001);
assert.equal(before,after);assert.equal(increases,0);
