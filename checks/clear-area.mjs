import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {sections} from '../foil.js';
import {foilBlade,frontBlade} from '../foil-geometry.js';
import {density,g} from '../draft.js';

const rad=Math.PI/180, {abs,cos,hypot,max,min,sin,sqrt,PI}=Math;
const near=(a,b,tol=1e-11)=>assert(abs(a-b)<tol,`${a} != ${b}`);
const foil=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32);
const loads=new Float64Array(wasm.memory.buffer,wasm.foil_budget_ptr(),94);
const iq={span:.9,chord:.125,area:.08,mast:1.011};
const h105={span:.949,chord:.125,area:.09317,mast:1.011};
const stock={...sections.front,mast:.85};
const tail={...sections.tail,mast:.85};

function sliceFraction(depth, halfChordProj, halfThicknessProj) {
  const large=max(halfChordProj,halfThicknessProj),small=min(halfChordProj,halfThicknessProj);
  const d=abs(depth),sgn=depth<0?-1:depth>0?1:0;
  if(d>=large+small)return .5+.5*sgn;
  if(d<=large-small)return .5+sgn*d/(2*large);
  return .5+sgn*(.5-(large+small-d)**2/(8*small*large));
}
function reference(depth,pitch,bank,sec,thickness,n){
  const root=4*sec.area/(PI*sec.span),dy=sec.span/n;
  const t=.5*root*thickness*abs(cos(pitch)*cos(bank));
  let wetted=0, full=0;
  for(let i=0;i<n;i++){
    const u=(i+.5)/n*2-1;
    const c=root*sqrt(1-u*u);
    const wet=sliceFraction(depth-u*sec.span*.5*sin(bank),.5*c*abs(sin(pitch)),t);
    wetted+=wet*c*dy;
    full+=c*dy;
  }
  return wetted/full;
}

let coarse=0,fine=0,worst=0,count=0;
const clear=wasm.foil_clear_area;
for(const sec of [stock,tail,iq,h105,{span:1.3,area:.18}])for(const pitch of [0,.07,.19,.35])
  for(const bank of [0,.04,.22,.63,.95])for(const ratio of [-1.5,-.5,-.12,-.067,0,.02,.068,.13,.4,1.5]){
    const c=4*sec.area/(PI*sec.span),depth=ratio*c;
    const x=clear(depth,pitch,bank,sec.span,sec.area,.14);
    assert(x>=0&&x<=1);
    near(x,clear(depth,-pitch,-bank,sec.span,sec.area,.14));
    near(x+clear(-depth,pitch,bank,sec.span,sec.area,.14),1);
    const a=reference(depth,pitch,bank,sec,.14,2048);
    const b=reference(depth,pitch,bank,sec,.14,32768);
    coarse=max(coarse,abs(x-a));fine=max(fine,abs(x-b));worst=max(worst,abs(a-b));
    count++;
  }
assert(fine<5e-6);
near(clear(0,0,0,stock.span,stock.area,.14),.5);
near(clear(0,0,0,stock.span,stock.area,0),.5);
near(clear(-.4,0,0,stock.span,stock.area,.14),0);
near(clear(.03,0,0,stock.span,stock.area,.14),1);
const artProfile=Math.max(...Array.from({length:4096},(_,i)=>{
  const a=i/4096*PI;
  return (foilBlade(frontBlade,0,0,a)[1]-foilBlade(frontBlade,0,0,-a)[1])/frontBlade.chord;
}));

function run(sec,hc,heel,incidence,enabled,{speed=7,air=0,mixture=1,pitchRate=0,side=0,yawRate=0}={}){
  const bank=heel*rad,pitch=incidence*rad,depth=hc*sec.chord;
  // Offset by the exact prescribed pitch at the front center.
  // In the rotating-flow test the no-lateral-force bank setup is
  // retained and the inflow comes from the specified rigid yaw rate.
  const sn=sin(bank),cs=cos(bank);
  const deck=sec.mast*cs-depth-.02*sin(pitch);
  wasm.foil_budget_enable(true);
  const solve=enabled?wasm.foil_hydro_clear_span:wasm.foil_hydro_custom;
  solve(.5*density,speed,0,0,yawRate,side,bank/.78,0,1,deck,mixture,g,0,0,g,1,1,1,pitch,pitchRate,air,0,0,0,
    0,0,0,mixture,0,0,0,mixture,false,0,sec.area,sec.span,sec.chord,sec.mast,.026);
  wasm.foil_budget_enable(false);
  near(foil[6],bank);
  near(foil[8],depth);
  const records=[0,16,32,48,64].map(i=>{
    const force=Array.from(loads.subarray(i,i+3)),relative=Array.from(loads.subarray(i+3,i+6));
    const relativeWork=force.reduce((sum,x,j)=>sum+x*relative[j],0);
    const drag=loads.subarray(i+8,i+15).reduce((a,b)=>a+b,0);
    return {force,relativeWork,drag,workResidual:relativeWork+drag};
  });
  const [mast,front,stabilizer]=records;
  const q=.5*density*speed**2*sec.area;
  return {CL:(sn*front.force[1]+cs*front.force[2])/q,CD:-front.force[0]/q,
    area:foil[4],airRate:foil[26],mast,front,stabilizer,records,vector:Array.from(foil),
    frontDepth:foil[8],stabilizerPitchMoment:foil[11]};
}

