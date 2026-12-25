// Mavericks only. A one-way incident field propagates over the 660 m
// preconditioning ridge, before the local approach rays and ledges.
// Its direction distribution is uncertain. Keep this an opt-in comparison.
import {ridgeTransects} from './ridge-transects.js';
import {smooth} from './math.js';

const setting=new URLSearchParams(globalThis.location?.search).get('ridge');
export const ridgeMode=setting==='west'||setting==='spread'?setting:null;

// Relative to x=0. The local model is already fitted to the peak height,
// group onset and peel, so only the cross-crest differences are used.
export function offshoreRidge(transect,x){
  const u=Math.abs(x),j=Math.min(u/6,transect.length/2-1);
  const i=Math.min(Math.floor(j),transect.length/2-2),f=j-i;
  const at=k=>(1-f)*transect[2*i+k]+f*transect[2*i+k+2];
  return {amplitude:at(0),delay:at(1)};
}
export function applyRidge(table,first,dx,mode){
  const transect=ridgeTransects[mode];
  if(!transect)throw new RangeError('unknown incident ridge profile');
  for(let i=0;i<table.length;i+=3){
    const x=first+dx*(i/3),u=Math.abs(x);
    // Beyond the 160 m ride, freeze the outer station and gradually
    // return to the local, unchanged shoulder at the B-spline boundary.
    const a=1-smooth((u-180)/168);
    if(!a)continue;
    // Flatten the last 60 m of continuation to zero slope by 240 m.
    const z=u<=180?u:210-.5/60*Math.max(0,240-u)**2;
    const {amplitude,delay}=offshoreRidge(transect,z);
    table[i]+=a*delay;
    table[i+1]*=1+a*(amplitude-1);
  }
}
