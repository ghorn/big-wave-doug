// Snapshot the event when control is lost. The board can keep sinking,
// the wave can move on, and the rider can strike the reef afterward.
import {g,balanceHeight} from './draft.js';
import {waterline} from './hull.js';

export const loadLimit=3.6;
export const rideGap=.24,paddleGap=.16;

export function overload(paddle,t,load){
  return Object.freeze({kind:'overload',t,value:load/g,limit:loadLimit,unit:'g',paddle});
}

export function captureCause(s){
  const {elapsed:t,stage,gap,sink,wet,freeboard,foam}=s;
  const paddle=stage==='paddle';
  const event=(kind,value,limit,unit,extra={})=>
    Object.freeze({kind,t,value,limit,unit,paddle,...extra});
  if(s.end==='late'&&gap<=paddleGap){
    return event('crest',s.a,Math.PI,'rad',{t:s.missedAt??t});
  }
  if(s.end==='late'||(s.end==='lip'&&gap>rideGap)){
    return event('airborne',gap,paddle?paddleGap:rideGap,'m');
  }
  // Projected center of mass beyond the available stance.
  const overhang=s.leanMode&&s.deckG>0&&!s.footGap?Math.abs(s.leanError):0;
  return event('balance',balanceHeight*s.rollError+overhang,waterline(s.board,sink).radius,'m',
    {sink,wet,freeboard,foam,inverted:s.inverted,...(overhang?{overhang}:{})});
}

const mph=v=>(v*2.23694).toFixed(1)+' mph';
const cm=x=>(x*100).toFixed(1)+' cm';
// If rounding would display the same number on both sides, show the limit.
function reading(value,limit,unit,digits,label){
  const rounded=value.toFixed(digits);
  return Number(rounded)>limit ? rounded+' '+unit+label+' · '+limit+' '+unit+' limit'
    : 'Over the '+limit+' '+unit+' limit';
}

