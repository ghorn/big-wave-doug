// Nose coordinate, half beam, half thickness and rocker in metres.
// The renderer and the displacement calculation share the same loft.
export const railPower=.78;
export function outline(variant,design=null){
  if(design&&variant!==4){
    const {half,sections}=outline(variant);
    const {lengthScale:l=1,beamScale:w=1,foamScale:r=1,rockerScale:h=1}=design;
    return {half:half*l,sections:sections.map(([x,z,d,y])=>[x*l,z*w,d*r,y*h])};
  }
  // High-volume 9′4″ gun. A pulled-in pin tail and extra nose rocker.
  if(variant===7)return {half:1.4224,sections:[
    [-1.4224,.015,.014,.068],[-1.395,.045,.019,.064],[-1.308,.078,.025,.056],
    [-1.13,.137,.034,.038],[-.89,.189,.039,.022],[-.6,.237,.044,.008],
    [-.32,.261,.046,.002],[0,.273,.047,0],[.26,.272,.046,.003],
    [.58,.252,.044,.014],[.85,.214,.039,.037],[1.07,.161,.033,.071],
    [1.26,.092,.026,.119],[1.38,.034,.016,.163],[1.4224,.005,.01,.183]
  ]};
  if(variant===6)return {half:.43,sections:[
    [-.43,.172,.024,.006],[-.35,.194,.027,.002],[-.21,.215,.0275,0],
    [0,.23,.0275,0],[.24,.222,.0275,.003],[.36,.196,.026,.012],
    [.42,.155,.023,.033],[.43,.125,.021,.041]
  ]};
  if(variant===4)return {half:.975,sections:[
    [-.975,.19,.044,.033],[-.92,.274,.056,.017],[-.75,.32,.064,.008],
    [-.46,.355,.069,.002],[0,.37,.07,0],[.36,.356,.068,.008],
    [.64,.319,.064,.028],[.8,.257,.054,.067],[.925,.145,.042,.114],
    [.975,.008,.032,.14]
  ]};
  const uncle=variant===3,reef=variant===1;
  const half=[1.10,1.03,1.15,1.50][variant];
  const sections=[
    ...(uncle ? [
      [-1.5,.097,.022,.067],[-1.486,.135,.026,.065],[-1.413,.169,.03,.058],
      [-1.26,.20,.034,.05],[-1,.238,.036,.032],[-.80,.264,.038,.017]
    ] : reef ? [
      [-1.03,.181,.020,.036],[-.941,.199,.03,.032],[-.805,.229,.036,.016]
    ] : [
      [-half,.018,.020,.06],[-half+.031,.076,.026,.053],[-half+.093,.121,.031,.038],
      [-.88,.165,.036,.024],[-.76,.193,.038,.015]
    ]),
    [-.60,uncle ? .282 : reef ? .251 : .22,.040,.008],
    [-.32,uncle ? .289 : reef ? .262 : .231,.042,.002],[0,uncle ? .293 : reef ? .266 : .237,.043,0],
    [.38,uncle ? .287 : reef ? .251 : .231,.041,.007],[.6,uncle ? .281 : reef ? .223 : .214,.039,.017],
    ...(uncle ? [
      [.9,.262,.036,.03],[1.18,.237,.032,.047],[1.33,.207,.028,.066],[1.41,.17,.026,.084],
      [1.463,.119,.022,.104],[1.49,.065,.019,.112],[1.50,.005,.016,.116]
    ] : reef ? [
      [.752,.192,.033,.036],[.899,.139,.028,.064],[.976,.078,.024,.095],
      [1.019,.033,.018,.119],[half,.003,.013,.124]
    ] : [
      [.76,.176,.034,.044],[.9,.13,.029,.075],[half-.07,.082,.024,.119],
      [half-.026,.036,.017,.158],[half,.005,.009,.175]
    ])
  ];
  return {half,sections};
}

