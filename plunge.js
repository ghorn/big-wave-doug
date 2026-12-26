import {carryJet,makeDetached,advanceStrike} from './detached.js';
import {enableStrike} from './detached-contact.js';
import {changedFrom,between,ownerEvents,strikeHistory} from './strike-history.js';
import {jetStrip} from './lip.js';
import {mix as blend} from './math.js';
// Local impact model for plunging crests. Work in metres, with X fixed
// along the beach and Z measured shoreward from the moving trough.
// The incoming swell is prescribed. The response to its jet is evolved.
import {wasm,begin,end} from './native.js';
import {rollerTop} from './whitewater.js';
import {selectedCrest} from './approach.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {beds} from './bathymetry.js';
import {swell} from './swell.js';
import {surgeActive} from './surge-option.js';
import {section,runAt,runout,smooth,flatWater,stepSlope,jetRun,jetPacket} from './shape.js';

const {PI,sqrt,cos,sin,exp,min,max,floor,abs}=Math;
const g=9.81;
export const HZ=20,dx=1.25,dz=.625,depth=1.85;
const dt=1/HZ,returnFlow=2.7;
const nz=49,zero=20,half=zero*dz; // Z = -12.5 ... 17.5
const calm={height:0,u:0,w:0,air:0};
const lowerFaceHeight=1-cos(1.35);
const blank={z:0,y:0,vn:0,reach:0,up:0,rate:0,energy:0};

export function baseAngle(z,r){
  // Lower, shoreward branch only, away from the vertical tangent.
  let a=min(1.35,-z/r.rz);
  for(let k=0;k<4;k++){
    const slope=r.rz*r.shape*cos(a)+(1-r.shape)*r.width+r.arc*cos(2*a)+r.bowl*sin(2*a)+stepSlope(a,r);
    a=min(1.35,max(0,a-(runAt(a,r)+z)/max(1,slope)));
  }
  return a;
}
function baseY(z,r){
  return z>=0?flatWater(z,r):r.h*(1-cos(baseAngle(z,r)));
}
// A falling parcel has age b*sqrt(1.16 h/g), free-fall Y and the
// fitted launch velocity in the crest frame. Find first water contact
// on that path. A caller may supply the detailed rendered profile instead.
export function jetLimit(r,water,tip){
  const b=r.edge-PI;
  if(b<1.22||r.spillAge!=null)return r.edge;
  const start=-runAt(PI,r);
  function gap(q){
    if(tip){
      const p=tip(PI+q);
      return p.y-water(p.z);
    }
    const z=start+jetRun(r,q);
    return r.h*(2-.58*q*q)-water(z);
  }
  if(gap(b)>=0)return r.edge;
  let lo=1.12,hi=b;
  for(let n=0;n<14;n++){
    const m=.5*(lo+hi);
    if(gap(m)>0)lo=m;else hi=m;
  }
  return PI+lo;
}
function bilinear(data,k,row,x,y){
  const a=data[k],b=data[k+row];
  return blend(a+(data[k+4]-a)*x,b+(data[k+row+4]-b)*x,y);
}
// The low layer is represented by vertical columns. Avoid reapplying it
// to the nearly vertical face, the ceiling or the back of the wave.
export function layerWeight(a){
  return 1-smooth((a-.75)/.85);
}
export function layerZ(a,r){
  return a<0?runout(a,r):-runAt(a,r);
}

// Near the leading edge of the bore, sample the moving water rather
// than the position of the undisturbed wave in the background.
export function roller(wave,a,r){
  if(a>=1.6||wave.developed<.48||activeBreak().shoreward)return calm;
  const weight=layerWeight(a),z=layerZ(a,r);
  const water=plunge(wave,true);
  let flow=water.sample(r.u,z);
  // The returning aerated bore pushes and entrains the hull. Its
  // visible height includes air, not an equivalent depth of dense water.
  const mix=smooth((rollerTop(r,water,z)-baseY(z,r))/.95);
  if(water.mixedColumn){
    const {gas,liquid}=water.mixedColumn(r.u,z);
    // The turbulence proxy also colors and drives the upper roller.
    // Identify just its lower-layer share for hydrostatic replacement.
    const voidFraction=gas>0?weight*gas/(liquid+gas):0;
    return {height:weight*flow.height,u:weight*flow.u,w:weight*(flow.w+2.4*mix),
      air:weight*(flow.air+(1-flow.air)*mix),voidFraction,lowerAir:weight*flow.air*(1-mix)};
  }
  if(mix)flow={height:flow.height,u:flow.u,w:flow.w+2.4*mix,air:flow.air+(1-flow.air)*mix};
  if(weight===1||flow===calm)return flow;
  return {height:flow.height*weight,u:flow.u*weight,w:flow.w*weight,air:flow.air*weight};
}
export function canLand(r){
  return r.spillAge==null&&r.edge>=PI+1.3;
}
export function contactEdge(r,s,alreadyCut=false){
  if(!carryJet&&!canLand(r))return r.edge;
  if(r.spillAge!=null||r.edge<=PI)return r.edge;
  const water=plunge(s,true);
  const free=carryJet&&!alreadyCut?water.attached(r):r.edge;
  const shell=free===r.edge?r:{...r,edge:free};
  return canLand(shell)?jetLimit(shell,z=>baseY(z,r)+water.height(r.u,z)):free;
}
function contact(r,water){
  if(r.edge<PI+1.3)return null;
  const hit=jetLimit(r,water);
  if(hit===r.edge)return null;
  const b=hit-PI,p=jetPacket(r,b);
  const z=-runAt(PI,r)+p.speed*p.age;
  const y=r.h*(2-.58*b*b);
  const vn=-p.vy,vz=p.speed;
  // Thickness at the foot is an effective water thickness, excluding
  // entrained air. Ramp the wet area as the rounded nose touches down.
  const wet=smooth((r.edge-hit)*1.16*r.h*b/.48);
  // Wet fraction models gradual entrainment across a rounded rim.
  // The subsequent sweep integrates this flux over material labels.
  const rate=wet*p.flux;
  if(rate<.0001)return null;
  // The spray sheet leaves with only part of the incoming energy.
  const up=vn*(.37+.065*r.cross),reach=vz+.215*vn;
  // Opposing wave momentum diverts part of the jet up the face.
  // Keep the two ballistic sheets within the available volume and energy.
  const back=.045+.41*r.cross;
  return {z,y,vn,vz,reach,up,rate,back,release:r.clock-p.age,energy:.5*rate*(vn*vn+vz*vz)};
}

