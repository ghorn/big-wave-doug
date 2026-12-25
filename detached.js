// A material strip leaves the prescribed crest if the root retracts
// faster than the oldest label makes contact. The attached jet remains
// kinematic. Follow the released water in the local trough coordinates.
import {jetTime,jetPacket,rootHeight,rootSpeed,runAt} from './shape.js';
import {wasm} from './native.js';
import {enableStrike} from './detached-contact.js';
import {kick,returnColumns,ownerEvents} from './strike-history.js';
const {PI,min,max,exp}=Math;
export const carryJet=new URLSearchParams(globalThis.location?.search).has('carryJet');

// Midpoint quadrature sets the volume and center momentum. Integrate the
// ends of the label interval, retaining their mean velocity exactly. This
// gives a continuous wet fraction at the receiver, even if the center of
// an interval crosses the grid surface between two simulation frames.
function split(frame,stream,old,x,first,last,dt,feed,interval,dx,coupled){
  const {r,strength,time}=old,scale=jetTime(r),z0=-runAt(PI,r);
  const count=Math.ceil((last-first)/interval),length=(last-first)/count;
  let total=0;
  for(let i=0;i<count;i++){
    const label=first+(i+.5)*length,age=time-label,c=age/scale;
    const p=jetPacket(r,c),rate=p.flux*strength*feed*length/dt;
    if(!(rate>0))continue;
    const shear=rootSpeed(r,c),v=p.vy+shear;
    // Half-differences in position and velocity per material interval.
    // Positive delta means increasing fall age (an older release).
    const a=jetPacket(r,c-.5*length/scale),b=jetPacket(r,c+.5*length/scale);
    const dw=(b.speed-a.speed)*.5;
    const dv=.5*(b.vy-a.vy+rootSpeed(r,c+.5*length/scale)-rootSpeed(r,c-.5*length/scale));
    const w=p.speed,z=z0+w*age,y=2*r.h-.5*9.81*age*age+rootHeight(PI+c,r);
    const parcel={x,label,y,z,v,w,rate,dy:v*.5*length,dz:p.stretch*.5*length,dw,dv,length};
    if(coupled){
      const width=wasm.jet_capacity(r.u,r.clock,r.h,r.supply,r.rz,r.jet,r.wedge,r.slab,r.breaking,
        r.shape,r.edge,c)*Math.hypot(p.stretch,p.vy)/Math.hypot(p.stretch,v);
      const liquid=rate*dt/(2*Math.hypot(parcel.dy,parcel.dz));
      const owner=JSON.stringify([x,time,first,last,i]);
      parcel.strike={owner,x,rate,length,fill:liquid/Math.max(width,liquid)};
      parcel.x0=x-.5*dx;
      parcel.x1=x+.5*dx;
    }
    stream.push(parcel);
    frame.incoming+=rate;frame.inputZ+=rate*w;
    frame.released+=rate;frame.detachedZ+=rate*w;
    total+=rate;
  }
  return total;
}

// Cut the segment against a linear reconstruction of signed clearance
// at its endpoints. Either end may touch first on a steep receiver.
export function land(p,dt,surface,accept,clear=null){
  const g=9.81;
  p.z+=p.w*dt;p.y+=(p.v-.5*g*dt)*dt;p.v-=g*dt;
  p.dy+=p.dv*dt;p.dz+=p.dw*dt;
  if(p.v>=Math.abs(p.dv)||clear?.(p.y-Math.abs(p.dy)))return;
  const a=p.y-p.dy-surface(p.z-p.dz),b=p.y+p.dy-surface(p.z+p.dz);
  if(a>=0&&b>=0)return;
  const whole=a<=0&&b<=0;
  const f=whole?1:min(a,b)/(min(a,b)-max(a,b));
  const low=a<b?-1:1,hit=low*(1-f),rest=-low*f;
  const w=p.w+p.dw*hit,v=p.v+p.dv*hit;
  // The vertical component and unresolved velocity variance mix out.
  const variance=(p.dw*p.dw+p.dv*p.dv)*f*f/3;
  // The piece removed now owns a disjoint interval of release labels.
  const energy=.5*p.rate*f*(v*v+variance);
  if(p.strike){
    const center=p.label-.5*p.length*hit,half=.5*p.length*f;
    accept(p.z+p.dz*hit,p.rate*f,max(0,-v),w,energy,center-half,center+half);
  }else accept(p.z+p.dz*hit,p.rate*f,max(0,-v),w,energy);
  p.rate*=1-f;
  if(!p.rate)return;
  p.y+=p.dy*rest;p.z+=p.dz*rest;p.v+=p.dv*rest;p.w+=p.dw*rest;
  p.label-=.5*p.length*rest;
  p.length*=1-f;p.dy*=1-f;p.dz*=1-f;p.dv*=1-f;p.dw*=1-f;
}

