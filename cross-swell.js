// One coherent incident crest at Mavericks. The phase pair is drawn
// once, before launch. A seed holds for the entire ride and rewind.
import {west,cross} from './ridge-basis.js';
import {incidentPeriod} from './arrival.js';

const turn=2*Math.PI;
const step=turn/64;
const omega=turn/incidentPeriod.mavericks;
// Two weak side swells. The amplitude ratio is illustrative. This
// range keeps the complex sum away from nodes across the whole reef.
// Preserve incoming mean shore-normal flux across the three directions.
const side=.10, scale=1/Math.sqrt(1+2*side*side*Math.cos(turn/30));
const half=(cross.length-2)/2;
export const swellCount=64*64;
export function incidentCrest(id){
  if(!Number.isInteger(id)||id<0||id>=swellCount)throw new RangeError('wave code');
  const a=(id%64)*step,b=Math.floor(id/64)*step;
  const ar=side*Math.cos(a),ai=side*Math.sin(a),br=side*Math.cos(b),bi=side*Math.sin(b);
  // Tabulate all interior stations once. Reflected X swaps the two
  // oblique directions. Keep phase relative to west at the origin.
  const field=new Float64Array(cross.length);
  for(let i=0;i<field.length;i+=2){
    const j=2*half-i,k=Math.abs(i-half);
    const re=west[k]+ar*cross[i]-ai*cross[i+1]+br*cross[j]-bi*cross[j+1];
    const im=west[k+1]+ar*cross[i+1]+ai*cross[i]+br*cross[j+1]+bi*cross[j];
    field[i]=scale*Math.hypot(re,im);
    // exp(i(kz - wt)). The 18 s field stays on one atan2 branch.
    field[i+1]=Math.atan2(im,re)/omega;
  }
  return field;
}
