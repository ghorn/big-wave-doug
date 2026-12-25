import {readFileSync,writeFileSync} from 'node:fs';
import {breaks,setBreak} from '../breaks.js';
import {setSetup,defaultSetup} from '../conditions.js';
import {poseRider} from '../display.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {outline} from '../hull.js';
import {fixedStep,simulationHz} from '../clock.js';
import {Group} from '../vendor/three.module.min.js';

import {hasSets} from '../arrival.js';

const args=process.argv.slice(2),second=args.includes('--second');
const stem=second?'second':'adjacent';
const board=locals[second?0:2];
const maxPhase=12,sampleEvery=4,takeHz=simulationHz/sampleEvery;
const {sections}=outline(board.hull),i=sections.findIndex(row=>row[0]>=0);
const [ax,,ar,az]=sections[i-1], [bx,,br,bz]=sections[i];
const keel=(ar-az)+(br-bz-ar+az)*(-ax)/(bx-ax);
const takeoffStations={
  blacks:.67, swamis:1.10, pipeline:.96, wedge:.72,
  mavericks:1.62, teahupoo:.81, nazare:1.85, jaws:1.525,
};
const keys=['lean','brace','trim','armSweep','twist','separation','crouch','roll','pitch','stand','grab','effort','stroke','turnInput'];
const round=x=>Math.round(x*10000)/10000;
function simulate(site,plan,record=false){
  const rider=makeRide(false,board,plan);
  let caughtAt=null,standingAt=null,finish=null,exit=null;
  const frames=[],group=new Group(),model={group,rig:{hull:{keel}},update(pose){
    frames.push([...pose.balance?.toArray()??[0,1,0],...keys.map(k=>pose[k]??0),+(!rider.gap&&rider.rawLoad>0),+pose.riding].map(round));
  }};
  for(let i=0;rider.t-1<maxPhase;i++){
    if(rider.end||rider.kick||rider.backside){
      exit=rider.end||'left face';
      break;
    }
    if(record&&i%sampleEvery===0){
      poseRider(rider,model,undefined);
      frames.at(-1).unshift(...[
        group.position.x+rider.travel, group.position.y, group.position.z,
        ...group.quaternion.toArray(), rider.position.x, rider.position.z,
      ].map(round));
    }
    const before=rider.caughtAt?rider.elapsed-rider.caughtAt:0;
    const pop=!!rider.caughtAt&&!rider.wantStand&&before>=plan.pop;
    const steer=rider.caughtAt&&rider.turn<plan.target&&before>=plan.pop+.20?.65*site.hand:0;
    ride(rider,fixedStep,steer,!rider.caughtAt,pop);
    if(rider.caughtAt&&caughtAt===null)caughtAt=rider.t-1;
    if(rider.stand>=.94&&standingAt===null)standingAt=rider.t-1;
    if(rider.stand>=.94&&!rider.end&&!rider.kick&&!rider.backside)finish=rider.t-1;
  }
  const standing=finish===null?0:finish-standingAt;
  return {plan,caughtAt,standingAt,standing,exit,travel:rider.travel-plan.x,frames};
}

const chosen={},tested={},reuse=args.includes('--plans');
const filter=args.filter(arg=>!arg.startsWith('--'));
const plans=reuse?JSON.parse(readFileSync(new URL(`./${stem}-plans.json`,import.meta.url),'utf8')):null;
for(const site of breaks.filter(b=>!b.open&&(!second||hasSets(b))&&(!filter.length||filter.includes(b.id)))){
  setBreak(site.index);
  setSetup({...defaultSetup(site),gear:'surf',launch:'paddle'},true);
  if(reuse){
    const plan=plans[site.id];
    if(!plan)throw new Error('No saved launch plan for '+site.id);
    const take=simulate(site,plan,true);
    if(take.standing<2||take.travel<9||take.frames.some(row=>!row.every(Number.isFinite)))
      throw new Error('Saved launch plan failed on '+site.id+'; the previous take asset is unchanged');
    chosen[site.id]=take;
    console.log(site.id,take.standing.toFixed(2)+' s standing');
    continue;
  }
  const matches=[];
  for(const x of [24,32,43]){
    for(const a of [-.27,0,.27].map(d=>takeoffStations[site.id]+d)){
      for(const turn of site.shoreward?[-1.3,-1.50]:[-1.10,-.82]){
        const sample=simulate(site,{x,a,lead:2.9,speed:1.45,turn,pop:.11,target:site.shoreward?-.97:-.30});
        if(sample.standing>2&&sample.travel>9)matches.push(sample);
      }
    }
  }
  matches.sort((a,b)=>b.standing-a.standing);
  tested[site.id]={hits:matches.length,best:matches.slice(0,3).map(({frames,...summary})=>summary)};
  let best=matches[0];
  // Prefer the nearest safe launch, provided it offers a comparable ride.
  if(best)best=matches.find(candidate=>candidate.plan.x===24&&candidate.standing>best.standing-1.8)??best;
  if(best){
    const {frames,...summary}=simulate(site,best.plan,true);
    for(const row of frames)if(!row.every(Number.isFinite))throw new Error('Nonfinite frame at '+site.id);
    chosen[site.id]={...summary,frames};
  }
  console.log(site.id,JSON.stringify(tested[site.id]),best?.plan);
}

if(!filter.length){
  const rows=Object.values(chosen);
  if(rows.length<2)throw new Error('Fewer than two usable runs');
  writeFileSync(new URL(`../${stem}-takes.js`,import.meta.url),
    '// Generated with node checks/adjacent-generate.js --plans'+(second?' --second':'')+'.\nexport const takeHz='+takeHz+';\nexport const takeKeys='+JSON.stringify(keys)+';\nexport const takes={\n'+
      Object.entries(chosen).map(([site,{frames,...summary}])=>'  '+site+': '+JSON.stringify(summary).slice(0,-1)+',"frames":[\n'+frames.map(row=>'    '+JSON.stringify(row)).join(',\n')+'\n  ]}').join(',\n')+'\n};\n');
  if(!reuse){
    writeFileSync(new URL(`./${stem}-search.json`,import.meta.url),JSON.stringify(tested,null,2)+'\n');
    writeFileSync(new URL(`./${stem}-plans.json`,import.meta.url),
      JSON.stringify(Object.fromEntries(Object.entries(chosen).map(([site,{plan}])=>[site,plan])),null,2)+'\n');
  }
}
