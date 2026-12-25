import assert from 'node:assert/strict';
import {wasm as trial} from '../native.js';
import {thrusterLayout,finArrayWet} from '../fin-array.js';
import {boardFins,finArea,tunedBoard} from '../hull.js';

const {abs,max}=Math,len=2.3,kg=88,I=.31*len/3,trim=.16,arm=(.31+.021*trim)*len;
const close=(a,b,tol=1e-10)=>assert(abs(a-b)<=tol,`${a} differs from ${b}`);
const fraction=f=>(f.port+f.center+f.starboard)/3;
const panels=f=>[f.advance,f.port,f.center,f.starboard];
const array=f=>[f.offset,f.portShift,f.centerShift,f.starboardShift];
const zeros=[0,0,0,0];
function sample(w,u,v,omega,f,arrayMode,current=0,quality=1){
  const forward=(u+current)-current,slip=(v-2*current)+2*current;
  w.physics_forces(0,0,0,0,len,kg,1,1,1,1,.38,trim,0,0,0,0,0,0,0,.06,0,.03,0,9.81,quality,
    0,omega,forward,0,slip,1,0,0,0,0,1,f?fraction(f):1,...(f?panels(f):zeros),...(f&&arrayMode?array(f):zeros));
  const o=new Float64Array(w.memory.buffer,w.physics_ptr(),84);
  return {force:o[19],moment:o[80]*I,individual:Array.from(o.slice(81,84)),all:Array.from(o),
    power:o[19]*v+o[80]*I*omega};
}

const sites=[
  {name:'fully wet',water:()=>.06},
  {name:'flat emergence',water:()=>-.056},
  {name:'stern emerged',water:(x,z,root)=>-.022+.36*(x-root)},
  {name:'stern immersed',water:(x,z,root)=>-.022-.36*(x-root)},
  {name:'bank and slope',water:(x,z)=>-.05+.5*z+.11*(x+.92)},
  {name:'fully dry',water:()=>-.3}
];
const rows=[];
let forces=0,maxMomentError=0,maxPowerError=0,maxPower=0;
for(const board of [{hull:2},{hull:7},tunedBoard({hull:3,length:3},{fins:3,lengthScale:1.1,beamScale:1.15,finScale:.75})]){
  const p=thrusterLayout(board);
  assert(p&&p.area>0&&p.centroid<0);
  for(let i=-240;i<=20;i++){
    const level=i/1000,project=.985;
    const resolved=finArrayWet(p,()=>level,project);
    close(fraction(resolved),finArea(board,level,level,.12,project),1e-10);
  }
  for(const entry of sites){
    const root=(p.center+p.side)/2;
    const head=(x,z)=>entry.water(x,z,root);
    const f=finArrayWet(p,head,Math.cos(.11));
    const mirror=finArrayWet(p,(x,z)=>head(x,-z),Math.cos(.11));
    close(f.port,mirror.starboard);close(f.center,mirror.center);close(f.starboard,mirror.port);
    if(entry.name==='fully wet'){
      assert.deepEqual([f.port,f.center,f.starboard,f.portShift,f.centerShift,f.starboardShift],[1,1,1,0,0,0]);
    }
    if(entry.name==='fully dry')assert.deepEqual([f.port,f.center,f.starboard],[0,0,0]);
    if(entry.name==='stern emerged')assert(f.center<f.port);
    if(entry.name==='stern immersed')assert(f.center>f.port);
    for(const u of [0,3,8,14])for(const v of [-2,-.65,0,.65,2])for(const yaw of [-3,-1.1,0,1.1,3]){
      const a=sample(trial,u,v,yaw,f,true);
      const nominal=sample(trial,u,v,yaw,f,false);

      const mirrored=sample(trial,u,-v,-yaw,mirror,true);
      close(a.force,-mirrored.force);close(a.moment,-mirrored.moment);
      close(a.individual[0],-mirrored.individual[2]);
      const shifted=sample(trial,u,v,yaw,f,true,4);
      close(shifted.force,a.force);close(shifted.moment,a.moment);
      const x0=-arm+f.advance/3;
      const fore=[x0+f.portShift,x0-f.advance+f.centerShift,x0+f.starboardShift];
      const exactMoment=fore.reduce((s,x,i)=>s+x*a.individual[i],0);
      const exactPower=fore.reduce((s,x,i)=>s+(v+x*yaw)*a.individual[i],0);
      close(a.individual.reduce((s,x)=>s+x,0),a.force);
      close(a.moment,exactMoment);
      close(a.power,exactPower);
      assert(a.power<=1e-10);
      maxMomentError=max(maxMomentError,abs(a.moment-exactMoment));
      maxPowerError=max(maxPowerError,abs(a.power-exactPower));
      maxPower=max(maxPower,a.power);
      if(yaw===0){
        close(a.force,nominal.force);
        if(entry.name==='fully wet')close(a.moment,nominal.moment);
      }
      if(entry.name==='fully dry')close(abs(a.force)+abs(a.moment),0);
      forces++;
    }
    if(board.hull===2){
      for(const u of [3,14])for(const [v,yaw] of [[.65,0],[.65,1.1],[0,3]]){
        const a=sample(trial,u,v,yaw,f,false),b=sample(trial,u,v,yaw,f,true);
        rows.push({condition:entry.name,u,v,yaw,area:[f.port,f.center,f.starboard],
          centroidShift:[f.portShift,f.centerShift,f.starboardShift],
          force:[a.force,b.force],moment:[a.moment,b.moment],power:[a.power,b.power],individual:b.individual});
      }
    }
  }
}
for(const count of [0,1]){
  const board=tunedBoard({hull:2},{fins:count});
  assert.equal(thrusterLayout(board),null);
  assert.equal(boardFins(2,{fins:count}).count,count);
}
assert(thrusterLayout({hull:2}));
console.log(JSON.stringify({forces,maxMomentError,maxPowerError,maxPower}));