export function explain(s){
  const {cause:c,end}=s;
  const result=(heading,metric,summary)=>({heading,metric,summary});
  if(c.kind==='missedDeck'&&c.airborne)return result('Drifted off the board',
    'Separated in the air','Both feet cleared the board before you came back down.');
  if(c.kind==='missedDeck')return result(c.landing?'Missed the deck':'Slipped off the board',
    c.landing?'No footing on landing':'Lost footing',
    c.landing?'Your feet came down beyond the rails.':'Your feet slid beyond the edge of the board.');
  if(c.kind==='separated')return result('Lost contact with the board',
    c.value.toFixed(2)+' s of negative load · '+c.minimum.toFixed(2)+' g peak',
    'You were pulled off the deck for a full second. Ease the turn before the crest.');
  if(c.kind==='grounding')return result('Foil struck the reef',
    'Contact at the '+c.part+' · '+c.value.toFixed(1)+' m/s into the bed',
    'The submerged foil hit the bottom. Take a deeper line across the reef.');
  if(c.kind==='land')return result(c.place,'Reached land at '+mph(c.value),'Your route reached the shoreline or a bridge pier.');
  if(s.float){
    if(c.kind==='bail')return result('Bailed','Pushed off at '+c.t.toFixed(2)+' s','You pushed off the lounge. With no leash, it drifts away.');
    if(end==='late')return result('Missed wave','Swell passed','Kick a little earlier to stay with the wave.');
    if(c.kind==='rest')return result('Floated clear',c.value.toFixed(1)+' s clear','You drifted out of the wave.');
    if(c.kind==='impact')return result('Hard landing',c.value.toFixed(1)+' m/s into water','The lounge bounced you off on landing.');
    if(c.kind==='tumbled')return result('Rolled in the foam',cm(c.value)+' submerged','The whitewater swamped the lounge.');
    if(c.kind==='closeout')return result('Caught in the closeout',c.value.toFixed(1)+' m breaking face','The reflected wave swept you off the lounge.');
    return result('Over the lip',cm(s.gap)+' clear','You lost the lounge at the breaking crest.');
  }
  if(c.kind==='tumbled'&&s.bodyboard)return result('Rolled in the foam',cm(c.value)+' submerged','The whitewater washed you off your boogie board.');
  if(s.body){
    if(c.kind==='tumbled')return result('Rolled in the foam',cm(c.value)+' submerged','Breaking water pulled you under. Turn across the face sooner.');
    if(c.kind==='rest')return result('Swam clear',c.value.toFixed(1)+' s clear','You swam out of the wave.');
    if(end==='late')return result('Missed wave','Swell passed','Swim earlier to catch the face.');
    if(c.kind==='impact')return result('Hard landing',c.value.toFixed(1)+' m/s into water','You hit the water too hard to keep swimming.');
    return result('Over the lip',cm(c.value)+' clear','You came clear of the breaking crest.');
  }
  if(c.kind==='bail'){
    const [move,description]={
      jump:['Jumped clear','You pushed off the deck.'],
      kick:['Kicked the board away','You kicked the board away in the air.'],
      push:['Pushed off the board','You pushed the board aside.']
    }[c.action];
    return result('Bailed',move+' · '+c.t.toFixed(2)+' s',description+' The leash stayed attached.');
  }
  const missed='Missed wave';
  if(c.kind==='rest')return result('Rode it out',c.value.toFixed(1)+' s prone',
    s.exit==='kickout'?'You kicked out over the crest and rode out on your board.':'You settled on your board clear of the wave.');
  if(c.kind==='closeout')return result('Caught in the closeout',
    c.value.toFixed(1)+' m breaking face','Water thrown back by the reflected lip knocked you off balance. Carve up and over the crest to escape.');
  if(c.kind==='crest'){
    const metric=c.downhill>0&&c.current>0
      ?mph(c.downhill)+' downhill · '+mph(c.current)+' current'
      :'Crest passed at '+c.t.toFixed(2)+' s';
    return result(missed,metric,'The swell passed under you before takeoff. Paddle earlier with the nose pointing down the face.');
  }
  if(c.kind==='impact'){
    // The saved impulse stops when the rider loses grip. Its overshoot
    // above the threshold is step dependent and isn't a severity scale.
    const angle=Number.isFinite(c.glide)?' · '+Math.round(Math.atan2(c.value,c.glide)*180/Math.PI)+'° to surface':'';
    return result('Hard landing',c.value.toFixed(1)+' m/s into water'+angle,
      (c.stand<.5?'The impact broke your grip on the board.':'The board stopped too quickly under your feet.')+
      ' Try landing along the slope to soften the impact.');
  }
  if(c.kind==='overload'){
    return result(c.paddle?missed:'Board overload',reading(c.value,c.limit,'g',2,''),
      (c.paddle?'The swell overloaded the board before takeoff.':'The wave pushed too hard against the board for you to stay on.')+
      ' Try a wider turn and ease off the rail sooner.');
  }
  if(c.kind==='airborne'){
    return result(c.paddle?missed:'Lost contact',reading(c.value*100,c.limit*100,'cm',1,' gap'),
      c.paddle?'The board came clear of the swell before takeoff. Paddle earlier to stay on the face.':
      'The board lifted too far off the water. Turn back down the face before you reach the lip.');
  }
  const metric=cm(c.sink)+' draft · '+mph(c.wet)+' through water';
  if(end==='balance'&&c.overhang>c.limit/2){
    return result('Lost balance',metric,'Your body moved too far across the board. Lean with the turn and ease back to center as you straighten out.');
  }
  if(end==='caught'){
    return result('Lost balance',metric,'Your weight shifted past the rail in the whitewater. Drop for speed and trim forward to stay ahead of the break.');
  }
  if(end==='balance'&&!s.open&&!s.wing&&!s.tow&&!s.caughtAt&&s.stand){
    return result('Stood too early',metric,'You lost balance before catching the swell. Keep paddling until the board is moving down the face.');
  }
  if(end==='lip'){
    return result('Lost balance',metric,'Your weight shifted past the rail under the curling lip. Aim downhill before the wave curls over you.');
  }
  return result('Lost balance',metric,'Your weight moved beyond the rail.'+
    (s.open?' Build speed to steady the board, or get down before you tip.':
     s.outside||s.backside?' Get down before losing your balance to ride it out.':' Turn downhill earlier to regain speed.'));
}