const list=[
  {name:'IQFoil level h/c=1',geo:iq,hc:1,heel:0,alpha:4,ratio:.89,referenceH:6},
  {name:'IQFoil level h/c=.25',geo:iq,hc:.25,heel:0,alpha:4,ratio:.64,referenceH:6},
  {name:'IQFoil wet-after-acceleration case',geo:iq,hc:.875,heel:20,alpha:4,CL:.40,referenceH:6},
  {name:'H105 level shallow Fig.4 shallow end (graph estimate)',geo:h105,hc:.125,heel:0,alpha:4,ratio:.32/.56,referenceH:6.5},
  {name:'H105 below lift plateau',geo:h105,hc:2,heel:0,alpha:2,referenceH:6.5},
  {name:'H105 same fully wet heeled, Fig.8/9 regime',geo:h105,hc:4,heel:50,alpha:2,referenceH:6.5},
  {name:'H105 partial heel, low incidence',geo:h105,hc:.5,heel:28,alpha:2,referenceH:6.5},
  {name:'H105 partial extreme heel, low incidence',geo:h105,hc:1,heel:50,alpha:2,referenceH:6.5},
];
const concise=(x,deep)=>({CL:x.CL,CD:x.CD,ratio:x.CL/deep.CL,areaWithPressure:x.area,airRate:x.airRate});
const tanks=list.map(t=>{
  const deep=run(t.geo,t.referenceH,t.heel,t.alpha,false);
  const a=run(t.geo,t.hc,t.heel,t.alpha,false),b=run(t.geo,t.hc,t.heel,t.alpha,true);
  near(a.airRate,b.airRate);
  return {...t,deepCL:deep.CL,stock:concise(a,deep),clear:concise(b,deep)};
});
const publishedHc=[.66,1.30,1.90,2.44,2.91,3.29];
const holds=[10,20,30,40,50,60].map((heel,i)=>{
  const spanProjection=.5*h105.span*sin(heel*rad), thick=.07*(4*h105.area/(PI*h105.span))*cos(heel*rad);
  return {heel,measuredPlanformCrossing:publishedHc[i],planform:spanProjection/h105.chord,
    envelope:(spanProjection+thick)/h105.chord,
    areaAtCrossing:clear(h105.chord*publishedHc[i],0,heel*rad,h105.span,h105.area,.14)};
});

const control={maxWork:0,passes:0};
for(const heel of [0,20,-40,60])for(const hc of [-.4,.18,.5,1.1,2.5,8])
  for(const air of [0,.31,.85])for(const mixture of [0,.62,1]){
    const setup={speed:7,pitchRate:.12,air,mixture,yawRate:.25};
    const a=run(stock,hc,heel,3,false,setup),b=run(stock,hc,heel,3,true,setup);
    near(a.airRate,b.airRate);
    assert.deepEqual(a.mast,b.mast);
    assert(b.records.every(r=>r.drag>=0));
    if(hc===8)assert.deepEqual(a,b);
    if(mixture===0)assert(b.records.every(r=>r.force.every(x=>abs(x)<1e-12)));
    control.maxWork=max(control.maxWork,...b.records.map(r=>abs(r.workResidual)));
    control.passes++;
  }
assert(control.maxWork<1e-8);
// Density and the front-only air factor multiply a fixed geometrical
// fraction. They contribute no extra wetting or trim coefficient.
const raw=run(stock,.3,27,6,true);
const foamed=run(stock,.3,27,6,true,{mixture:.62});
const aired=run(stock,.3,27,6,true,{air:.73});
const both=run(stock,.3,27,6,true,{air:.73,mixture:.62});
near(foamed.CL/raw.CL,.62);
near(aired.CL/raw.CL,1-.68*.73);
near(both.CL/raw.CL,.62*(1-.68*.73));
const aeration={raw:concise(raw,raw),foamed:concise(foamed,raw),aired:concise(aired,raw),both:concise(both,raw)};
const limitedThickness=[];
for(const heel of [0,20,50])for(const hc of [.02,.125,.25,.5,1,2]){
  const args=[hc*stock.chord,6*rad,heel*rad,stock.span,stock.area];
  limitedThickness.push({hc,heel,thin:clear(...args,0),H105:clear(...args,.126),art:clear(...args,.14)});
}
console.log({count,coarse,fine,worst,artProfile,control});