// Fin sections from tip to root [height, half chord, half width, rake].
// Share these dimensions between the rendered loft and the loading model.
export function finPlan(uncle,veteran){
  const rows=[[uncle?-.215:-.145,.008,.003,-.143],[-.128,.035,.005,-.117],
    [-.082,.059,.008,-.064],[-.022,.084,.009,-.01],[.045,.083,.009]];
  return {rows,offset:uncle?0:veteran?.102:.134,side:veteran?.39:.301};
}
const fins=[finPlan(false,false),finPlan(false,true),finPlan(true,false)];
// Clip the piecewise-linear chord at the waterline, normalising by
// the area below the keel plane. We retain the existing, uncalibrated
// effective fin force at planing draft and exclude the mounting tabs.
function planArea(rows,level){
  let area=0;
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],height=Math.min(level,b[0])-a[0];
    if(height<=0)break;
    area+=height*(2*a[1]+(b[1]-a[1])*height/(b[0]-a[0]));
  }
  return area;
}
// Raked fins scale about the keel so changing the depth does not also
// move the root. The stock force is for the original fin cluster.
export function boardFins(hull,design){
  const stock=fins[hull===3?2:hull===7?1:0];
  const original=stock.offset?3:1;
  if(!design)return {...stock,count:original,factor:1};
  const count=design.fins??original;
  const base=count===1?fins[2]:fins[hull===7?1:0];
  const depth=design.finScale??1,keel=-.043;
  const rows=base.rows.map(([y,...rest])=>[keel+(y-keel)*(y<keel?depth:1),...rest]);
  const factor=count*planArea(rows,keel)/(original*planArea(stock.rows,keel));
  return {...base,count,rows,offset:base.offset*(design.beamScale??1),factor};
}
export function tunedBoard(board,design){
  if(!design)return board;
  const hull=board.hull??2,fins=boardFins(hull,design);
  return {...board,hull,design,fins,length:(board.length??2.3)*(design.lengthScale??1)};
}
export function finArea(board,left,right,arm,cosBank){
  if(board.fins?.count===0)return 0;
  const {rows,offset}=board.fins||fins[board.hull===3?2:board.hull===7?1:0];
  const level=(left+right)*.5;
  const delta=offset*(left-right)*.5/arm;
  if(level>=Math.abs(delta))return 1;
  // The last paired rail probes give the local cross-slope of the
  // water at the tail. Axis origin is the board center, not the keel.
  const keel=-.043,total=planArea(rows,keel);
  const wet=d=>planArea(rows,keel+Math.min(0,d)/cosBank)/total;
  const center=wet(level);
  return offset?(center+wet(level-delta)+wet(level+delta))/3:center;
}

// Per-fin planform wetness for the experimental thruster solver.
export function finPanels(board,left,right,arm,cosBank){
  const plan=board.fins||fins[board.hull===3?2:board.hull===7?1:0];
  if(!plan.offset||board.fins?.count===0)return;
  const {rows,offset,side}=plan;
  const level=(left+right)*.5,delta=offset*(left-right)*.5/arm;
  const advance=side-.20;
  if(level>=Math.abs(delta))return {port:1,center:1,starboard:1,advance};
  const keel=-.043,total=planArea(rows,keel);
  const wet=d=>planArea(rows,keel+Math.min(0,d)/cosBank)/total;
  return {port:wet(level+delta),center:wet(level),starboard:wet(level-delta),advance};
}

