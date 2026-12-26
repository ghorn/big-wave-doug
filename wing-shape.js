// Authored canopy shape in bar coordinates. Both contact and art use
// this cross-section, including stock cloth-area span scaling.
import {Vector3 as V} from './vendor/three.module.min.js';
import {foilFields} from './design.js';
const {sin,PI,fround,sqrt}=Math;
export const wingSpan=1.695;
export const panelSpans=[0,.055,.158,.176,.439,.456,.615,.736,.78,.83,.935,1];
export const panelChords=[0,.063,.17,.193,.62,.643,.798,.905,.972,1];
export const wingLuffRadius=a=>.105-.065*a**1.7;
export function wingLuff(a,side){
  return new V(.806-1.35*a**2.37,.25+.423*a**1.73,side*wingSpan*a);
}
export function wingCloth(a,b,side){
  const p=wingLuff(a,side);
  const billow=.158*(1-.79*a*a)*sin(PI*b**.73);
  p.x+=(-1.175+.25*a**1.7-p.x)*b;
  p.y+=.74*wingLuffRadius(a)*(1-b)-.079*b+billow;
  p.z+=side*.019*sin(PI*b)*a;
  return p;
}
export function wingPanelPoint(a,b,side){
  return wingCloth(a,b+.164*a*sin(b*PI),side);
}
let spread;
export function wingSpread(){
  if(spread!==undefined)return spread;
  const facets=[];
  function triangle(a,b,c){
    const n=b.clone().sub(a).cross(c.clone().sub(a));
    facets.push(n.x*n.x+n.y*n.y,n.z*n.z);
  }
  // Match the renderer's two cloth grids, their triangulation, and
  // Float32 vertices used in its original area solve.
  for(const window of [false,true])for(const side of [-1,1]){
    for(let i=1;i<panelSpans.length;i++)for(let j=1;j<panelChords.length;j++){
      if((i===4&&j===4)!==window)continue;
      const points=[];
      for(let row=0;row<=5;row++)for(let col=0;col<=4;col++){
        const a=panelSpans[i-1]+row/5*(panelSpans[i]-panelSpans[i-1]);
        const b=panelChords[j-1]+col/4*(panelChords[j]-panelChords[j-1]);
        const p=wingPanelPoint(a,b,side);
        points.push(p.set(fround(p.x),fround(p.y),fround(p.z)));
        if(row&&col){
          const k=points.length-1;
          triangle(points[k-6],points[k-5],points[k]);
          triangle(points[k-6],points[k],points[k-1]);
        }
      }
    }
  }
  spread=1;
  const nominal=foilFields.wing[2];
  for(let j=0;j<4;j++){
    let area=0,gradient=0;
    for(let i=0;i<facets.length;i+=2){
      const n=sqrt(facets[i]*spread*spread+facets[i+1]);
      area+=.5*n;
      if(n>0)gradient+=.5*spread*facets[i]/n;
    }
    spread+=(nominal-area)/gradient;
  }
  return spread;
}
export function wingChordAngle(){
  const chord=wingCloth(0,0,1).sub(wingCloth(0,1,1));
  return Math.atan2(chord.y,chord.x);
}