export function launch(hit,inward){
  return inward?{v:hit.vn*(.355+.51*hit.back),w:-hit.vn*(.31+.42*hit.back),fraction:hit.back}:
    {v:hit.up,w:hit.reach,fraction:.24};
}
// Equivalent thickness of moving water intersecting a rider. Integrate
// the volume in each parcel over a Gaussian footprint. Y is the deck.
// A vertical jet presents a smaller target (shoulders) than a broadside.
function intercept(frame,x,z,y,height,motion,scale){
  const f=x/dx-frame.left,i=floor(f);
  if(i<0||i>=frame.sources.length-1)return 0;
  let total=0;
  for(let n=i;n<=i+1;n++){
    const hit=frame.sources[n],fan=frame.fans[n],weight=1-abs(f-n);
    if(hit&&abs(hit.z-z)<1.7&&y+height>=hit.y){
      const amount=weight*.31*hit.rate/hit.vn*exp(-.5*((z-hit.z)/.44)**2);
      total+=amount;
      if(motion)motion.v-=scale*amount*hit.vn;
    }
    if(!fan)continue;
    for(let k=0;k<fan.length;k+=5){
      const dy=fan[k+1]-y,dz=fan[k]-z;
      if(abs(dz)>2.4||dy<-.65||dy>height+.65)continue;
      const overlap=smooth((dy+.65)/.85)*smooth((height+.65-dy)/.85);
      const amount=weight*overlap*fan[k+2]*exp(-.5*(dz/.62)**2)/(.62*sqrt(2*PI));
      total+=amount;
      if(motion){
        motion.v+=scale*amount*fan[k+3];
        motion.w+=scale*amount*fan[k+4];
      }
    }
  }
  return total;
}
export function impactDepth(s,r){
  // Only the shallow-water chart ends at the vertical tangent.
  // The aerated return jet can still reach a rider high on the face.
  if(s.developed<.48||s.shoreward||s.backside||s.kick||(!r.broken&&s.a>=1.6))return 0;
  const z=layerZ(s.a,r),water=plunge(s,true);
  const y=r.h*(1-cos(max(0,s.a)))+flatWater(z,r)+layerWeight(s.a)*water.height(r.u,z)+s.gap;
  const height=.27+1.08*s.stand;
  const caught=max(0,min(height,rollerTop(r,water,z)-y));
  return (s.stand?water.intercept(r.u,z,y,height):0)+.14*caught;
}

// The preview holds the break in the display window. Play and replays
// always use ocean time, even when the board moves far from the peak.
function swellAt(time,preview){
  if(!preview)return swell(time,0);
  const t=time+1;
  return {t,developed:1,stage:'preview',height:activeBreak().meters,
    travel:1.54*time,pocket:5.35+.84*sin(t*.42)};
}
const index=(i,j)=>4*(i*nz+j);
function read(s,x,z,slot){
  const X=x/dx-s.left,Z=(z+half)/dz;
  const i=floor(X),j=floor(Z);
  if(i<0||i>=s.sources.length-1||j<0||j>=nz-1)return 0;
  return bilinear(s.grid,index(i,j)+slot,nz*4,Z-j,X-i);
}
function mixedField(s,x,z,values){
  const X=x/dx-s.left,Z=(z+half)/dz,i=floor(X),j=floor(Z);
  if(i<0||i>=s.sources.length-1||j<0||j>=nz-1)return 0;
  const k=i*nz+j,t=X-i;
  const lo=blend(values[k],values[k+nz],t),hi=blend(values[k+1],values[k+nz+1],t);
  return blend(lo,hi,Z-j);
}
function sourceAt(s,x){
  const q=x/dx-s.left,i=floor(q);
  if(i<0||i>=s.sources.length-1)return null;
  const a=s.sources[i],b=s.sources[i+1],f=q-i;
  if(!a&&!b)return null;
  const p=a||b,o=b||a;
  return {back:blend(p.back,o.back,f),z:blend(p.z,o.z,f),y:blend(p.y,o.y,f),vn:blend(p.vn,o.vn,f),
    reach:blend(p.reach,o.reach,f),up:blend(p.up,o.up,f),
    rate:blend((a||blank).rate,(b||blank).rate,f),energy:blend((a||blank).energy,(b||blank).energy,f)};
}

