// Non-standing controls. Their hydrodynamic loads are in native/src/physics.rs.
const {max}=Math;
export function swimPosture(s,dt,steer,power,toggle,back,clamp,damp){
  if(s.float){
    // The glass and feet move independently. A sip never pops the rider up.
    // Either foot control starts a sip even while the other is held.
    // Only foot controls auto-repeat. Space arrives as a discrete tap.
    const keys=(power?1:0)|(back?2:0);
    const footSip=(keys&~s.sipKeys)||(keys&&s.elapsed+1e-9>=s.sipRepeatAt);
    if(footSip)s.sipRepeatAt=s.elapsed+4;
    if(toggle||footSip)s.sipTime=.83;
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
    if(toggle)s.hug=!s.hug;
    s.grab=damp(s.grab,+(s.hug||s.airTime>.08),12,dt);
    s.effort=damp(s.effort,+power*(1-.72*s.grab),7,dt);
    s.stroke+=dt*6.3*s.effort;
    s.hand=s.edge=damp(s.hand,steer,7,dt);
    s.trim=damp(s.trim,back?-1:0,7,dt);
    return;
  }
  if(s.body){
    // Finish the pull into a lead-arm glide. Hysteresis keeps small
    // fluctuations in the face current from starting a new stroke.
    const supported=(s.caughtAt||s.open)&&s.forward>(s.gliding?2.6:3.7);
    s.gliding=!!(back||(power&&supported));
    s.effort=damp(s.effort,+(power&&!s.gliding),6.5,dt);
    s.stroke+=dt*5.35*s.effort;
    s.trim=damp(s.trim,s.gliding?-1:0,7,dt);
    s.edge=s.hand=damp(s.hand,steer,7,dt);
    return;
  }
}
