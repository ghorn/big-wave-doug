// Smooth propagation transects, metres below the undisturbed surface.
// High-frequency bed detail stays in bathymetry.js for rendering and contact.
// The USGS 2008 multibeam survey gives a 113 m maximum beneath the bridge
// https://pubs.usgs.gov/of/2010/1130/of2010-1130_text.pdf
// Channel location, shape, width, sill and shoal depths remain illustrative.
import {smoothstep} from './math.js';
const channelX=-2466;
// Planform corrections to the channel profile. The same four terms go
// to the Rust orbital sampler for its bottom boundary condition.
export const shoals=[
  [channelX,-1270,1280,412,100],
  [-2360,-395,510,240,-8],
  [-2130,-1880,420,225,-9],
  [2435,-2026,400,335,-9]
];
export function gateDepth(x,z){
  let h=13;
  for(const [cx,cz,rx,rz,dh] of shoals)h+=dh*Math.exp(-(((x-cx)/rx)**2+((z-cz)/rz)**2));
  return h;
}
// Truncate the tiny Gaussian tails smoothly before extrapolating the plane waves.
export function straitDepth(x){
  const [, ,rx, ,dh]=shoals[0],r=Math.abs((x-channelX)/rx);
  return 13+dh*Math.exp(-r*r)*(1-smoothstep(3,3.45,r));
}
export const bayDepth=z=>4.9+4*smoothstep(12,90,z);
export const reefDepth=()=>8.5;
export const transects={
  crissy:{start:channelX-4608,step:36,depth:straitDepth,max:113,alongX:true},
  third:{start:-204,step:2,depth:bayDepth,max:8.9,alongX:false},
  hookipa:{start:-128,step:1,depth:reefDepth,max:8.5,alongX:false}
};
