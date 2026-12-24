import {activeBreak} from './breaks.js';
import {smooth} from './shape.js';
import {wasm} from './native.js';
const {min,max,sin}=Math;

// The break runs along +X independently of the rider. Integrate a smooth
// startup, then a gently accelerating peel. Z increases toward shore.
export function swell(t,x){
  const site=activeBreak();
  if(site.open)return {t:t+1,travel:x,pocket:50,developed:0,height:site.meters,cross:false};
  // The same Rust history drives the moving surface and the local
  // time-since-overturn calculation. Time here is the wave clock.
  const peel=wasm.swell_front(site.index,t),developed=wasm.swell_roll(site.index,t);
  let height;
  if(site.id==='nazare'){
    // The peak comes toward the beach. Its centre wanders a little
    // across the swell. There is no one-way race along a peeling lip.
    // Shoaling is a property of the approaching set, independent of
    // the board and the camera. Start with a broad offshore ridge.
    // A quintic matches value, slope and acceleration at both ends.
    // The clip is a big tow day. Let an established Atlantic wall
    // shoal over a long approach before its center starts to spill.
    const run=site.advance*t;
    const f=min(1,max(0,(run+164)/230));
    const rise=f*f*f*(10+f*(6*f-15));
    height=11.2+(site.meters-11.2)*rise;
  }else if(site.id==='blacks'){
    // The canyon focuses a peak. The south bar peels left, then
    // reforms on the inside rather than running down an endless wall.
    height=site.meters-.42+.47*smooth(t/3.4)+.16*sin(t*.75);
  }else if(site.id==='swamis'){
    height=site.meters-.43+.43*smooth(t/4)+.16*sin(t*.71);
  }else if(site.id==='teahupoo'){
    // A sudden second lift over the shelf, followed by the end bowl.
    height=site.meters-1.32+1.21*smooth((t-.6)/3.65)+.26*sin(.74*t);
  }else if(site.id==='jaws'){
    height=site.meters-1.63+1.7*smooth(t/4.5)+.48*sin(.68*t);
  }else if(site.id==='mavericks'){
    height=site.meters-1.2+1.22*smooth(t/3.6)+.36*sin(t*.74);
  }else if(site.id==='wedge'){
    height=site.meters-.77+.32*sin(t*.83);
  }else{
    height=site.meters-.6+.56*smooth(t/3.4)+.26*sin(t*.55);
  }
  // Height is the set scale. Each column evaluates the local depth
  // transition in shape.rs. Changing the drawing origin only shifts
  // the coordinates of the peak.
  return {t:t+1,travel:x,pocket:10+x-peel,developed,height,cross:site.id==='wedge'};
}
