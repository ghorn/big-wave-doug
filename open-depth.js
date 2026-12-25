// Smooth propagation transects, metres below the undisturbed surface.
// High-frequency bed detail stays in bathymetry.js for rendering and contact.
// The USGS 2008 multibeam survey gives a 113 m maximum beneath the bridge
// https://pubs.usgs.gov/of/2010/1130/of2010-1130_text.pdf
// Channel location, shape, width, sill and shoal depths remain illustrative.
import {smoothstep} from './math.js';
const channelX=-2466;
// Planform corrections. The Rust orbital sampler uses the same
// coefficients for its bottom boundary condition.
export const shoals=[
  [channelX,-1270,1280,412,100],
  [-2360,-395,510,240,-8],
  [-2130,-1880,420,225,-9],
  [2435,-2026,400,335,-9]
];
// A single Presidio shore platform runs through both Crissy instrument
// sites (Barnard et al. 2013, Table 3). The 8 m shoaling scale represents
// their 4–5 m deployments against the schematic 13 m background.
// Its width and taper are provisional; their support stays clear of the
// bridge launch and multibeam depth maximum. Coordinates are game metres.
export const presidioShelf=[-760,80,.11,850,1500,80,480,-8];
function shelfWindow(distance,flat,extent){
  const t=Math.max(0,Math.min(1,(Math.abs(distance)-flat)/(extent-flat)));
  return 1-t*t*t*(10+t*(6*t-15));
}
export function presidioDepth(x,z){
  const [cx,cz,slope,flatX,extentX,flatZ,extentZ,dh]=presidioShelf;
  return dh*shelfWindow(x-cx,flatX,extentX)*shelfWindow(z-cz-slope*(x-cx),flatZ,extentZ);
}
export function gateDepth(x,z){
  let h=13;
  for(const [cx,cz,rx,rz,dh] of shoals)h+=dh*Math.exp(-(((x-cx)/rx)**2+((z-cz)/rz)**2));
  return h+presidioDepth(x,z);
}
// Truncate the tiny Gaussian tails smoothly before extrapolating the plane waves.
export function straitDepth(x){
  const [, ,rx, ,dh]=shoals[0],r=Math.abs((x-channelX)/rx);
  return 13+dh*Math.exp(-r*r)*(1-smoothstep(3,3.45,r));
}
const channel={start:12,end:90,depth:4.9,rise:4};
export const bayDepth=z=>channel.depth+channel.rise*smoothstep(channel.start,channel.end,z);
export const defaultReef=new URLSearchParams(globalThis.location?.search).get('reefTransit')==='1';
export let reefTransit=defaultReef;
const ramp=(start,end,z)=>{
  const q=Math.max(0,Math.min(1,(z-start)/(end-start)));
  return q*q*q*(10+q*(6*q-15));
};
// Schematic submerged shelf crossing the incoming swell. Keep a wet
// exit seaward and a deeper channel on the inside of the shelf.
export const reefDepth=z=>reefTransit?
  8.5-5.75*ramp(-18,45,z)*(1-ramp(90,164,z)):8.5;
export const reefRidgeGain=z=>reefDepth(z)/8.5;
// Existing long bed undulations from the collision profile. The mean
// transect sets the one-dimensional phase. Submerged probes also use
// this transverse relief for orbital decay and the bottom boundary.
export const ridges={
  third:{amplitude:.7,kx:.025,kz:.13,channel},
  hookipa:{amplitude:2,kx:.026,kz:.065,channel:null}
};
export function ridgeDepth({amplitude,kx,kz},x,z){return amplitude*Math.sin(kx*x+kz*z)}
export const transects={
  crissy:{start:channelX-4608,step:36,depth:straitDepth,max:113,alongX:true},
  third:{start:-204,step:2,depth:bayDepth,max:8.9,alongX:false},
  hookipa:{start:reefTransit?-64:-128,step:1,depth:reefDepth,max:8.5,alongX:false,spilling:reefTransit}
};
// One active site, like the native ray table. Never switch from a menu draft.
export function useReef(enabled){
  reefTransit=!!enabled;
  transects.hookipa.start=reefTransit?-64:-128;
  transects.hookipa.spilling=reefTransit;
}
