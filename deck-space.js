// Ankle targets in local deck metres. Z before rider reflection is right.
// The jibe crosses one ankle at a time, leaving the other on the board.
import {smoothstep} from './math.js';
import {outline} from './hull.js';
const {sections}=outline(4);
export function footTarget(side,lead){
  if(lead===undefined)return side>0?{x:.318,z:-.057,front:1,lift:0,cross:0}:
    {x:-.532,z:-.069,front:0,lift:0,cross:0};
  const front=smoothstep(0,1,1+side*lead),cross=1-lead*lead;
  return {x:-.424+.657*front,z:-.044*lead-side*(.038+.079*cross),
    lift:.093*Math.sin(Math.PI*front),cross,front};
}

// Signed transverse margin under an ankle projection. Past either end
// return the negative longitudinal overshoot. This does not establish
// shoe contact area or a load that can be transmitted there.
export function deckMargin(x,z){
  if(x<sections[0][0])return x-sections[0][0];
  for(let i=1;i<sections.length;i++){
    const [u,r]=sections[i-1],[v,w]=sections[i];
    if(x<=v)return r+(x-u)/(v-u)*(w-r)-Math.abs(z);
  }
  return sections[sections.length-1][0]-x;
}
export function footPrint(s,dx=0,dLeft=0){
  const lead=s.wing?s.footSide*s.handedness:undefined;
  const place=side=>{
    const p=footTarget(side,lead);
    const x=p.x+(s.soleFore||0)+dx,z=p.z+((s.soleLeft||0)+dLeft)*s.handedness;
    return {x,z,lift:p.lift,margin:deckMargin(x,z)};
  };
  const right=place(1),left=place(-1);
  const held=[right,left].filter(p=>p.lift<1e-9&&p.margin>=0).length;
  return {right,left,held};
}
