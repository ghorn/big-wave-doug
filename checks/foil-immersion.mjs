// Uniform tank. Compare mast side force with its independently calculated
// submerged strip area, including pitch at the aft mast attachment.
import assert from 'node:assert/strict';
import {Vector3} from '../vendor/three.module.min.js';
import {equipment} from '../equipment.js';
import {sections,polar} from '../foil.js';
import {density,mass} from '../draft.js';

const V=(...p)=>new Vector3(...p);
const f={line:V(1,0,0),up:V(0,0,-1),n:V(0,1,0)};
const {chord,span}=sections.mast;
let count=0,error=0,depthError=0;
for(const trim of [-1,0,1])for(const pitch of [-.16,0,.16]){
  for(const keel of [-.08,0,.35,.84,.91,.97])for(const slip of [-.35,.35]){
    const s={foil:true,stand:1,trim,edge:0,foam:0,foilAttitude:pitch};
    const e=equipment(s,{turn:0,angular:0},{water:V(),contact:1},f,V(),V(7,0,-slip),keel);
    const m=keel+(-.299-.1*trim)*Math.sin(pitch);
    const wet=Math.max(0,Math.min(span,span-m));
    const p=polar(sections.mast,-Math.atan2(slip,7),2*wet/chord);
    const expected=.5*density/mass*wet*chord*Math.hypot(7,slip)*(7*p.cl-slip*p.cd);
    error=Math.max(error,Math.abs(e.fin-expected));
    depthError=Math.max(depthError,Math.abs(e.foilDepth-(span-keel-(.02-.1*trim)*Math.sin(pitch))));
    count++;
  }
}
console.log('Pitched mast tank samples, max force / mass error, front depth error',count,error,depthError);
assert(error<1e-10&&depthError<1e-10);
