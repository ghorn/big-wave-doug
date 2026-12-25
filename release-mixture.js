// Unresolved bubble fraction from a local surface concentration proxy.
// In depth d, a zero vertical gas flux gives K*dAlpha/dd + slip*alpha=0.
// Reuse the stock roller length for K/slip. This is an equilibrium envelope,
// not a gas inventory or a calibrated mapping from whiteness to air volume.
export const bubbleSlip=.20;
export const bubbleDiffusivity=bubbleSlip/.58;
export const maxReleaseGas=.23;

export function releaseMixture(depth,liquid,surface,bore){
  // The background/surge signals live on the horizontal water profile.
  // The airborne bore signal already comes from a height-local intercept.
  const background=surface*Math.exp(-Math.max(0,depth)*bubbleSlip/bubbleDiffusivity);
  const gas=maxReleaseGas*Math.min(1,Math.max(0,bore,background));
  // An aerated lip already displaces some water. The lower of the two
  // liquid fractions avoids assigning the same void volume twice.
  const fraction=Math.min(liquid,1-gas);
  return liquid>0?fraction/liquid:1;
}

// Bubble column along a world-space segment. Exclude air gaps and count
// only unresolved gas here: the existing canopy owns resolved lip cover.
export function releaseGasPath(from,to,at,point,panels=8){
  let column=0;
  for(let i=0;i<panels;i++){
    point.lerpVectors(from,to,(i+.5)/panels);
    const sample=at(point);
    if((sample.geometricDepth??sample.depth)>0)column+=(1-(sample.mixture??1))*(sample.liquid??1);
  }
  return column*from.distanceTo(to)/panels;
}
