import {Vector3} from './vendor/three.module.min.js';
import {mass} from './draft.js';
export const lbf=newtons=>newtons/4.4482216152605;

// Observed forces, not section coefficients. Water lift is the signed
// component on the flow-normal axis nearest the local surface normal.
// The wing uses the magnitude across the apparent wind. Drag is signed,
// positive opposing motion. Pitch and yaw can exchange energy with it.
function components(magnitude2,drag){
  return {lift:lbf(Math.sqrt(Math.max(0,magnitude2-drag*drag))),drag:lbf(drag)};
}
export function splitForce(force,relative,n){
  const speed=relative.length();
  if(speed<1e-7)return {lift:lbf(force.dot(n)),drag:0};
  const axial=relative.dot(n)/speed;
  const transverse=Math.sqrt(Math.max(0,1-axial*axial));
  const drag=-force.dot(relative)/speed;
  const lift=transverse>1e-6?(force.dot(n)+drag*axial)/transverse:0;
  return {lift:lbf(lift),drag:lbf(drag)};
}
export function airForces(e){
  return e.wingNewtons?components(e.wingNewtons.lengthSq(),e.wingDrag):null;
}
// Called only for committed midpoint samples. Read the original Rust
// force slots before another solve (including the steering forecast).
export function waterForces(s,{f,b,line,normal,touch,e,vn,arm},slots){
  const kg=s.board.kg||mass;
  const hull=new Vector3().fromArray(slots,0);
  const v=new Vector3();
  const buoyancy=line.buoyancy*(arm?touch:1);
  // Rail, lateral resistance and hull drag, without paddling or towing.
  // Remove applied hydrostatic support so a stationary float reads zero.
  hull.add(v.fromArray(slots,3)).add(v.fromArray(slots,9)).multiplyScalar(touch)
    .addScaledVector(v.fromArray(slots,77),1-touch)
    .addScaledVector(f.n,Math.max(0,normal-buoyancy)).multiplyScalar(kg);
  const sample={hull:splitForce(hull,v.copy(b.relative).addScaledVector(f.n,vn),f.n)};
  if(s.foil)sample.foil=splitForce(v.copy(e.foil).multiplyScalar(kg),e.foilRelative,f.n);
  if(s.wing)sample.wing=airForces(e);
  return sample;
}
