// The rig labels anatomical +1 as the rider's right foot. It places that
// ankle forward for positive footSide only after applying handedness.
export function plantedBoardThumb(state){
  // Non-wing rigs always put the +1 ankle forward.
  if(state.footSide==null)return 'right';
  const feet=state.footSide*state.handedness;
  return Math.abs(feet)>=1-1e-6?(feet>0?'right':'left'):null;
}

export function makeStanceTouch(){
  let side=null,pending=null,exchanged=false;
  function update(enabled,state,board,wing){
    exchanged=false;
    if(!enabled){pending=side=null;return side;}
    const planted=plantedBoardThumb(state);
    // An initial enable may occur halfway through an existing foot change.
    if(side===null)side=planted??(state.footSide*state.handedness<0?'left':'right');
    pending=planted!==side?planted:null;
    // Both owners can exchange captured pointers while keeping the two
    // role outputs. With only one held, wait until its signal is neutral:
    // the role losing its owner must not drop an in-progress command.
    const pair=board.active&&wing.active;
    const neutral=(!board.active||board.neutral)&&(!wing.active||wing.neutral);
    if(pending&&(pair||neutral)){
      side=pending;
      pending=null;
      exchanged=true;
    }
    return side;
  }
  return {update,get pending(){return pending},get exchanged(){return exchanged}};
}
