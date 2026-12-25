// Open-water depth on the current solver foil plane. Three transverse
// stations also cover the case where the center is shallower than both tips.
import {seaHeight} from './conditions.js';

export function openFoilTipDepth(f,nose,across,time,weather,bank,frontX,frontDepth,span,mast){
  const {p,n}=f;
  const sin=Math.sin(bank),cos=Math.cos(bank);
  const mastAcross=-mast*sin;
  const x=p.x+nose.x*frontX+across.x*mastAcross-n.x*frontDepth;
  const y=p.y+nose.y*frontX+across.y*mastAcross-n.y*frontDepth;
  const z=p.z+nose.z*frontX+across.z*mastAcross-n.z*frontDepth;
  const half=.5*span;
  const dx=half*(across.x*cos-n.x*sin);
  const dy=half*(across.y*cos-n.y*sin);
  const dz=half*(across.z*cos-n.z*sin);
  const left=seaHeight(x+dx,z+dz,time,weather)-y-dy;
  const center=seaHeight(x,z,time,weather)-y;
  const right=seaHeight(x-dx,z-dz,time,weather)-y+dy;
  return Math.min(left,center,right)*n.y;
}
