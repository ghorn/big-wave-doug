// A material strip leaves the prescribed crest if the root retracts
// faster than the oldest label makes contact. The attached jet remains
// kinematic. Follow the released water in the local trough coordinates.
import {jetTime,jetPacket,rootHeight,rootSpeed,runAt} from './shape.js';
const {PI,min,max,exp}=Math;
export const carryJet=new URLSearchParams(globalThis.location?.search).has('carryJet');

// Midpoint quadrature sets the volume and center momentum. Integrate the
// ends of the label interval, retaining their mean velocity exactly. This
// gives a continuous wet fraction at the receiver, even if the center of
// an interval crosses the grid surface between two simulation frames.
function split(frame,stream,old,x,first,last,dt,feed,interval){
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
    stream.push({x,label,y,z,v,w,rate,dy:v*.5*length,dz:p.stretch*.5*length,dw,dv,length});
    frame.incoming+=rate;frame.inputZ+=rate*w;
    frame.released+=rate;frame.detachedZ+=rate*w;
    total+=rate;
  }
  return total;
}

// Cut the segment against a linear reconstruction of signed clearance
// at its endpoints. Either end may touch first on a steep receiver.
export function land(p,dt,surface,accept){
  const g=9.81;
  p.z+=p.w*dt;p.y+=(p.v-.5*g*dt)*dt;p.v-=g*dt;
  p.dy+=p.dv*dt;p.dz+=p.dw*dt;
  if(p.v>=Math.abs(p.dv))return;
  const a=p.y-p.dy-surface(p.z-p.dz),b=p.y+p.dy-surface(p.z+p.dz);
  if(a>=0&&b>=0)return;
  const whole=a<=0&&b<=0;
  const f=whole?1:min(a,b)/(min(a,b)-max(a,b));
  const low=a<b?-1:1,hit=low*(1-f),rest=-low*f;
  const w=p.w+p.dw*hit,v=p.v+p.dv*hit;
  // The vertical component and unresolved velocity variance mix out.
  const variance=(p.dw*p.dw+p.dv*p.dv)*f*f/3;
  accept(p.z+p.dz*hit,p.rate*f,max(0,-v),w,.5*p.rate*f*(v*v+variance));
  p.rate*=1-f;
  if(!p.rate)return;
  p.y+=p.dy*rest;p.z+=p.dz*rest;p.v+=p.dv*rest;p.w+=p.dw*rest;
  p.label-=.5*p.length*rest;
  p.length*=1-f;p.dy*=1-f;p.dz*=1-f;p.dv*=1-f;p.dw*=1-f;
}

export function makeDetached(nx,dt,dx,interval=dt){
  const stream=[];
  let exposed=[],prior;
  function start(frame){
    frame.released=0;frame.detachedZ=0;frame.recycled=0;frame.inFlight=0;frame.lost=0;
    frame.veil=[];frame.withdrawn=new Float32Array(nx);
    frame.retired=new Float64Array(nx).fill(-Infinity);
    prior=exposed;exposed=[];
  }
  return {
    reset(frame){stream.length=0;exposed=[];start(frame)},
    start,
    uncurl(frame,prev,i,old,r,feed,first,tip,used){
      const x=(frame.left+i)*dx,col=prior[old];
      const last=min(first,prev.time);
      let retired=prev.retired[old]??-Infinity;
      if(col){
        const begin=max(col.first,retired,frame.landed[i]);
        if(last>begin){
          retired=last;
          frame.withdrawn[i]+=dt*split(frame,stream,col,x,begin,last,dt,feed,interval);
        }
      }
      frame.retired[i]=retired;
      if(tip>PI&&feed){
        const strength=exp(-((max(0,used-.55*r.h)/(.42*r.h))**2));
        exposed[i]={first:frame.time-(tip-PI)*jetTime(r),r:{...r},time:frame.time,strength};
      }
      return retired;
    },
    step(frame,station,receiver,deposit){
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
  };
}
