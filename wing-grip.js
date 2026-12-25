// Wrist travel in the rider's forward, outboard and upward directions
// (metres per unit pull). Pose targets, not measured arm kinematics.
export const frontTravel={x:.035,side:.018,up:.017};
export const rearTravel={x:.055,side:.225,up:.180};
// Approximate load at the midpoint of the two grips. This includes the
// rear wrist's longer arc without treating the whole sail as the back hand.
export const gripTravel={
  x:(frontTravel.x+rearTravel.x)/2,
  side:(frontTravel.side+rearTravel.side)/2,
  up:(frontTravel.up+rearTravel.up)/2
};