// A nonlinear shallow-water patch with open, damped boundaries. The
// four stored variables are surface elevation, X/Z current perturbations,
// and transported turbulence. Opt-in board reactions arrive with the
// water that physically leaves the detached sheet.
const cells=nz*112;
const gasBuffer=new Float32Array(wasm.memory.buffer,wasm.water_air_ptr(),3*cells);
const gasAudit=new Float64Array(wasm.memory.buffer,wasm.water_air_budget(),8);
const limits=new Float64Array(wasm.memory.buffer,wasm.released_ptr(),2*112);
function attached(a,b,r,f,nx){
  if(!a.retired||r.edge<=PI)return r.edge;
  const q=r.u/dx,i=floor(q);
  const j=i-a.left,k=i-b.left;
  const x=j>=0&&j<nx-1?a.retired:null,y=k>=0&&k<nx-1?b.retired:null;
  return wasm.attached_tip(r.edge,r.clock,r.h,
    x?x[j]:-Infinity,x?x[j+1]:-Infinity,y?y[k]:-Infinity,y?y[k+1]:-Infinity,q-i,f);
}
const waterBuffer=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*cells);
// The cached simulation frames outlive a draw. Only stage the two
// slices the mesh needs, and never overwrite them from a predictor.
const optics=new URLSearchParams(globalThis.location?.search);
export const bulkWater=optics.has('bulk');
export const ventRafts=bulkWater&&optics.get('ventRafts')!=='0';
const cloud=ventRafts?new Float32Array(wasm.memory.buffer,wasm.gas_slices(true),2*cells):null;
let priorA,priorB;
function visibleFrames(a,b,nx,f){
  if(a!==priorA){
    waterBuffer.set(a.grid);
    if(cloud){if(a.mixed)cloud.set(a.mixed.gas);else cloud.fill(0,0,cells)}
    priorA=a;
  }
  if(b!==priorB){
    waterBuffer.set(b.grid,4*cells);
    if(cloud){if(b.mixed)cloud.set(b.mixed.gas,cells);else cloud.fill(0,cells)}
    priorB=b;
  }
  if(a.retired){
    limits.set(a.retired);limits.set(b.retired,112);
  }
  const address=waterBuffer.byteOffset;
  return {a:address,b:address+16*cells,leftA:a.left,leftB:b.left,nx,f,detached:!!a.retired};
}
// The high fan comes out of the local landing flux. Divert only
// a fraction of the remaining mixing power. Relative weights and
// restitution are provisional. React half the shoreward velocity
// against the receiving water, accounting for the recoil energy.
const eject=[.68,.85,1.00];
const meanSquare=eject.reduce((sum,v)=>sum+v*v,0)/eject.length;
export function makePlunge(preview=false,feed=1,detach=carryJet,interval=dt,trackGas=bulkWater,gasSupply=1){
  const site=activeBreak(),highFan=surgeActive(site);
  // The fastest return takes about 3.5 s. Extend the trailing bank
  // by 32 columns so these parcels can land before it retires.
  const extra=highFan?32:0,nx=site.id==='wedge'?112:64+extra;
  const profile=beds[site.id].profile,speed=waveSpeed(site);
  const layer=waterBuffer.subarray(20*cells);
  // At fixed bed coordinates restrict the active layer to the water
  // actually available under the undisturbed receiving surface. The
  // launch wave supplies the rest state. The jet adds its own anomaly.
  // Keep short contact-only triangle detail out of the pressure model.
  function bedLayer(s,left,time){
    for(let i=0;i<nx;i++){
      const x=(left+i)*dx;
      let r;
      for(let j=0;j<nz;j++){
        const z=(j-zero)*dz;
        let h=profile(x,z+speed*time);
        if(h<depth){
          r??=section(x-s.travel,s,true,true,column);
          h+=baseY(z,r);
        }
        layer[i*nz+j]=min(depth,h);
      }
    }
  }
  const n=nx*nz;
  const J=new Float32Array(n),P=new Float32Array(n),D=new Float32Array(n),E=new Float32Array(n);
  const G=trackGas?new Float32Array(n):null;
  const coupled=enableStrike&&trackGas&&detach&&!preview;
  const X=coupled?new Float32Array(n):null;
  const nativeX=coupled?new Float32Array(wasm.memory.buffer,wasm.water_deposit_x_ptr(),cells):null;
  // Only the advance needs the previous liquid anomaly. Other
  // consumers including the landing solver read the expanded grid.
  const liquidAnomaly=G?new Float32Array(n):null;
  let gasPower=0,mixingPower=0;
  // Reservoir, depth-integrated pressure, momentum and turbulence sources.
  // Keep the integrated deposition independent of subcell impact position.
  const kernel=new Float64Array(nz);
  function deposit(i,z,q,vn,vz,energy,vx=0){
    const j0=zero+z/dz,k0=floor(j0);
    // A fast plunging jet spreads across the trough during mixing.
    // Estimate lateral spread from the impact speed over a short
    // entrainment time. Distribute the same flux over this wider patch.
    const width=Math.hypot(1.12,.051*vn/dz);
    const wing=Math.ceil(3.8*width);
    const lo=max(1,k0-wing),hi=min(nz-2,k0+wing);
    if(j0<.5||j0>nz-1.5)return false;
    // Discrete normalisation matters near the open boundary. Water
    // landing outside leaves the control volume, counted in frame.out.
    // Same bounded energy allocation as the previous foam-study.
    // Energy and rate are per unit width, divided by water density.
    const gas=G?gasSupply*min(.24*q,.10*energy/(g*depth)):0;
    const immersionPower=gas*g*depth;
    if(G){gasPower+=immersionPower;mixingPower+=energy}
    let sum=0;
    for(let j=lo;j<=hi;j++)sum+=kernel[j]=exp(-.5*((j-j0)/width)**2);
    for(let j=lo;j<=hi;j++){
      const w=kernel[j]/(sum*dz),k=i*nz+j;
      J[k]+=w*q;
      P[k]+=w*q*vn*.48;
      D[k]+=w*q*vz/depth;
      if(X&&vx)X[k]+=w*q*vx;
      E[k]+=w*(energy-immersionPower)*.29/depth;
      if(G)G[k]+=w*gas;
    }
    return true;
  }
  // Contact and return tests consume one column at a time. History
  // retains the resulting source terms only.
  const column={};
  const initial=preview?-40:0;
  const loose=detach?makeDetached(nx,dt,dx,interval,coupled):null;
  const receivers=Array.from({length:nx},()=>({}));
  const epochs=new Float64Array(nx);
  const previousStations=Array.from({length:nx},()=>({}));
  const previousEpochs=new Float64Array(nx);
  let airborne=[],ticks=[],first=initial,journal=null;
  // Fractional contact probes share immutable accepted-frame prefixes.
  // Repeated queries need only replay the new reactions for one owner.
  const flightMemo=new WeakMap();
  function save(frame){
    if(coupled){
      loose.save(frame);
      frame.rollers=airborne.map(p=>({...p}));
      frame.liquidState=liquidAnomaly.slice();
    }
    return frame;
  }
  function restore(frame){
    airborne=(frame?.rollers??[]).map(p=>({...p}));
    loose?.restore(frame);
    if(liquidAnomaly){
      if(frame?.liquidState)liquidAnomaly.set(frame.liquidState);
      else liquidAnomaly.fill(0);
    }
  }
  function fractionalStation(time,x,cache){
    let wave=cache.get(time);
    if(!wave){wave={s:swellAt(time,preview),stations:new Map()};cache.set(time,wave);}
    let r=wave.stations.get(x);
    if(!r){r=section(x-wave.s.travel,wave.s,true,false);wave.stations.set(x,r);}
    return r;
  }
  function fractionalSurface(prior,time,x,z,cache){
    return baseY(z,fractionalStation(time,x,cache))+read(prior,x,z,0);
  }
  const heightCaps=new WeakMap();
  function safelyAbove(prior,t,x,y,cache){
    let cap=heightCaps.get(prior);
    if(cap===undefined){
      cap=0;
      for(let k=0;k<prior.grid.length;k+=4)cap=max(cap,prior.grid[k]);
      heightCaps.set(prior,cap);
    }
    const r=fractionalStation(t,x,cache);
    // baseAngle clamps to 1.35; flatWater lies between zero and datum.
    // Bilinear interpolation cannot exceed the grid maximum.
    return y>max(0,r.datum,r.h*lowerFaceHeight)+cap+1e-8;
  }
  function step(prev,k){
    const time=k*dt,s=swellAt(time,preview);
    const left=floor((s.travel-s.pocket-45)/dx)-extra;
    const sources=new Array(nx).fill(null),grid=new Float32Array(n*4);
    const fans=new Array(nx),spent=new Float32Array(nx);
    // Latest deposited release label, at fixed beach x. When the bed
    // subsides the same parcel cannot hit it again.
    const landed=new Float64Array(nx).fill(-Infinity);
    const mixed=G?{gas:new Float32Array(n),liquid:new Float32Array(n),audit:null}:null;
    const risers=highFan?[]:null;
    const frame={left,risers:null,sources,grid,time,mixed,fans,spent,landed,pressure:null,incoming:0,returned:0,
      landing:0,aloft:0,out:0,inputZ:0,outZ:0,gridZ:0,airZ:0};
    if(!prev||s.developed<.48){
      // Retire the finite patch into the prescribed ocean. Report
      // any residual gas at teardown separately from physical venting.
      if(mixed&&prev?.mixed?.audit)mixed.retired=prev.mixed.audit.budget[6];
      liquidAnomaly?.fill(0);loose?.reset(frame);return save(frame)
    }
    loose?.start(frame);
    const reservoir=loose?frame.withdrawn:spent;
    // A cache only for the receiving surface at this time step. All
    // ballistic returns landing at a given beach x see the same water.
    epochs.fill(NaN);
    previousEpochs.fill(NaN);
    let prior;
    // Use the same fixed beach X for the moving parent's two snapshots.
    // The wet perturbation still belongs to the last accepted grid.
    function earlier(i){
      if(previousEpochs[i]!==k){
        prior??=swellAt(prev.time,preview);
        section((i+left)*dx-prior.travel,prior,true,false,previousStations[i]);
        previousEpochs[i]=k;
      }
      return previousStations[i];
    }
    function station(i){
      if(epochs[i]!==k){
        section((i+left)*dx-s.travel,s,true,false,receivers[i]);
        epochs[i]=k;
      }
      return receivers[i];
    }
    const surface=(x,z,r)=>baseY(z,r)+read(prev,x,z,0);
    J.fill(0);P.fill(0);D.fill(0);E.fill(0);X?.fill(0);
    if(G){G.fill(0);gasPower=mixingPower=0}
    const diff=left-prev.left,carried=airborne.length;
    // Displaced water changes the next contact height. Route a fraction
    // back into the air to land later, without adding that volume twice.
    for(let i=1;i<nx-1;i++){
      const x=(left+i)*dx,r=section(x-s.travel,s,false,true,column);
      // A column has a finite supply of ordered falling water.
      // Refill slowly in the absence of impact. The diminishing coherent
      // flux prevents a permanent jet in the spent foam far behind the lip.
      const used=(loose?prev.withdrawn:prev.spent)[i+diff]||0;
      reservoir[i]=used*exp(-dt/6);
      landed[i]=prev.landed[i+diff]??-Infinity;
      if(!feed)continue;
      if(loose)r.edge=attached(prev,prev,r,0,nx);
      const first=time-max(0,r.edge-PI)*sqrt(1.16*r.h/g);
      let retired=-Infinity;
      if(loose){
        spent[i]=(prev.spent[i+diff]||0)*exp(-dt/6);
        const tip=jetLimit(r,z=>surface(x,z,r));
        retired=loose.uncurl(frame,prev,i,i+diff,r,feed,first,tip,used);
      }
      if(!canLand(r))continue;
      const hit=contact(r,z=>surface(x,z,r));
      if(!hit)continue;
      const earliest=max(first,landed[i],retired);
      if(hit.release<=earliest)continue;
      // Integrate the mass between successive emission labels rather
      // than blindly adding an entire timestep at a moving contact.
      const duration=hit.release-earliest;
      landed[i]=hit.release;
      const volume=.42*r.h; // m³ per metre, tuned reservoir scale
      const strength=duration/dt*feed*exp(-((max(0,used-.55*r.h)/volume)**2));
      hit.rate*=strength;hit.energy*=strength;
      spent[i]+=hit.rate*dt;
      if(loose)reservoir[i]+=hit.rate*dt;
      sources[i]=hit;
      const q=hit.rate,loft=.24+hit.back;
      frame.incoming+=q;
      frame.inputZ+=q*hit.vz;
      let sprayZ=0,sprayPower=0;
      for(const inward of [true,false]){
        const {v,w,fraction}=launch(hit,inward);
        sprayZ+=q*fraction*w;
        const variance=inward&&hit.back>.10?2*.14**2/3:0;
        sprayPower+=.5*q*fraction*(v*v+w*w)*(1+variance);
        if(inward&&hit.back>.10){
          // The reflected crest throws a fan. A single speed would
          // leave holes on both sides of a razor-thin intersection.
          for(const factor of [.86,1,1.14]){
            airborne.push({x,z:hit.z,y:hit.y,v:v*factor,w:w*factor,rate:q*fraction/3});
          }
        }else airborne.push({x,z:hit.z,y:hit.y,v,w,rate:q*fraction});
      }
      // The outgoing fan is already carrying horizontal momentum.
      // Deposit the remainder once. Vertical momentum is reacted by
      // the bed and by a pressure proxy, not conserved in a 2D grid.
      let rest=q*(1-loft),remaining=q*hit.vz-sprayZ;
      let loss=max(0,hit.energy-sprayPower-.5*remaining*remaining/rest);
      if(highFan&&loss>0&&hit.vn>0){
        const w=hit.vz*.5,vertical=.5*hit.vn*hit.vn*meanSquare;
        const slip=.5*(w-remaining/rest)**2,budget=.08*loss/rest;
        // Divert fraction p such that p*(vertical + slip/(1-p))=budget.
        // The second term includes the horizontal recoil of the deposit.
        const root=sqrt((budget-vertical+slip)**2+4*vertical*slip);
        const p=min(.2,2*budget/(vertical+slip+budget+root));
        const diverted=p*rest;
        for(const factor of eject){
          airborne.push({x,z:hit.z,y:hit.y,v:hit.vn*factor,w,rate:diverted/eject.length,born:time-.5*dt});
        }
        rest-=diverted;
        remaining-=w*diverted;
        loss-=(vertical+slip/(1-p))*diverted;
      }
      if(deposit(i,hit.z,rest,hit.vn,remaining/rest,loss)){
        frame.landing+=rest;frame.gridZ+=remaining;
      }else{frame.out+=rest;frame.outZ+=remaining}
    }
    if(coupled){
      const pulses=between(journal,prev.time,time),profiles=new Map();
      loose.step(frame,station,surface,deposit,pulses,(t,x,z)=>fractionalSurface(prev,t,x,z,profiles),
        (t,x,y)=>safelyAbove(prev,t,x,y,profiles));
    }else loose?.step(frame,station,surface,deposit);
    // Solve a ballistic intersection over one liquid step. The primary
    // pass holds the previous displacement while the parent moves. For
    // secondary capture we have both the old and predicted displacements.
    function land(parcel,i,start,top,vertical,h,old,r,predicted){
      const {x,rate,w}=parcel;
      let lo=0,hi=h;
      for(let n=0;n<8;n++){
        const m=(lo+hi)*.5,z=start+w*m;
        let water;
        if(predicted){
          water=blend(surface(x,z,old),baseY(z,r)+read(frame,x,z,0),m/h);
        }else{
          const base=old?blend(baseY(z,old),baseY(z,r),m/h):baseY(z,r);
          water=base+read(prev,x,z,0);
        }
        if(top+m*(vertical-.5*g*m)>water)lo=m;
        else hi=m;
      }
      // The receiver evolves no vertical momentum. Return all water
      // and shoreward momentum. An ascending capture must not supply
      // downward impact pressure or an artificial mixing source.
      const down=max(0,g*hi-vertical);
      if(deposit(i,start+w*hi,rate,down,w,.5*rate*down*down)){
        frame.returned+=rate;frame.gridZ+=rate*w;
      }else{frame.out+=rate;frame.outZ+=rate*w}
    }
    let count=0,previous=0;
    for(let index=0;index<airborne.length;index++){
      const parcel=airborne[index],i=Math.round(parcel.x/dx)-left;
      if(i<1||i>=nx-1){frame.out+=parcel.rate;frame.outZ+=parcel.w*parcel.rate;continue}
      const h=index<carried?dt:.5*dt;
      const start=parcel.z,top=parcel.y,vertical=parcel.v;
      parcel.z+=parcel.w*h;
      parcel.y+=(parcel.v-.5*g*h)*h;parcel.v-=g*h;
      const r=parcel.v<0?station(i):null;
      if(r&&parcel.y<=surface(parcel.x,parcel.z,r)){
        const old=index<carried?earlier(i):null;
        const crossing=old&&top>surface(parcel.x,start,old);
        land(parcel,i,start,top,vertical,h,crossing?old:null,r,false);
      }else{
        airborne[count++]=parcel;
        if(index<carried)previous++;
      }
    }
    airborne.length=count;
    frame.pressure=P.slice();
    bedLayer(s,left,time);
    const observe=coupled?globalThis[Symbol.for('detached-receiver.audit')]:null;
    // Rising spray can meet a steeper, faster-rising surface. Predict
    // the liquid height with the ordinary discharges before returning
    // those packets. Recompute from the original water state only on
    // capture. Never feed back this correction into its own collision.
    function advance(observer){
      const t0=begin();
      waterBuffer.set(prev.grid,8*cells);
      waterBuffer.set(J,12*cells);waterBuffer.set(P,13*cells);
      waterBuffer.set(D,14*cells);waterBuffer.set(E,15*cells);
      if(mixed){
        for(let k=0;k<n;k++){
          if(!(J[k]>0))G[k]=0;
          waterBuffer[8*cells+4*k]=liquidAnomaly[k];
        }
        gasBuffer.set(prev.mixed.gas,0);
        gasBuffer.set(G,cells);
        observer?.input?.({time,left,nx,diff,dt,dx,dz,depth,g,flow:returnFlow,frame,X});
        if(nativeX&&journal){
          nativeX.set(X);
          wasm.water_step_air_deposit(nx,diff,dt,dx,dz,depth,g,returnFlow,true);
        }else wasm.water_step_air(nx,diff,dt,dx,dz,depth,g,returnFlow,true);
        observer?.output?.({time,left,nx});
        mixed.gas.set(gasBuffer.subarray(2*cells,2*cells+n));
        mixed.audit={budget:Array.from(gasAudit),gasPower,mixingPower};
      }else wasm.water_step(nx,diff,dt,dx,dz,depth,g,returnFlow,true);
      grid.set(waterBuffer.subarray(16*cells,16*cells+grid.length));
      if(mixed)for(let k=0;k<n;k++)grid[4*k]+=mixed.gas[k];
      end('water.flux',t0);
    }
    function overtaken(parcel){
      const {x,y,z,v,w}=parcel;
      if(v<0)return false;
      const i=Math.round(x/dx)-left,r=station(i);
      if(y>baseY(z,r)+read(frame,x,z,0))return false;
      // Backtrace the flight to the last accepted frame. Exclude
      // newborns and sheets still immersed at the start of the step.
      const old=earlier(i),start=z-w*dt,top=y-(v+.5*g*dt)*dt;
      if(top<=surface(x,start,old))return false;
      land(parcel,i,start,top,v+g*dt,dt,old,r,true);
      return true;
    }
    // Each return displaces the surface once. Resolve any further
    // interceptions from the same saved initial conditions. The number
    // of carried parcels decreases strictly with each additional solve.
    for(;;){
      advance(null);
      let kept=0;
      for(let index=0;index<previous;index++){
        const parcel=airborne[index];
        if(!overtaken(parcel))airborne[kept++]=parcel;
      }
      if(kept===previous)break;
      airborne.copyWithin(kept,previous);
      airborne.length-=previous-kept;
      previous=kept;
    }
    for(const parcel of airborne){
      const i=Math.round(parcel.x/dx)-left;
      frame.aloft+=parcel.rate;frame.airZ+=parcel.rate*parcel.w;
      if(parcel.born!==undefined)risers.push(parcel.x,parcel.y,parcel.z,
        parcel.rate*dt*dx,time-parcel.born,parcel.v,parcel.w);
      // Cross section of the airborne stream at this instant, for
      // sampling a finite-sized obstacle in the barrel.
      (fans[i]??=[]).push(parcel.z,parcel.y,parcel.rate*dt,parcel.v,parcel.w);
    }
    if(risers)frame.risers=new Float32Array(risers);
    // An external budget witness sees the accepted inputs only.
    if(observe)advance(observe);
    if(mixed)for(let k=0;k<n;k++){
      liquidAnomaly[k]=waterBuffer[16*cells+4*k];
      mixed.liquid[k]=max(0,layer[k]+liquidAnomaly[k]);
    }
    return save(frame);
  }
  // Retain recent frames for delayed spray launches, restarts and the
  // steering predictor. A rewind beyond the cache regenerates the ocean.
  function at(time,history=null,lookahead=true){
    while(history&&history.time>time+1e-10)history=history.previous;
    const q=max(0,time)*HZ,k=floor(q+(history?1e-10:0));
    if(coupled&&journal!==history){
      const changed=changedFrom(journal,history);
      journal=history;
      const invalid=Math.ceil(changed*HZ-1e-9)-first;
      if(invalid<ticks.length){
        if(invalid<=0){ticks=[];first=initial;}
        else ticks.length=invalid;
        restore(ticks.at(-1));
      }
    }
    if(k<first){
      ticks=[];first=initial;
      if(coupled)restore();
      else airborne=[];
    }
    const ahead=journal&&!lookahead?0:1;
    while(k+ahead>=first+ticks.length){
      ticks.push(step(ticks.at(-1),first+ticks.length));
      if(ticks.length>6*HZ){ticks.shift();first++}
    }
    // The contacted layer can contain new sources at the next boundary.
    // After a reaction, sample the last committed lower-water frame.
    const a=ticks[k-first],next=ticks[k-first+1]??a,phase=max(0,q-k);
    const b=journal?a:next,f=journal?0:phase;
    const historyAt=journal;
    let flightVeil;
    const profiles=new Map();
    function chartAt(t,x,z){return fractionalSurface(a,t,x,z,profiles);}
    function clearAt(t,x,y){return safelyAbove(a,t,x,y,profiles);}
    function receiverUpper(x,z0,z1){
      const wave=swellAt(time,preview),r=section(x-wave.travel,wave,true,false);
      // baseAngle clamps to 1.35 and the flat tidal term lies between
      // zero and datum. The sampled anomaly is piecewise linear in Z.
      const base=max(r.h*lowerFaceHeight,r.datum,0);
      let head=max(0,read(a,x,z0,0),read(a,x,z1,0));
      for(let z=Math.ceil(z0/dz)*dz;z<z1;z+=dz)head=max(head,read(a,x,z,0));
      return base+head;
    }
    function flight(bounds,edited){
      const whole=!bounds;
      const [left,right,y0,y1,z0,z1]=bounds??[-Infinity,Infinity,-Infinity,Infinity,-Infinity,Infinity];
      const events=ownerEvents(between(historyAt,a.time,time)),pieces=[];
      const h=max(0,time-a.time),groups=new Map();
      let cache=flightMemo.get(a);
      if(!cache){cache=new WeakMap();flightMemo.set(a,cache);}
      for(const p of a.flight){
        const key=p.strike.owner;
        if(edited&&!edited.has(key))continue;
        const changes=events.get(key)??[];
        const half=.5*(p.x1-p.x0);
        const group=groups.get(key)??{changes,source:[],reach:false};
        group.source.push(p);
        if(!group.reach){
          if(whole)group.reach=true;
          else{
            let xDrift=abs(p.vx??0)*h,yDrift=(abs(p.v)+.5*g*h+abs(p.dv))*h;
            let zDrift=(abs(p.w)+abs(p.dw))*h;
            for(const {time:t,pulse} of changes){
              const age=max(0,time-t);
              xDrift+=abs(pulse.dv[0])*age;yDrift+=abs(pulse.dv[1])*age;zDrift+=abs(pulse.dv[2])*age;
            }
            const minSpan=Math.hypot(p.dy,p.dz)-h*Math.hypot(p.dv,p.dw);
            const width=minSpan>0?(p.rate*dt*dx/(4*minSpan*half))/p.strike.fill:Infinity;
            yDrift+=abs(p.dy)+width;zDrift+=abs(p.dz)+width;
            group.reach=p.x+half+xDrift>=left&&p.x-half-xDrift<=right&&
              p.y+yDrift>=y0&&p.y-yDrift<=y1&&p.z+zDrift>=z0&&p.z-zDrift<=z1;
          }
        }
        groups.set(key,group);
      }
      for(const [key,{changes,source,reach}] of groups){
        if(!reach)continue;
        let live=source,start=a.time,index=0;
        // A pulse boundary is independent of the caller's query time.
        // Multiple tiles in one accepted load are saved together.
        for(let i=changes.length-1;i>=0;i--){
          const item=cache.get(changes[i].node)?.get(key);
          if(item){live=item;start=changes[i].time;index=i+1;break;}
        }
        while(index<changes.length){
          const event=changes[index],group=[];
          while(index<changes.length&&changes[index].node===event.node)group.push(changes[index++]);
          live=live.flatMap(p=>advanceStrike(p,start,event.time,group,chartAt,null,null,clearAt));
          start=event.time;
          const record=cache.get(event.node)??new Map();
          record.set(key,live);cache.set(event.node,record);
        }
        for(const p of live){
          const half=.5*(p.x1-p.x0),drift=abs(p.vx??0)*max(0,time-start);
          if(p.x+half+drift>=left&&p.x-half-drift<=right){
            pieces.push(...advanceStrike(p,start,time,[],chartAt,null,null,clearAt));
          }
        }
      }
      return pieces;
    }
    function value(u,z,slot){
      return blend(read(a,u,z,slot),read(b,u,z,slot),f);
    }
    function mixed(s,u){
      const x=u/dx-s.left,i=floor(x);
      return i>=0&&i+1<nx?blend(s.spent[i],s.spent[i+1],x-i):0;
    }
    return {time,q,first,ticks,
      ...(trackGas&&{mixedColumn(u,z){
        const liquid=blend(mixedField(a,u,z,a.mixed.liquid),mixedField(b,u,z,b.mixed.liquid),f);
        const gas=blend(mixedField(a,u,z,a.mixed.gas),mixedField(b,u,z,b.mixed.gas),f);
        return {liquid,gas};
      }}),
      get mesh(){return visibleFrames(a,b,nx,f)},
      attached:r=>attached(a,b,r,f,nx),
      ...(a.flight&&{strikeScene(bounds){
        const wave=swellAt(time,preview),active=new Map(),slices=new Map();
        const speed=waveSpeed(site);
        const [x0,x1,y0,y1,z0,z1]=bounds;
        for(const p of flight(bounds)){
          const span=Math.hypot(p.dy,p.dz),ny=p.dz/span,nz=-p.dy/span;
          const halfX=.5*(p.x1-p.x0);
          // Rate is normalized by the original column width. Once a
          // contact splits it across X, convert volume to thickness
          // using the piece's actual transverse width.
          const liquid=p.rate*dt*dx/(4*span*halfX),width=liquid/p.strike.fill;
          const left=p.x-halfX,right=p.x+halfX;
          if(left>x1||right<x0||p.y+abs(p.dy)+width<y0||p.y-abs(p.dy)-width>y1||
             p.z+abs(p.dz)+width<z0||p.z-abs(p.dz)-width>z1)continue;
          const sample={...p,span,ny,nz,liquid,width,speed,left,right,
            loY:p.y-abs(p.dy)+min(0,ny*width),hiY:p.y+abs(p.dy)+max(0,ny*width),
            loZ:p.z-abs(p.dz)+min(0,nz*width),hiZ:p.z+abs(p.dz)+max(0,nz*width)};
          for(let col=Math.round(left/dx);col<=Math.round(right/dx);col++){
            const pieces=active.get(col)??[];
            pieces.push(sample);active.set(col,pieces);
          }
        }
        return {active,
          receiverHeight(x,z){return chartAt(time,x,z);},receiverUpper,
          attachedStrip(x){
            if(slices.has(x))return slices.get(x);
            const r=section(x-wave.travel,wave,true,false);
            if(r.edge>PI)r.edge=attached(a,b,r,f,nx);
            const edge=canLand(r)?jetLimit(r,z=>baseY(z,r)+value(x,z,0)):r.edge;
            const slice=edge>PI&&r.breaking?{
              r,edge,strip:Float64Array.from(jetStrip(r,edge)),y0:2*r.h,z0:-runAt(PI,r)
            }:null;
            slices.set(x,slice);
            return slice;
          }
        };
      }}),
      get strikeVeil(){
        if(!historyAt||!a.flight)return null;
        if(flightVeil)return flightVeil;
        const edited=new Set();
        for(let node=historyAt;node;node=node.previous){
          for(const pulse of node.impulses)edited.add(pulse.owner);
        }
        // Unaffected foam keeps its original frame blend. Edited owners
        // instead publish the one actual fractional-flight sample.
        function unchanged(frame){
          const rows=[];
          for(let i=0;i<frame.flight.length;i++){
            if(!edited.has(frame.flight[i].strike.owner)){
              const k=7*i;
              for(let j=0;j<7;j++)rows.push(frame.veil[k+j]);
            }
          }
          return rows;
        }
        const exact=[],wave=swellAt(time,preview);
        for(const p of flight(null,edited)){
          const r=section(p.x-wave.travel,wave,true,false);
          exact.push(p.x,p.y,p.z+r.rz+r.shift,p.rate*dt*dx,p.label,p.v,p.w);
        }
        flightVeil={exact,a:unchanged(a),b:unchanged(next),phase};
        return flightVeil;
      },
      mixed:u=>blend(mixed(a,u),mixed(b,u),f),
      pressure(u,z){
        const q=(s)=>{
          if(!s.pressure)return 0;
          const x=u/dx-s.left,y=z/dz+zero,i=floor(x),j=floor(y);
          if(i<0||j<0||i>=nx-1||j>=nz-1)return 0;
          const a=i*nz+j,b=a+nz,p=s.pressure;
          return blend(blend(p[a],p[a+1],y-j),blend(p[b],p[b+1],y-j),x-i);
        };
        return blend(q(a),q(b),f);
      },
      intercept(u,z,y,height,motion){
        if(motion)motion.v=motion.w=0;
        const amount=blend(intercept(a,u,z,y,height,motion,1-f),intercept(b,u,z,y,height,motion,f),f);
        if(motion&&amount){motion.v/=amount;motion.w/=amount}
        return amount;
      },
      height:(u,z)=>value(u,z,0),
      // The mesh needs only the two surface channels, once per vertex.
      contains:u=>u>=min(a.left,b.left)*dx&&u<(max(a.left,b.left)+nx-1)*dx,
      skin(u,z,weight,out){
        out.air=out.height=0;
        if(z<=-half||z>=(nz-zero-1)*dz)return;
        out.height=weight*value(u,z,0);
        out.air=weight*(1-exp(-value(u,z,3)*.57));
      },
      sample(u,z){
        if(z<=-half||z>=(nz-zero-1)*dz)return calm;
        const air=1-exp(-value(u,z,3)*.57);
        return {height:value(u,z,0),u:value(u,z,1),w:value(u,z,2),air};
      },
      source(u,age=0){
        const stamp=q-age*HZ,lo=floor(stamp),j=lo-first;
        if(j<0||j>=ticks.length-1)return null;
        const p=sourceAt(ticks[j],u),o=sourceAt(ticks[j+1],u),s=stamp-lo;
        if(!p&&!o)return null;
        const v=p||o,w=o||p;
        return {back:blend(v.back,w.back,s),z:blend(v.z,w.z,s),y:blend(v.y,w.y,s),vn:blend(v.vn,w.vn,s),
          reach:blend(v.reach,w.reach,s),up:blend(v.up,w.up,s),
          rate:blend((p||blank).rate,(o||blank).rate,s),energy:blend((p||blank).energy,(o||blank).energy,s)};
      },
      risersA:a.risers,risersB:b.risers,
      veilA:a.veil,veilB:b.veil,phase:f,frame:a};
  }
  return {at};
}
let site,model,previewModel,recent,incident,highSplash;
export function plunge(s,physics=false){
  const selected=activeBreak();
  if(selected.open||selected.shoreward)return null;
  const draw=selectedCrest(selected),splash=surgeActive(selected);
  if(site!==selected||incident!==draw||highSplash!==splash){
    site=selected;incident=draw;highSplash=splash;
    model=previewModel=recent=null;
  }
  const preview=s.stage==='preview',time=s.t-1;
  let history=preview?null:s.strikeHistory??strikeHistory(s);
  // A scrub can carry the future journal from a checkpoint. No source
  // query can see a reaction after its own render or physics clock.
  while(history&&history.time>time+1e-10)history=history.previous;
  const lookahead=!physics||!history;
  if(recent&&recent.preview===preview&&recent.time===time&&recent.history===history&&recent.lookahead===lookahead)
    return recent;
  const solver=preview?(previewModel??=makePlunge(true)):(model??=makePlunge());
  recent=solver.at(time,history,lookahead);
  recent.preview=preview;recent.history=history;recent.lookahead=lookahead;
  return recent;
}
