import {clamp} from './math.js';
import {activePress} from './sole.js';
// h is the rider's vertical extension relative to the board. In board
// coordinates the internal reaction is -m_rider/M * h''. Propulsion
// still requires an external horizontal load from water, air or tow.
import {boardMass,mass} from './draft.js';
const {max,exp}=Math;

export function legDrive(s,dt,power,back){
  const wing=s.wing&&!s.flagged;
  const planted=!s.kick&&!s.footGap;
  // The rider can finish a flexion in the air. Instantaneous negative
  // support still removes the leg reaction, but cannot erase an entire
  // pending stroke. Only a planted foot can command foil trim.
  const ready=!s.kick&&s.wantStand&&s.stand>.9&&!s.driver;

  // Catch even a one-frame tap. A continuous press from the paddle or
  // tow phase remains ordinary trim until the rider shifts again.
  const input=wing?0:back?(s.wing?0:-1):power?1:0;
  if(!ready||wing){
    s.footPress=0;s.pressTime=0;
  }else if(input&&input!==s.footInput){
    s.footPress=input;s.pressTime=.23;
  }else if(!input&&!s.pressTime)s.footPress=0;
  s.footInput=input;
  s.pressTime=max(0,(s.pressTime||0)-dt);

  // A pull loads the legs near takeoff. Let the hands take over as
  // dynamic pressure builds. Average through chop and gusts. Without
  // the wing, keep deliberate leg strokes effective farther up the range.
  if(s.foilStall!=null){
    const ratio=max(0,s.foilForward)/max(.1,s.foilStall);
    s.legFlow=ratio+((s.legFlow??ratio)-ratio)*exp(-5*dt);
  }
  const gain=1/(1+((s.legFlow||0)/(wing?1.36:2.5))**6);
  // With independent thumbs the front leg sets the pumping phase. A
  // downstroke extends, releasing or pushing forward retracts. Driving
  // both handles and the knees does not grant a second copy of a pump.
  const manual=wing&&(s.bodyStick!==undefined||s.sweepStick!==undefined);
  const extension=manual?(planted?-(s.pitchStick??0):s.legBias??0):s.handPull;
  const command=wing?extension:s.footPress||0;
  // Adapt to steady trim BEFORE scaling by speed, so crossing stall
  // while holding a key cannot manufacture a new stroke.
  const old=!ready||s.manualPump!==undefined&&s.manualPump!==manual||s.legWing!==undefined&&s.legWing!==wing?command:s.legBias??0;
  const drive=(command-old)*gain;
  s.manualPump=manual;s.legWing=wing;
  s.legBias=command+(old-command)*exp(-3*dt);

  // Tuned joint travel, rates and effort, in metres and seconds.
  // Limit downward acceleration during flexion to less than gravity.
  const target=clamp(.225*drive,-.14,.065);
  const h=s.legExtension||0,v=s.legRate||0;
  const a=clamp(225*(target-h)-22*v,-9,18);
  const rate=clamp(v+a*dt,-1.35,1.45);
  s.legExtension=h+.5*(v+rate)*dt;
  s.legRate=rate;
  if(activePress(s))s.legAccel=(rate-v)/dt;
  s.legY=planted||activePress(s)?-(1-boardMass(s)/(s.board.kg||mass))*(rate-v)/dt:0;
  // Lead the servo on extension, unload on flexion. This biases its
  // incidence request only. Actual pitch and lift still have to respond.
  s.pumpTrim=ready&&planted?clamp(drive+.5*rate,-1,1):0;
}