// Slice the level hull at 1 mm intervals. Integrate transverse strips
// along its length, then area with depth. Ignore fins and the fish notch.
// I = integral of z² dA over the waterplane, about the longitudinal axis.
const tables=[];
const fitted=new WeakMap();
function custom(board){
  let table=fitted.get(board);
  if(!table){
    table={slices:slices(board.hull,board.design),arms:railWidths(board.hull,board.design)};
    fitted.set(board,table);
  }
  return table;
}
// Passing a positive transverse count also integrates the sectional
// waterplane, first moment and transverse second moment. The regular
// level-hull lookup is independent of this subdivision.
function slices(variant,design=null,across=0){
  const {sections,half}=outline(variant,design);
  const middle=sections.find(([x])=>x===0);
  const keel=middle[2]-middle[3],deck=middle[2]+middle[3]+keel;
  const rows=1+Math.ceil(1000*Math.max(...sections.map(([,,r,h])=>keel+r+h)));
  const area=new Float64Array(rows),moment=new Float64Array(rows);
  const volume=new Float64Array(rows),patch=new Float64Array(rows);
  const strips=Array.from({length:7*across},()=>({
    area:new Float64Array(rows),arm:new Float64Array(rows),moment:new Float64Array(rows),
    first:new Float64Array(rows),volume:new Float64Array(rows)
  }));
  const power=2/railPower;
  for(let i=1;i<sections.length;i++){
    const [x0,w0,r0,h0]=sections[i-1],[x,w,r,h]=sections[i];
    const n=Math.ceil((x-x0)/.025),dx=(x-x0)/n;
    for(let k=0;k<n;k++){
      const u=(k+.5)/n,W=w0+(w-w0)*u,R=r0+(r-r0)*u,H=keel+h0+(h-h0)*u;
      // Assign each loft sample to the closest fore-aft probe,
      // extending the last two cells to the actual nose and tail.
      const ix=across?Math.max(0,Math.min(6,Math.round((x0+u*(x-x0))/(.27*half))+3)):0;
      for(let j=Math.ceil((H-R)*1000);j<(H+R)*1000;j++){
        const b=W*Math.max(0,1-Math.abs((.001*j-H)/R)**power)**(1/power);
        // In each horizontal cut, divide the half beam into strips
        // and intersect each one with the loft up to its actual edge.
        // Mirror only when sampling the local elevations at runtime.
        for(let z=0;z<across;z++){
          const inner=W*z/across,outer=Math.min(b,W*(z+1)/across);
          if(inner>=outer)break;
          const t=strips[across*ix+z];
          t.area[j]+=dx*(outer-inner);
          t.arm[j]+=dx*(outer*outer-inner*inner)/2;
          t.moment[j]+=dx*(outer**3-inner**3)/3;
        }
        area[j]+=2*dx*b;
        moment[j]+=2/3*dx*b**3;
      }
    }
  }
  // Pressure can act on the whole immersed underside even as the deck
  // starts to go under and the actual waterplane narrows again.
  const peak=Math.max(...area);
  for(let i=1;i<rows;i++){
    volume[i]=volume[i-1]+.0005*(area[i]+area[i-1]);
    patch[i]=Math.max(patch[i-1],area[i]/peak);
  }
  // Retain the sampled waterplane and its moment for integration
  // between rows. Their trapezoids give the cumulative table at knots.
  for(const t of strips)for(let i=1;i<rows;i++){
    t.volume[i]=t.volume[i-1]+.0005*(t.area[i-1]+t.area[i]);
    t.first[i]=t.first[i-1]+.0005*(t.arm[i-1]+t.arm[i]);
  }
  return {volume,moment,patch,deck,radius:middle[1],rows,strips};
}
const blend=(a,i,u)=>a[i]+(a[i+1]-a[i])*u;
// Reclining lounge. Model the longitudinal chambers as elliptical tubes
// with a common seam height. Clip the outer chambers to the same rounded
// corners as the deck. Ignore the pillow, welds and local fabric flex.
export const loungeHull={half:.825,beam:.43,radius:.08,corner:.13,channels:5};
export function loungeHalfLength(z){
  const {half,beam,corner}=loungeHull;
  const outside=Math.max(0,Math.abs(z)-beam+corner);
  return half-corner+Math.sqrt(Math.max(0,corner*corner-outside*outside));
}
function loungeSlices(){
  const {beam,radius,channels}=loungeHull;
  const rows=Math.round(2000*radius)+1;
  const volume=new Float64Array(rows),moment=new Float64Array(rows),patch=new Float64Array(rows);
  const strips=128,width=2*beam/channels,dz=width/strips;
  for(let ch=0;ch<channels;ch++)for(let j=0;j<strips;j++){
    const u=(j+.5)/strips,z=(ch+u)*width-beam;
    const dy=radius*Math.sqrt(1-(2*u-1)**2),dA=2*loungeHalfLength(z)*dz;
    for(let i=1;i<rows;i++){
      const level=.001*i-radius;
      volume[i]+=dA*Math.max(0,Math.min(2*dy,dy+level));
      if(Math.abs(level)<dy){
        moment[i]+=z*z*dA;
        patch[i]+=dA;
      }
    }
  }
  const peak=Math.max(...patch);
  for(let i=1;i<rows;i++)patch[i]=Math.max(patch[i-1],patch[i]/peak);
  return {volume,moment,patch,deck:2*radius,radius:beam,rows};
}
export function waterline(board,depth){
  if(board.body){
    // Smooth immersed volume of the swimmer, including lungs and fins.
    const deck=.16,u=Math.max(0,Math.min(1,depth/deck));
    return {deck,radius:.19,volume:.085*u*u*(3-2*u),patch:Math.sqrt(u),moment:0};
  }
  const k=board.float?8:board.hull??2;
  const {volume,moment,patch,deck,radius,rows}=board.fins?custom(board).slices:(tables[k]??=k===8?loungeSlices():slices(k));
  const d=Math.min(rows-1,Math.max(0,depth*1000)),i=Math.min(rows-2,Math.floor(d)),u=d-i;
  return {deck,radius,volume:blend(volume,i,u),moment:blend(moment,i,u),patch:blend(patch,i,u)};
}

