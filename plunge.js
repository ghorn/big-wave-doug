import {carryJet,makeDetached} from './detached.js';
import {mix as blend} from './math.js';
// Local impact model for plunging crests. Work in metres, with X fixed
// along the beach and Z measured shoreward from the moving trough.
// The incoming swell is prescribed. The response to its jet is evolved.
import {wasm,begin,end} from './native.js';
import {rollerTop} from './whitewater.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {beds} from './bathymetry.js';
import {swell} from './swell.js';
import {section,runAt,runout,smooth,flatWater,stepSlope,jetRun,jetPacket} from './shape.js';

const {PI,sqrt,cos,sin,exp,min,max,floor,abs}=Math;
const g=9.81;
export const HZ=20,dx=1.25,dz=.625,depth=1.85;
const dt=1/HZ,returnFlow=2.7;
const nz=49,zero=20,half=zero*dz; // Z = -12.5 ... 17.5
const calm={height:0,u:0,w:0,air:0};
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
  const water=plunge(wave);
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
  const water=plunge(s);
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
  const z=layerZ(s.a,r),water=plunge(s);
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
// and a transported turbulent energy proxy. No board data enters here.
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
let priorA,priorB;
function visibleFrames(a,b,nx,f){
  if(a!==priorA){waterBuffer.set(a.grid);priorA=a}
  if(b!==priorB){waterBuffer.set(b.grid,4*cells);priorB=b}
  if(a.retired){
    limits.set(a.retired);limits.set(b.retired,112);
  }
  const address=waterBuffer.byteOffset;
  return {a:address,b:address+16*cells,leftA:a.left,leftB:b.left,nx,f,detached:!!a.retired};
}
export const bulkWater=new URLSearchParams(globalThis.location?.search).has('bulk');
export function makePlunge(preview=false,feed=1,detach=carryJet,interval=dt,trackGas=bulkWater,gasSupply=1){
  const site=activeBreak(),nx=site.id==='wedge'?112:64;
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
  // Only the advance needs the previous liquid anomaly. Other
  // consumers including the landing solver read the expanded grid.
  const liquidAnomaly=G?new Float32Array(n):null;
  let gasPower=0,mixingPower=0;
  // Reservoir, depth-integrated pressure, momentum and turbulence sources.
  // Keep the integrated deposition independent of subcell impact position.
  const kernel=new Float64Array(nz);
  function deposit(i,z,q,vn,vz,energy){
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
      E[k]+=w*(energy-immersionPower)*.29/depth;
      if(G)G[k]+=w*gas;
    }
    return true;
  }
  // Contact and return tests consume one column at a time. History
  // retains the resulting source terms only.
  const column={};
  const initial=preview?-40:0;
  const loose=detach?makeDetached(nx,dt,dx,interval):null;
  const receivers=Array.from({length:nx},()=>({}));
  const epochs=new Float64Array(nx);
  const previousStations=Array.from({length:nx},()=>({}));
  const previousEpochs=new Float64Array(nx);
  let airborne=[],ticks=[],first=initial;
  function step(prev,k){
    const time=k*dt,s=swellAt(time,preview);
    const left=floor((s.travel-s.pocket-45)/dx);
    const sources=new Array(nx).fill(null),grid=new Float32Array(n*4);
    const fans=new Array(nx),spent=new Float32Array(nx);
    // Latest deposited release label, at fixed beach x. When the bed
    // subsides the same parcel cannot hit it again.
    const landed=new Float64Array(nx).fill(-Infinity);
    const mixed=G?{gas:new Float32Array(n),liquid:new Float32Array(n),audit:null}:null;
    const frame={left,sources,grid,time,mixed,fans,spent,landed,pressure:null,incoming:0,returned:0,
      landing:0,aloft:0,out:0,inputZ:0,outZ:0,gridZ:0,airZ:0};
    if(!prev||s.developed<.48){
      // Retire the finite patch into the prescribed ocean. Report
      // any residual gas at teardown separately from physical venting.
      if(mixed&&prev?.mixed?.audit)mixed.retired=prev.mixed.audit.budget[6];
      liquidAnomaly?.fill(0);loose?.reset(frame);return frame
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
    J.fill(0);P.fill(0);D.fill(0);E.fill(0);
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
      const rest=q*(1-loft),remaining=q*hit.vz-sprayZ;
      const loss=max(0,hit.energy-sprayPower-.5*remaining*remaining/rest);
      if(deposit(i,hit.z,rest,hit.vn,remaining/rest,loss)){
        frame.landing+=rest;frame.gridZ+=remaining;
      }else{frame.out+=rest;frame.outZ+=remaining}
    }
    loose?.step(frame,station,surface,deposit);
    let count=0;
    for(let index=0;index<airborne.length;index++){
      const parcel=airborne[index],i=Math.round(parcel.x/dx)-left;
      if(i<1||i>=nx-1){frame.out+=parcel.rate;frame.outZ+=parcel.w*parcel.rate;continue}
      const h=index<carried?dt:.5*dt;
      const start=parcel.z,top=parcel.y,vertical=parcel.v;
      parcel.z+=parcel.w*h;
      parcel.y+=(parcel.v-.5*g*h)*h;parcel.v-=g*h;
      const r=parcel.v<0?station(i):null;
      if(r&&parcel.y<=baseY(parcel.z,r)+read(prev,parcel.x,parcel.z,0)){
        const {rate,w}=parcel;
        // Intersect the ballistic return against the same displaced
        // receiving surface before handing it back to the grid.
        // Carried parcels with an air-to-water bracket meet a moving
        // surface. A newborn or already immersed parcel has no such
        // bracket and retains the endpoint deposition convention.
        const old=index<carried?earlier(i):null;
        const crossing=old&&top>baseY(start,old)+read(prev,parcel.x,start,0);
        let lo=0,hi=h;
        for(let n=0;n<8;n++){
          const m=(lo+hi)*.5,z=start+w*m;
          const water=crossing?blend(baseY(z,old),baseY(z,r),m/h):baseY(z,r);
          if(top+m*(vertical-.5*g*m)>water+read(prev,parcel.x,z,0))lo=m;
          else hi=m;
        }
        const z=start+w*hi,v=vertical-g*hi;
        if(deposit(i,z,rate,max(0,-v),w,.5*rate*v*v)){
          frame.returned+=rate;frame.gridZ+=rate*w;
        }else{frame.out+=rate;frame.outZ+=rate*w}
      }else{
        frame.aloft+=parcel.rate;frame.airZ+=parcel.rate*parcel.w;
        airborne[count++]=parcel;
        // Cross section of the airborne stream at this instant, for
        // sampling a finite-sized obstacle in the barrel.
        (fans[i]??=[]).push(parcel.z,parcel.y,parcel.rate*dt,parcel.v,parcel.w);
      }
    }
    airborne.length=count;
    frame.pressure=P.slice();
    // Rust advances the HLL carrier or the HLLC mixture
    // in the translating trough. Fast bores subcycle within the tick.
    const t0=begin();
    bedLayer(s,left,time);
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
      wasm.water_step_air(nx,diff,dt,dx,dz,depth,g,returnFlow,true);
      mixed.gas.set(gasBuffer.subarray(2*cells,2*cells+n));
      mixed.audit={budget:Array.from(gasAudit),gasPower,mixingPower};
    }else wasm.water_step(nx,diff,dt,dx,dz,depth,g,returnFlow,true);
    grid.set(waterBuffer.subarray(16*cells,16*cells+grid.length));
    if(mixed)for(let k=0;k<n;k++){
      liquidAnomaly[k]=grid[4*k];
      mixed.liquid[k]=max(0,layer[k]+grid[4*k]);
      grid[4*k]+=mixed.gas[k];
    }
    end('water.flux',t0);
    return frame;
  }
  // Retain recent frames for delayed spray launches, restarts and the
  // steering predictor. A rewind beyond the cache regenerates the ocean.
  function at(time){
    const q=max(0,time)*HZ,k=floor(q),f=q-k;
    if(k<first){ticks=[];airborne=[];first=initial}
    while(k+1>=first+ticks.length){
      ticks.push(step(ticks.at(-1),first+ticks.length));
      if(ticks.length>6*HZ){ticks.shift();first++}
    }
    const a=ticks[k-first],b=ticks[k-first+1];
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
      veilA:a.veil,veilB:b.veil,phase:f,frame:a};
  }
  return {at};
}
let site,model,previewModel,recent;
export function plunge(s){
  const selected=activeBreak();
  if(selected.open||selected.shoreward)return null;
  if(site!==selected){
    site=selected;
    model=previewModel=recent=null;
  }
  const preview=s.stage==='preview',time=s.t-1;
  if(recent&&recent.preview===preview&&recent.time===time)return recent;
  const solver=preview?(previewModel??=makePlunge(true)):(model??=makePlunge());
  recent=solver.at(time);
  recent.preview=preview;
  return recent;
}
