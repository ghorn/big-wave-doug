// Compare with vertical water columns through the actual superellipse,
// independent of the solver's 1 mm horizontal slicing and 14 heights.
// These are geometric tests, not wave, planing or free-surface data.
import assert from 'node:assert/strict';
import {localSupport,railPower,outline,railStations,splitSupport,tunedBoard,waterline} from '../hull.js';

function columns(sections){
  const bottom=sections.find(s=>s[0]===0)[2],p=2/railPower;
  const list=[];
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],b=sections[i],len=b[0]-a[0],n=Math.ceil(len/.008);
    for(let j=0;j<n;j++){
      const [x,w,r,y]=a.map((v,k)=>v+(b[k]-v)*(j+.5)/n);
      const dz=2*w/96;
      for(let k=0;k<96;k++){
        const z=(k+.5)*dz-w,half=r*(1-Math.abs(z/w)**p)**(1/p);
        list.push([x,z,bottom+y-half,2*half,len/n*dz]);
      }
    }
  }
  return list;
}
const fields=[
  (x,z)=>.036+.048*x,
  (x,z)=>.052-.077*x,
  (x,z)=>.025+.19*z,
  (x,z)=>.044+.31*z-.052*x,
  (x,z)=>.052-.044*x*x+.062*x*z,
  (x,z)=>.009+.073*Math.exp(-(((x-.18-.4*z)/.47)**2)),
];
let n=0,baseErr=0,localErr=0,baseMoment=0,localMoment=0;
for(const hull of [0,1,2,3,7]){
  for(const design of [null,{lengthScale:.94,beamScale:1.08,rockerScale:.71,foamScale:.89}]){
    const {sections,half}=outline(hull,design),board=tunedBoard({hull},design);
    const arms=railStations(board),arm=arms.reduce((a,b)=>a+b)/7;
    const cells=columns(sections);
    let prior=0;
    for(let mm=-20;mm<=340;mm++){
      const flat=waterline(board,mm/1000),r=localSupport(board,Array(14).fill(mm/1000),arm);
      assert(Math.abs(flat.volume-r.volume)<1e-13&&Math.abs(flat.moment-r.moment)<1e-13);
      assert(r.volume>=prior-1e-14&&Math.abs(r.volumeArm)<1e-12);
      prior=r.volume;
    }
    for(const f of fields){
      let exact=0,first=0,sum=0,side=0,total=0,lever=0;
      const depths=[];
      for(const [x,z,low,h,area] of cells){
        const volume=area*Math.max(0,Math.min(h,f(x,z)-low));
        exact+=volume;first+=z*volume;
      }
      for(let j=-3;j<=3;j++){
        const x=j*.27*half,z=arms[j+3],weight=1-.055*j*j;
        const left=f(x,z),right=f(x,-z);
        depths.push(left,right);
        sum+=weight*(left+right);side+=weight*(left-right);total+=2*weight;lever+=2*weight*z;
      }
      const a=lever/total,old=splitSupport(board,sum/total,side/total,a);
      const r=localSupport(board,depths,a);
      const flip=localSupport(board,depths.map((_,i)=>depths[i^1]),a);
      assert(Math.abs(r.volume-flip.volume)<1e-13&&Math.abs(r.volumeArm+flip.volumeArm)<1e-13);
      assert(r.volume>=0&&r.volume<=prior+1e-13&&Math.abs(r.volumeArm)<=a);
      baseErr+=Math.abs(old.volume-exact);localErr+=Math.abs(r.volume-exact);
      baseMoment+=Math.abs(old.volume*old.volumeArm-first);localMoment+=Math.abs(r.volume*r.volumeArm-first);
      n++;
    }
  }
}
console.log({n,baseLitres:baseErr*1000/n,localLitres:localErr*1000/n,baseMoment:baseMoment/n,localMoment:localMoment/n});
assert(localErr<baseErr&&localMoment<baseMoment);

// Perturb all strips together, including knots, deck and dry endpoints.
// A direct load derivative should be continuous with the integrated area.
let worstSlope=0,states=0;
for(const hull of [0,1,2,3,7]){
  const board={hull},arm=railStations(board)[3],eps=1e-8;
  for(const offset of [0,.000414])for(let mm=-20;mm<=344;mm+=2){
    const pose=Array.from({length:14},(_,i)=>mm/1000+offset+(i%2?-.006:.006)+.003*(Math.floor(i/2)-3));
    const sample=a=>localSupport(board,pose.map(z=>z+a),arm);
    const row=sample(0),a=sample(eps),b=sample(-eps);
    const slope=(a.volume-b.volume)/(2*eps);
    worstSlope=Math.max(worstSlope,Math.abs(slope-row.waterplane));
    assert(row.waterplane>=0);
    states++;
  }
}
console.log({states,worstSlope});
assert(worstSlope<2e-6);