// Two-point Gauss rule across each strip of the board. ±width/sqrt(3)
// integrates both the strip's area and its second moment exactly. Use
// actual widths interpolated from the same outline as the displacement.
const arms=[];
export function railStations(board){
  const variant=board.hull??2;
  return board.fins?custom(board).arms:(arms[variant]??=railWidths(variant));
}
function railWidths(variant,design=null){
  const {half,sections}=outline(variant,design);
  return Array.from({length:7},(_,i)=>{
    const x=(i-3)*.27*half;
    const j=sections.findIndex(p=>p[0]>=x);
    const [x0,w0]=sections[j-1],[x1,w1]=sections[j];
    return (w0+(x-x0)*(w1-w0)/(x1-x0))/Math.sqrt(3);
  });
}

// Two interior heights determine an affine gap across the physical beam.
// Integrate the existing 4 mm smooth wet mask over that beam. Simpson's
// rule is exact on the cubic transition once the dry/full edges are clipped.
export function beamWetFraction(left,right){
  const mean=(left+right)/.008,span=Math.abs(left-right)*Math.sqrt(3)/.008;
  const low=mean-span,high=mean+span;
  if(high<=0)return 0;
  if(low>=1)return 1;
  const a=Math.max(0,low),b=Math.min(1,high),mid=.5*(a+b);
  const engagement=u=>u*u*(3-2*u);
  const ramp=(engagement(a)+4*engagement(mid)+engagement(b))/6;
  const width=high-low;
  if(width<1e-12)return ramp;
  return ((b-a)*ramp+Math.max(0,high-1))/width;
}

// A reduced waterplane model. Each half sees the average water level
// beneath its seven stations. The tabulated hull already includes rocker.
// Apply the existing pressure build-up law on EACH side before summing.
// Its 12 mm scale and the assumption of equal dynamic pressure are fits.
export function splitSupport(board,depth,delta,arm){
  const left=waterline(board,depth+delta),right=waterline(board,depth-delta);
  const immersed=d=>Math.max(0,d)/(.012+Math.max(0,d));
  const pl=left.patch*immersed(depth+delta),pr=right.patch*immersed(depth-delta);
  return {deck:left.deck,radius:left.radius,volume:.5*(left.volume+right.volume),
    patch:.5*(pl+pr),moment:.5*(left.moment+right.moment),
    volumeArm:arm*(left.volume-right.volume)/Math.max(1e-12,left.volume+right.volume),
    planeArm:arm*(pl-pr)/Math.max(1e-12,pl+pr)};
}

// Reconstruct an affine waterline through each pair of beam samples,
// relative to the keel plane. Rocker is already present in the loft.
const sectionCache=new WeakMap();
// Four slices per side. Eight changed the 84-case mean absolute
// volume error by 0.005 litre. Each strip samples at its midpoint.
const across=4;
export function localSupport(board,depths,arm,project=1){
  let table=sectionCache.get(board);
  if(!table){
    table=slices(board.hull??2,board.design,across);
    sectionCache.set(board,table);
  }
  const {rows,strips}=table;
  let volume=0,first=0,moment=0,waterplane=0;
  for(let i=0;i<7;i++){
    const a=depths[2*i],b=depths[2*i+1],mid=.5*(a+b);
    const span=.5*Math.sqrt(3)*(a-b);
    for(let z=0;z<across;z++){
      const t=strips[i*across+z],diff=span*((z+.5)/across);
      for(let side=0;side<2;side++){
        const depth=side?mid-diff:mid+diff;
        if(depth<=0)continue;
        const d=Math.min(rows-1,1000*depth),k=Math.min(rows-2,Math.floor(d)),u=d-k;
        // Integrate the linear waterplane from the preceding knot.
        // The derivative of displaced volume is continuous, including
        // the last cut where the deck submerges and stiffness vanishes.
        const area=blend(t.area,k,u),step=.0005*u;
        volume+=t.volume[k]+step*(t.area[k]+area);
        waterplane+=area;
        moment+=blend(t.moment,k,u);
        first+=(side?-1:1)*(t.first[k]+step*(t.arm[k]+blend(t.arm,k,u)));
      }
    }
  }
  // The two-point rail model cannot express a pressure centroid
  // outside its supports with nonnegative weights.
  const centroid=volume?project*first/volume:0;
  return {volume,moment,centroid,waterplane,volumeArm:Math.max(-arm,Math.min(arm,centroid))};
}
