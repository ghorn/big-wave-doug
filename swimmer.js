import {clamp,damp} from './math.js';
// Non-standing controls. Their hydrodynamic loads are in native/src/physics.rs.
const {max}=Math;
export function swimPosture(s,dt,steer,power,back){
  if(s.float){
    // The glass and feet move independently. A sip never pops the rider up.
    // Either foot control starts a sip even while the other is held.
    const keys=(power?1:0)|(back?2:0);
    const footSip=(keys&~s.sipKeys)||(keys&&s.elapsed+1e-9>=s.sipRepeatAt);
    if(footSip)s.sipRepeatAt=s.elapsed+4;
    if(footSip)s.sipTime=.83;
    s.sipKeys=keys;
    s.sipTime=max(0,(s.sipTime||0)-dt);
    s.sip=clamp(s.sip+(s.sipTime>0?dt/.34:-dt/.42));
    s.brake=damp(s.brake,+back,7,dt);
    s.effort=damp(s.effort,+power*(1-s.brake),6,dt);
    s.stroke+=dt*6.6*s.effort;
    s.edge=s.hand=damp(s.hand,steer,6,dt);
    return;
  }
  if(s.bodyboard){
    s.hug=!power||s.airTime>.08;
    s.grab=damp(s.grab,+s.hug,12,dt);
    s.effort=damp(s.effort,+power*(1-.72*s.grab),7,dt);
    s.stroke+=dt*6.3*s.effort;
    s.hand=s.edge=damp(s.hand,steer,7,dt);
    s.trim=damp(s.trim,back?-1:0,7,dt);
    return;
  }
  if(s.body){
    // Fin strokes are voluntary even when planing. Releasing the
    // stroke lets the lead arm reach forward as the kick dies away.
    s.gliding=!power||back;
    s.effort=damp(s.effort,+(power&&!s.gliding),6.5,dt);
    s.stroke+=dt*5.35*s.effort;
    s.trim=damp(s.trim,s.gliding?-1:0,7,dt);
    s.edge=s.hand=damp(s.hand,steer,7,dt);
    return;
  }
}
