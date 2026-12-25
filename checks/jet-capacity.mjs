// Compare the raw emitter, pressure samples and available volume independently.
// A narrow nascent jet cannot carry more liquid than its two skins enclose.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {section,jetPacket,jetTime} from '../shape.js';
import {jetStrip,slices} from '../lip.js';
import {swell} from '../swell.js';
import {sheetContact} from '../dynamics.js';
import {density} from '../draft.js';
const {abs,hypot,PI,max,min}=Math;
let maxError=0,inventory=0,unformed=0,count=0,limited=0,maxLoss=0;
let blocked=0,pressureDelta=0,complete=0;
for(const site of breaks.filter(b=>!b.open&&!b.shoreward)){
  setBreak(site.index);
  for(const t of [-1,.5,2.65,4.74,6,7.92,10.55,14,17,20]){
    const wave=swell(t,0);
    for(let i=-24;i<36;i++){
      const r=section(-wave.pocket+i*.75,wave,true),extent=r.edge-PI;
      if(extent<=.02||!r.breaking)continue;
      const skin=jetStrip(r,r.edge);
      let over=0;
      for(let j=0;j<=slices;j++){
        const c=extent*j/slices,p=jetPacket(r,c);
        const offer=p.source*r.breaking,stretch=max(1,hypot(p.stretch,p.vy));
        const depth=skin[j*8+5],wet=skin[j*8+4],raw=offer/stretch;
        const weighted=extent*jetTime(r)*(j===0||j===slices?.5:1)/slices;
        const deficit=max(0,offer-depth*stretch);
        inventory+=offer*weighted;unformed+=deficit*weighted;
        maxLoss=max(maxLoss,deficit/max(1e-12,offer));
        maxError=max(maxError,abs(p.flux+p.unformed-offer),abs(p.liquid*stretch-p.flux),
          abs(p.unformed-deficit),abs(wet-p.liquid),abs(wet-min(raw,depth)));
        assert(wet>=0&&wet<=depth&&p.unformed>=0&&p.flux<=offer);
        count++;
        if(deficit<=1e-10)continue;
        over++;limited++;
        const actual=sheetContact(PI+c,r,2.3,85),u=min(1,c/.55);
        const support=h=>1-u*u*(3-2*u)*Math.exp(-density*.42*.5*2.3*h/85);
        assert(abs(actual-support(wet))<1e-11&&actual<=support(raw)+1e-12);
        pressureDelta=max(pressureDelta,support(raw)-actual);
      }
      if(over)blocked++;
      if(over===slices+1)complete++;
    }
  }
}
console.log({count,limited,blocked,complete,inventory,unformed,fraction:unformed/inventory,maxLoss,pressureDelta,maxError});
assert(count>25000&&blocked>0&&complete>0&&pressureDelta>0&&maxError<1e-10);
