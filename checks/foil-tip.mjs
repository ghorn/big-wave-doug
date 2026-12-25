import assert from 'node:assert/strict';
import {Vector3} from '../vendor/three.module.min.js';
import {frame} from '../dynamics.js';
import {breaks,setBreak} from '../breaks.js';
import {seaHeight,presets} from '../conditions.js';
import {crissyLaunch} from '../strait.js';
import {openFoilTipDepth} from '../foil-tip.js';
import {wasm} from '../native.js';

const {sin,cos,abs,PI}=Math;
const dt=1/360;
const ramp=x=>{let s=Math.max(0,Math.min(1,x));return s*s*(3-2*s);};
const cases=[
  {site:'crissy',name:'Gate shoulder then recovery',start:crissyLaunch,phase:1.1,gateField:true,preset:1,
    span:1.22,mast:.97,side:-1,angle:.54},
  {site:'third',name:'Big ebb bank-in and repeated dips',start:[0,34],phase:1.4,preset:2,
    span:1.31,mast:1.05,side:1,angle:1.7},
  {site:'hookipa',name:'Shelf transit across swell and rewet',start:[3,46],phase:2.5,reef:true,preset:2,
    span:.72,mast:.67,side:-1,angle:2.2}
];
const out=[];
for(const {site,name,start,phase,preset,span,mast,side,angle,gateField,reef} of cases){
  const at=setBreak(breaks.find(b=>b.id===site).index);
  const weather={...presets(at)[preset].weather,...gateField&&{gateField},...reef&&{reef}};
  const values=[0,0,0],stats={peak:[0,0,0],sampleEnd:[0,0,0],onset:[null,null,null],
    maxOldError:0,maxNewError:0,sumOldError:0,sumNewError:0,maxOldRateError:0,maxNewRateError:0,
    selected:[]};
  for(let i=0;i<=6/dt;i++){
    const t=i*dt;
    const x=start[0]+7*cos(angle)*t,z=start[1]+7*sin(angle)*t;
    const q={x,a:-z/8,t:t+phase,weather};
    const f=frame(q);
    const nose=f.line.clone().multiplyScalar(cos(angle)).addScaledVector(f.up,sin(angle));
    const across=f.up.clone().multiplyScalar(cos(angle)).addScaledVector(f.line,-sin(angle));
    const pulseA=ramp((t-.5)/.48)*(1-ramp((t-1.3)/.6));
    const pulseB=ramp((t-2.0)/.27)*(1-ramp((t-2.45)/.47));
    const bank=.55*side*pulseA-.46*side*pulseB,depth=.32-.20*pulseA-.17*pulseB;
    const u=t<2.4?7.5:2.4+.5*sin(t);
    const left=across.clone().multiplyScalar(cos(bank)).addScaledVector(f.n,-sin(bank));
    const origin=f.p.clone().addScaledVector(nose,.02).addScaledVector(across,-mast*sin(bank))
      .addScaledVector(f.n,-depth);
    const point=new Vector3();
    let dense=Infinity;
    for(let j=0;j<=256;j++){
      point.copy(origin).addScaledVector(left,(j/256-.5)*span);
      dense=Math.min(dense,(seaHeight(point.x,point.z,q.t,weather)-point.y)*f.n.y);
    }
    const tip=openFoilTipDepth(f,nose,across,q.t,weather,bank,.02,depth,span,mast);
    const flat=depth-span*.5*abs(sin(bank));
    const targets=[flat,tip,dense].map(d=>wasm.foil_air_rate(d,u,0)/13);
    const rates=[flat,tip,dense].map((d,k)=>wasm.foil_air_rate(d,u,values[k]));
    const goldRateAtSameState=wasm.foil_air_rate(dense,u,values[2]);
    stats.maxOldRateError=Math.max(stats.maxOldRateError,
      abs(wasm.foil_air_rate(flat,u,values[2])-goldRateAtSameState));
    stats.maxNewRateError=Math.max(stats.maxNewRateError,
      abs(wasm.foil_air_rate(tip,u,values[2])-goldRateAtSameState));
    for(let k=0;k<values.length;k++){
      if(targets[k]>0)stats.onset[k]??=t;
      values[k]+=rates[k]*dt;
      stats.peak[k]=Math.max(stats.peak[k],values[k]);
      assert(values[k]>=0&&values[k]<=1);
    }
    stats.maxOldError=Math.max(stats.maxOldError,abs(values[0]-values[2]));
    stats.maxNewError=Math.max(stats.maxNewError,abs(values[1]-values[2]));
    stats.sumOldError+=abs(values[0]-values[2])*dt;
    stats.sumNewError+=abs(values[1]-values[2])*dt;
    if(i%90===0)stats.selected.push({t,bank,depth,tip:[flat,tip,dense],air:[...values],targets});
  }
  stats.sampleEnd=[...values];
  assert(stats.sumNewError<=stats.sumOldError+1e-12);
  out.push({site,name,weather,stats});
}
console.log(JSON.stringify(out,null,2));
