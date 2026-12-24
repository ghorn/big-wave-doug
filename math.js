// Scalar interpolation shared by the simulation, camera and materials.
export const clamp=(x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
export const mix=(from,to,t)=>from+(to-from)*t;
export const damp=(v,target,k,dt)=>mix(v,target,1-Math.exp(-k*dt));
export function smooth(x){
  const t=clamp(x);
  return t*t*(3-2*t);
}
export const smoothstep=(lo,hi,x)=>smooth((x-lo)/(hi-lo));
