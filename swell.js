import {activeBreak,waveSpeed} from './breaks.js';
import {wasm} from './native.js';
import {strikeHistory} from './strike-history.js';

// The break runs along +X independently of the rider. Integrate a smooth
// startup, then a gently accelerating peel. Z increases toward shore.
export function swell(t,x,ride){
  const site=activeBreak();
  if(site.open)return {t:t+1,travel:x,pocket:50,developed:0,height:site.meters,cross:false};
  // The same Rust history drives the moving surface and the local
  // time-since-overturn calculation. Time here is the wave clock.
  const peel=wasm.swell_front(site.index,t),developed=wasm.swell_roll(site.index,t);
  const height=wasm.swell_height(site.index,t,site.meters,waveSpeed(site));
  // Height is the set scale. Each column evaluates the local depth
  // transition in shape.rs. Changing the drawing origin only shifts
  // the coordinates of the peak.
  const wave={t:t+1,travel:x,pocket:10+x-peel,developed,height,cross:site.id==='wedge'};
  const history=ride&&strikeHistory(ride);
  if(history)wave.strikeHistory=history;
  return wave;
}
