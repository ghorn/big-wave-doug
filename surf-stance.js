import {tailShare} from './draft.js';
import {clamp} from './math.js';

const axis=value=>Number.isFinite(value)?clamp(value,-1,1):0;

// Input signs are screen-left rail, noseward front pressure and rear
// extension. A negative rear drive softens the rear leg. The stock
// front/rear pressure envelope is maintained at every combination.
export function setSurfStance(s,frontRail=0,frontDrive=0,rearRail=0,rearDrive=0,twist=false){
  if(frontRail===null){s.surfStance=undefined;return;}
  frontRail=axis(frontRail);frontDrive=axis(frontDrive);
  rearRail=axis(rearRail);rearDrive=axis(rearDrive);
  const prior=s.surfStance;
  if(prior&&prior.twist===twist&&prior.frontRail===frontRail&&prior.frontDrive===frontDrive&&
     prior.rearRail===rearRail&&prior.rearDrive===rearDrive)return prior;

  const trim=twist?frontDrive:(frontDrive-rearDrive)*.5;
  const rear=tailShare(trim),front=1-rear;
  // Fraction of the shared positive support at each sole edge. Left and
  // right here follow the presented controls, before site reflection.
  const frontLeft=front*(1+frontRail)*.5,rearLeft=rear*(1+(twist?frontRail:rearRail))*.5;
  const rail=twist?frontRail:front*frontRail+rear*rearRail;
  return s.surfStance=Object.freeze({twist,frontRail,frontDrive,rearRail,rearDrive,trim,front,rear,
    rail:Math.abs(rail)<Number.EPSILON?0:rail,
    frontLeft,frontRight:front-frontLeft,rearLeft,rearRight:rear-rearLeft,
    // Existing authored leg excursion used as a posture range. No
    // vertical impulse is requested from the combined point mass.
    hip:(rearDrive<0?.14:.065)*rearDrive});
}

export function surfStanceActive(s){
  return !!(s.surfStance&&s.gear==='surf'&&!s.foil&&s.wantStand&&s.stand>.9&&
    (s.stage==='ride'||s.stage==='drop')&&!s.driver&&!s.kick&&!s.footGap&&!s.gap&&s.deckG>0);
}

export function updateSurfHip(s,dt,target=0){
  const previous=s.surfHip||0;
  if(!s.surfStance&&!previous)return;
  if(!s.stand||s.stage==='paddle'||s.stage==='prone'){s.surfHip=0;return;}
  const rate=target<previous?9:2.4;
  s.surfHip=target+(previous-target)*Math.exp(-dt*rate);
}
