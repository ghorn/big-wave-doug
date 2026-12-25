// Nose coordinate, half beam, half thickness and rocker in metres.
// The renderer and the displacement calculation share the same loft.
export const railPower=.78;
export function outline(variant){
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

// Slice the level hull at 1 mm intervals. Integrate transverse strips
// along its length, then area with depth. Ignore fins and the fish notch.
// I = integral of z² dA over the waterplane, about the longitudinal axis.
const tables=[];
function slices(variant){
  const {sections}=outline(variant);
  const middle=sections.find(([x])=>x===0);
  const keel=middle[2]-middle[3],deck=middle[2]+middle[3]+keel;
  const rows=1+Math.ceil(1000*Math.max(...sections.map(([,,r,h])=>keel+r+h)));
  const area=new Float64Array(rows),moment=new Float64Array(rows);
  const volume=new Float64Array(rows),patch=new Float64Array(rows);
  const power=2/railPower;
  for(let i=1;i<sections.length;i++){
    const [x0,w0,r0,h0]=sections[i-1],[x,w,r,h]=sections[i];
    const n=Math.ceil((x-x0)/.025),dx=(x-x0)/n;
    for(let k=0;k<n;k++){
      const u=(k+.5)/n,W=w0+(w-w0)*u,R=r0+(r-r0)*u,H=keel+h0+(h-h0)*u;
      for(let j=Math.ceil((H-R)*1000);j<(H+R)*1000;j++){
        const b=W*Math.max(0,1-Math.abs((.001*j-H)/R)**power)**(1/power);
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
  return {volume,moment,patch,deck,radius:middle[1],rows};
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
  const {volume,moment,patch,deck,radius,rows}=tables[k]??=k===8?loungeSlices():slices(k);
  const d=Math.min(rows-1,Math.max(0,depth*1000)),i=Math.min(rows-2,Math.floor(d)),u=d-i;
  return {deck,radius,volume:blend(volume,i,u),moment:blend(moment,i,u),patch:blend(patch,i,u)};
}

// Two-point Gauss rule across each strip of the board. ±width/sqrt(3)
// integrates both the strip's area and its second moment exactly. Use
// actual widths interpolated from the same outline as the displacement.
const arms=[];
export function railStations(board){
  const variant=board.hull??2;
  if(arms[variant])return arms[variant];
  const {half,sections}=outline(variant);
  return arms[variant]=Array.from({length:7},(_,i)=>{
    const x=(i-3)*.27*half;
    const j=sections.findIndex(p=>p[0]>=x);
    const [x0,w0]=sections[j-1],[x1,w1]=sections[j];
    return (w0+(x-x0)*(w1-w0)/(x1-x0))/Math.sqrt(3);
  });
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
