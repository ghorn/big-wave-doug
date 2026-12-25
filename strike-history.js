// Commit a time-stamped water reaction. Every fork, replay and renderer
// shares immutable history nodes, and owns its derived receiver frames.
const epsilon=1e-10;
const {min,max}=Math;

export function strikeHistory(ride){
  const state=ride?.detachedState;
  return state?.series===ride?.series?state?.journal??null:null;
}

export function appendStrike(previous,time,impulses){
  return {previous,time:max(time,previous?.time??-Infinity),impulses,length:1+(previous?.length??0)};
}

// Earliest time at which two persistent histories disagree. The common
// prefix of the ocean can be reused even when a preview takes another path.
export function changedFrom(old,next){
  let change=Infinity;
  while(old!==next){
    const a=old?.length??0,b=next?.length??0;
    if(a>=b&&old){change=min(change,old.time);old=old.previous;}
    if(b>=a&&next){change=min(change,next.time);next=next.previous;}
  }
  return change;
}

export function between(journal,after,through){
  const events=[];
  for(let n=journal;n&&n.time>after+epsilon;n=n.previous){
    if(n.time<=through+epsilon)events.push(n);
  }
  return events.reverse();
}

export function getLabelRange(p){
  return [p.label-.5*p.length,p.label+.5*p.length];
}

function cut(p,x0,x1,first,last){
  const length=last-first,label=.5*(first+last),u=2*(p.label-label)/p.length;
  const span=length/p.length,across=(x1-x0)/(p.x1-p.x0);
  return {...p,x:p.x+.5*(x0+x1-p.x0-p.x1),x0,x1,label,length,
    y:p.y+u*p.dy,z:p.z+u*p.dz,v:p.v+u*p.dv,w:p.w+u*p.dw,
    dy:p.dy*span,dz:p.dz*span,dv:p.dv*span,dw:p.dw*span,
    rate:p.rate*span*across};
}

// Partition the source aperture in material X and release time. The
// centre child owns the reacted volume; its siblings stay at the prior
// velocity. No original label can keep both the old and the new return.
export function kick(p,a,applied){
  const [first,last]=getLabelRange(p);
  const xl=max(p.x0,a.x0),xr=min(p.x1,a.x1),lo=max(first,a.first),hi=min(last,a.last);
  if(xr<=xl+epsilon||hi<=lo+epsilon)return [p];
  const parts=[];
  if(xl>p.x0+epsilon)parts.push(cut(p,p.x0,xl,first,last));
  if(xr<p.x1-epsilon)parts.push(cut(p,xr,p.x1,first,last));
  if(lo>first+epsilon)parts.push(cut(p,xl,xr,first,lo));
  if(hi<last-epsilon)parts.push(cut(p,xl,xr,hi,last));
  const reacted=cut(p,xl,xr,lo,hi);
  reacted.vx=(reacted.vx??0)+a.dv[0];
  reacted.v+=a.dv[1];
  reacted.w+=a.dv[2];
  reacted.struck=true;
  parts.push(reacted);
  applied?.(reacted,a,p);
  return parts;
}

export function ownerEvents(events){
  const owners=new Map();
  for(const event of events)for(const pulse of event.impulses){
    const list=owners.get(pulse.owner)??[];
    list.push({time:event.time,pulse,node:event});
    owners.set(pulse.owner,list);
  }
  return owners;
}

// Conservative interval-to-column deposition for pieces translated in X.
export function returnColumns(p,dx){
  const width=p.x1-p.x0,left=p.x-.5*width,right=p.x+.5*width,columns=[];
  for(let j=Math.round(left/dx);j<=Math.round(right/dx);j++){
    const overlap=min(right,(j+.5)*dx)-max(left,(j-.5)*dx);
    if(overlap>0)columns.push([j,overlap/width]);
  }
  return columns;
}