export function makeDetached(nx,dt,dx,interval=dt,coupled=enableStrike){
  let stream=[];
  let exposed=[],prior;
  function start(frame){
    frame.released=0;frame.detachedZ=0;frame.recycled=0;frame.inFlight=0;frame.lost=0;
    frame.veil=[];
    if(coupled){
      frame.flight=[];
      frame.strikeLedger={applied:[0,0,0],received:[0,0],lost:[0,0],landed:0,lostRate:0,
        airborne:[0,0],airborneRate:0,disputed:0,events:0,struckRate:0,struckAcross:0};
    }
    frame.withdrawn=new Float32Array(nx);
    frame.retired=new Float64Array(nx).fill(-Infinity);
    prior=exposed;exposed=[];
  }
  function stockStep(frame,station,receiver,deposit){
    let n=0,i=-1,r;
    for(const p of stream){
      const j=Math.round(p.x/dx)-frame.left;
      if(j<1||j>=nx-1){
        frame.lost+=p.rate;frame.out+=p.rate;frame.outZ+=p.rate*p.w;
        continue;
      }
      if(j!==i){i=j;r=station(i)}
      land(p,dt,z=>receiver(p.x,z,r),(z,rate,vn,w,energy)=>{
        if(deposit(i,z,rate,vn,w,energy)){
          frame.recycled+=rate;frame.spent[i]+=rate*dt;
          frame.returned+=rate;frame.gridZ+=rate*w;
        }else{
          frame.lost+=rate;frame.out+=rate;frame.outZ+=rate*w;
        }
      });
      if(!p.rate)continue;
      const area=p.rate*dt;
      frame.aloft+=p.rate;frame.airZ+=p.rate*p.w;frame.inFlight+=p.rate;
      (frame.fans[i]??=[]).push(p.z,p.y,area,p.v,p.w);
      frame.veil.push(p.x,p.y,p.z+r.rz+r.shift,area*dx,p.label,p.v,p.w);
      stream[n++]=p;
    }
    stream.length=n;
  }
  return {
    reset(frame){stream=[];exposed=[];start(frame)},
    restore(saved){
      stream=(saved?.flight??[]).map(p=>({...p}));
      exposed=saved?.exposed??[];
    },
    save(frame){frame.exposed=exposed;},
    start,
    uncurl(frame,prev,i,old,r,feed,first,tip,used){
      const x=(frame.left+i)*dx,col=prior[old];
      const last=min(first,prev.time);
      let retired=prev.retired[old]??-Infinity;
      if(col){
        const begin=max(col.first,retired,frame.landed[i]);
        if(last>begin){
          retired=last;
          frame.withdrawn[i]+=dt*split(frame,stream,col,x,begin,last,dt,feed,interval,dx,coupled);
        }
      }
      frame.retired[i]=retired;
      if(tip>PI&&feed){
        const strength=exp(-((max(0,used-.55*r.h)/(.42*r.h))**2));
        exposed[i]={first:frame.time-(tip-PI)*jetTime(r),r:{...r},time:frame.time,strength};
      }
      return retired;
    },
    step(frame,station,receiver,deposit,events=[],surfaceAt,clearAt){
      if(!coupled)return stockStep(frame,station,receiver,deposit);
      const owners=ownerEvents(events);
      let n=0,i=-1,r;
      const survivors=[];
      const ledger=frame.strikeLedger;
      function log(v,amount,record){
        if(ledger){record[0]+=amount*(v.vx??0);record[1]+=amount*v.w;}
      }
      function miss(p,q,w){
        frame.lost+=q;frame.out+=q;frame.outZ+=q*w;
        if(ledger){ledger.lostRate+=q;log({...p,w},q,ledger.lost);}
      }
      function receive(p,i,z,rate,vn,w,energy,first,last){
        const receipt=globalThis[Symbol.for('detached-receiver.audit')]?.receipt;
        if(deposit(i,z,rate,vn,w,energy,p.vx??0)){
          frame.recycled+=rate;
          frame.spent[i]+=rate*dt;
          frame.returned+=rate;frame.gridZ+=rate*w;
          if(ledger){
            ledger.landed+=rate;
            log({...p,w},rate,ledger.received);
            if(p.struck){
              ledger.struckRate+=rate;
              if(Math.round(p.strike.x/dx)!==i+frame.left)ledger.struckAcross+=rate;
            }
          }
          if(receipt&&p.strike){
            const belt=i+frame.left,shift=p.x-.5*(p.x0+p.x1);
            receipt({time:frame.time,owner:p.strike.owner,first,last,
              x0:max(p.x0,(belt-.5)*dx-shift),x1:min(p.x1,(belt+.5)*dx-shift),
              x:p.x,column:belt,z,rate,vn,w,vx:p.vx??0,struck:!!p.struck});
          }
        }else miss(p,rate,w);
      }
      function keep(p){
        const j=Math.round(p.x/dx)-frame.left;
        if(j<1||j>=nx-1){miss(p,p.rate,p.w);return;}
        const area=p.rate*dt,chart=station(j);
        frame.aloft+=p.rate;frame.airZ+=p.rate*p.w;frame.inFlight+=p.rate;
        (frame.fans[j]??=[]).push(p.z,p.y,area,p.v,p.w);
        frame.veil.push(p.x,p.y,p.z+chart.rz+chart.shift,area*dx,p.label,p.v,p.w);
        if(ledger){
          frame.flight.push({...p});
          ledger.airborneRate+=p.rate;
          log(p,p.rate,ledger.airborne);
        }
        survivors[n++]=p;
      }
      for(const p of stream){
        const pulses=p.strike&&owners.get(p.strike.owner);
        if(p.struck||pulses?.length){
          const children=advanceStrike(p,frame.time-dt,frame.time,pulses??[],surfaceAt,
            (a,z,q,vn,w,e,first,last)=>{
              for(const [col,part] of returnColumns(a,dx)){
                const j=col-frame.left;
                if(j<1||j>=nx-1)miss(a,q*part,w);
                else receive(a,j,z,q*part,vn,w,e*part,first,last);
              }
            },
            (a,pulse)=>{
              const mass=a.rate*dt*dx*1025;
              for(let k=0;k<3;k++)ledger.applied[k]+=mass*pulse.dv[k];
            },clearAt);
          for(const child of children)keep(child);
          continue;
        }
        const j=Math.round(p.x/dx)-frame.left;
        if(j<1||j>=nx-1){miss(p,p.rate,p.w);continue;}
        if(j!==i){i=j;r=station(i);}
        land(p,dt,z=>receiver(p.x,z,r),(z,rate,vn,w,energy,first,last)=>receive(p,j,z,rate,vn,w,energy,first,last));
        if(p.rate)keep(p);
      }
      stream=survivors;
      if(ledger){
        const requested=[0,0,0];
        for(const event of events)for(const p of event.impulses)for(let k=0;k<3;k++)requested[k]+=p.impulse[k];
        ledger.events=events.length;
        ledger.disputed=Math.hypot(...requested.map((x,i)=>x-ledger.applied[i]));
      }
    }
  };
}


// The same within-tick geometry serves midpoint contact and rendering.
// Only the solver's call supplies a receiver callback that deposits water.
export function advanceStrike(p,start,through,pulses,surface,accept=null,applied,clear=null){
  let pieces=[{...p}],at=start;
  function advance(to){
    const elapsed=to-at;
    if(elapsed<=0)return;
    const alive=[];
    for(const tile of pieces){
      if(tile.vx)tile.x+=tile.vx*elapsed;
      land(tile,elapsed,z=>surface(to,tile.x,z),(z,q,vn,w,e,first,last)=>accept?.(tile,z,q,vn,w,e,first,last),
        clear?y=>clear(to,tile.x,y):null);
      if(tile.rate)alive.push(tile);
    }
    pieces=alive;
    at=to;
  }
  for(const event of pulses){
    advance(Math.min(through,event.time));
    pieces=pieces.flatMap(tile=>kick(tile,event.pulse,applied));
  }
  advance(through);
  return pieces;
}
