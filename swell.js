import {activeBreak} from './breaks.js';
import {smooth} from './shape.js';
const {min,max,sin,cos}=Math;

// The break runs along +X independently of the rider. Integrate a smooth
// startup, then a gently accelerating peel. Z increases toward shore.
export function swell(t,x){
  const site=activeBreak();
  if(site.open)return {t:t+1,travel:x,pocket:50,developed:0,height:site.meters,cross:false};
  const offset=site.id==='jaws'?2.62:site.id==='nazare'?3.25:site.id==='mavericks'?2.4:1.9;
  const f=min(1,max(0,(t-offset)/3.2));
  const age=3.2*f**3*(1-.5*f)+max(0,t-(offset+3.2));
  // Large sets are already standing up on approach. The pitch and the
  // peel develop over time, rather than inflating the face after takeoff.
  let height,peel,developed;
  if(site.id==='nazare'){
    // The peak comes toward the beach. Its centre wanders a little
    // across the swell. There is no one-way race along a peeling lip.
    // Shoaling is a property of the approaching set, independent of
    // the board and the camera. Start with a broad offshore ridge.
    // A quintic matches value, slope and acceleration at both ends.
    const run=site.advance*t;
    const f=min(1,max(0,(run+105)/150));
    const rise=f*f*f*(10+f*(6*f-15));
    const peak=site.meters-.75+1.46*sin(t*.34)+.65*sin(t*.81);
    height=12+(peak-12)*rise;
    peel=10+.32*sin(.22*t);
    developed=smooth((t-2.2)/6.8);
  }else if(site.id==='blacks'){
    // The canyon focuses a peak. The south bar peels left, then
    // reforms on the inside rather than running down an endless wall.
    height=site.meters-.42+.47*smooth(t/3.4)+.16*sin(t*.75);
    developed=smooth((t-1.25)/4.2);
    peel=9.65*age+.54*(1-cos(1.24*age))+3.7*smooth((t-3)/3);
  }else if(site.id==='swamis'){
    height=site.meters-.43+.43*smooth(t/4)+.16*sin(t*.71);
    developed=smooth((t-1.6)/4.3);
    peel=8.12*age+.62*(1-cos(.64*age));
  }else if(site.id==='teahupoo'){
    // A sudden second lift over the shelf, followed by the end bowl.
    height=site.meters-1.32+1.21*smooth((t-.6)/3.65)+.26*sin(.74*t);
    developed=smooth((t-1.1)/4.45);
    peel=11.68*age+6.4*smooth((t-2)/3.9)+.67*(1-cos(.87*age));
  }else if(site.id==='jaws'){
    height=site.meters-1.63+1.7*smooth(t/4.5)+.48*sin(.68*t);
    developed=smooth((t-1.43)/6.4);
    peel=13.05*age+10*smooth((t-3)/4.4)-5.7*smooth((t-9)/3);
  }else if(site.id==='mavericks'){
    height=site.meters-1.2+1.22*smooth(t/3.6)+.36*sin(t*.74);
    peel=12.1*age+.013*age**2+1.5*(1-cos(.86*age));
    peel+=7*smooth((t-2.8)/4.6)*(1-smooth((t-8)/6));
    developed=smooth((t-1.7)/4.9);
  }else if(site.id==='wedge'){
    height=site.meters-.77+.32*sin(t*.83);
    peel=11.8*age+.015*age**2+.85*(1-cos(1.42*age));
    developed=smooth((t-1.45)/4.85);
  }else{
    height=site.meters-.6+.56*smooth(t/3.4)+.26*sin(t*.55);
    peel=12.46*age+.012*age**2+.52*(1-cos(age));
    // Fast first section over the shelf, followed by a shorter shoulder.
    peel+=11.2*smooth((t-1.85)/4)*(1-smooth((t-7.2)/4.2));
    developed=smooth((t-1.1)/4.45);
  }
  // Height is the set scale. Each column evaluates the local depth
  // transition in shape.rs. Changing the drawing origin only shifts
  // the coordinates of the peak.
  return {t:t+1,travel:x,pocket:10+x-peel,developed,height,cross:site.id==='wedge'};
}
