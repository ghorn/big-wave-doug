// Opt-in observations from the native force calculation. W/kg throughout.
import {wasm} from './native.js';

const data=new Float64Array(wasm.memory.buffer,wasm.foil_budget_ptr(),94);
const names=['mast','front','stabilizer','residualFront','residualRear'];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

export function readWaterBudget(velocity,nose,across,normal,bank,yawRate,pitchRate){
  const sn=Math.sin(bank),cs=Math.cos(bank);
  const board=[velocity.dot(nose),velocity.dot(across),velocity.dot(normal)];
  return names.map((name,index)=>{
    const i=index*16;
    const force=Array.from(data.subarray(i,i+3)),relative=Array.from(data.subarray(i+3,i+6));
    const x=data[i+6],d=data[i+7];
    const point=[board[0]+d*(yawRate*sn+pitchRate*cs),board[1]+yawRate*x,board[2]+pitchRate*x];
    const ambient=point.map((v,j)=>v-relative[j]);
    return {name,force,relative,point,ambient,x,d,
      profile:data[i+8],induced:data[i+9],separated:data[i+10],freeSurface:data[i+11],
      residualAxial:data[i+12],residualLateral:data[i+13],residualNormal:data[i+14],
      intrinsicPitchMomentNmKg:data[i+15],intrinsicPitchWkg:data[i+15]*pitchRate,
      relativeWkg:dot(force,relative),ambientWkg:dot(force,ambient),worldPointWkg:dot(force,point),
      worldTranslationWkg:dot(force,board)};
  });
}

export function readAirBudget(){
  const [wingWorldTranslationWkg,wingLossWkg,wingAmbientWkg,wingStrokeWkg,wingLegWkg,
    bodyWorldTranslationWkg,bodyLossWkg,bodyAmbientWkg]=data.subarray(80,88);
  return {wingWorldTranslationWkg,wingLossWkg,wingAmbientWkg,wingStrokeWkg,wingLegWkg,
    bodyWorldTranslationWkg,bodyLossWkg,bodyAmbientWkg};
}

export function readPitchBudget(){
  const [trim,damping,pumpBias,stance,target,baseTarget]=data.subarray(88,94);
  return {trim,damping,pumpBias,stance,target,baseTarget};
}
