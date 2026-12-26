// Rewind from a nearby checkpoint instead of simulating an entire ride or
// storing a second ocean. The wave field is queried by its own world clock.
// Keep the exact analog inputs. A short press can occur between two frames.
import {simulationHz,fixedStep} from './clock.js';
import {ride} from './ride.js';
import {assistedRail} from './steering.js';
import {releaseTow} from './equipment.js';
import {bail} from './bail.js';

const stride=12;
function copy(value){
  if(!value||typeof value!=='object')return value;
  if(value.isVector3||value.isQuaternion)return value.clone();
  if(Array.isArray(value))return value.map(copy);
  if(ArrayBuffer.isView(value))return structuredClone(value);
  const out={};
  for(const k in value)out[k]=copy(value[k]);
  return out;
}
// Board specs, weather and completed wake samples are immutable during a ride.
// Jet reaction cells are also immutable between commits.
// Copy the circular list of references, not three seconds of prior spray.
function checkpoint(s){
  const out={};
  for(const k in s)out[k]=k==='wake'?{...s.wake,history:s.wake.history.slice()}:
    k==='board'||k==='weather'||k==='jetFeedback'||k==='detachedState'?s[k]:copy(s[k]);
  return out;
}
function advance(s,key){
  if(!key.towed&&s.rope)releaseTow(s);
  // These can change outside the simulation on an input edge or on pause.
  if(s.surfStance||key.surfStance)s.surfStance=key.surfStance;
  if(s.wing){s.pitchStick=key.pitchStick;s.cantStick=key.cantStick;s.bodyStick=key.bodyStick;s.sweepStick=key.sweepStick}
  s.flagged=key.flag;s.pullTime=key.pull;s.grabPump=key.grab;
  s.strokeTime=key.stroke;s.backHeld=key.held;s.bailHold=key.hold;
  const {steer,power,toggle,back}=key;
  ride(s,fixedStep,assistedRail(s,steer,power,back),power,toggle,back);
  if(key.release)bail(s);
}

export function rideTape(seconds=30){
  const n=Math.ceil(seconds*simulationHz/stride)+1;
  const starts=new Array(n),keys=new Array(n*stride);
  const at=k=>Math.floor(k/stride)%n;
  let count=0,first=0,reference=null;
  function reset(s){
    count=first=0;reference=null;
    starts.fill(null);keys.fill(null);
    if(s)starts[0]=checkpoint(s);
  }
  function record(s,steer,power,toggle,back,release){
    keys[count%keys.length]={surfStance:s.surfStance,steer,power,toggle,back,release,
      pitchStick:s.pitchStick,sweepStick:s.sweepStick,cantStick:s.cantStick,bodyStick:s.bodyStick,towed:!!s.rope,flag:s.flagged,pull:s.pullTime,grab:s.grabPump,
      stroke:s.strokeTime,held:s.backHeld,hold:s.bailHold};
    count++;
  }
  function commit(s){
    if(count%stride===0){
      starts[at(count)]=checkpoint(s);
      first=Math.max(first,count-(n-1)*stride);
    }
  }
  const bound=t=>Math.max(first,Math.min(count,Math.round(t)));
  // The preview owns its state. Never mutate either a cached checkpoint or
  // the suspended ride. Forward playback can reuse a contiguous preview.
  function seek(t,prior=null,inspect=''){
    const k=bound(t);
    const cached=prior&&prior.inspect===inspect&&prior.tick<=k&&k-prior.tick<stride;
    // A checkpoint stores dynamics. To inspect the forces *into* that tick,
    // start one block earlier if available. Only the review cursor pays.
    const base=inspect&&k>first?k-1:k;
    let i=cached?prior.tick:base-base%stride;
    const state=cached?prior.state:checkpoint(starts[at(i)]);
    if(inspect&&!cached){
      state.inspectFootLoads=inspect==='Feet';
      state.inspectFluidBudget=inspect==='Power';
    }
    if(!cached&&(inspect==='Clearance'||state.inspectClearance)){
      state.inspectClearance=inspect==='Clearance';
      state.clearance=null;
    }
    for(;i<k;i++)advance(state,keys[i%keys.length]);
    return {tick:k,state,inspect};
  }
  // Keep the path the player just left, independently of the checkpoints
  // the new attempt is about to overwrite. Only one comparison is retained.
  const fix=(tick,s)=>({tick,x:s.position.x*s.handedness,z:s.position.z,
    mph:s.speed*2.23694});
  function path(from,to){
    const line=[];
    for(let i=Math.ceil(from/stride)*stride;i<=to;i+=stride)
      line.push(fix(i,starts[at(i)]));
    return line;
  }
  function comparison(){
    if(!reference||first>reference.end)return null;
    const from=Math.max(first,reference.start);
    const trial=path(from,count);
    return {original:reference.line,trial,from:reference.start};
  }
  function cut(t){
    const cursor=seek(t);
    const line=path(cursor.tick+1,count);
    line.unshift(fix(cursor.tick,cursor.state));
    if(count%stride)line.push(fix(count,seek(count).state));
    reference={start:cursor.tick,end:count,line};
    count=cursor.tick;
    return cursor.state;
  }
  return {reset,record,commit,seek,cut,comparison,get first(){return first},get last(){return count}};
}
