import {canSurge,selectSurge,surgeActive} from './surge-option.js';
// Scenario data. Wind and tide are expressed in the rider's launch frame.
// Positive X is left. A positive angle turns the wind toward the start line (+Z).
import {hasSets,outerStart,longSetLane} from './arrival.js';
import {jetTrial} from './jet-feedback.js';
import {gateSize,gateSolve} from './gate-field.js';
import {designKey,cleanDesign,activeDesign} from './design.js';
import {readJSON,writeJSON} from './storage.js';
import {wasm} from './native.js';
import {defaultReef,useReef,transects,shoals,ridges} from './open-depth.js';
import {wavenumber,ray,count,stride,sumBand} from './shoaling.js';
import {activeBreak} from './breaks.js';
import {rippleMode} from './ripple-mode.js';
import {rippleAvailable} from './ripple-table.js';
import {canVarySwell} from './swell-selection.js';
export const knot=1852/3600;
const {PI,sin,cos,min,max}=Math;
// True wind points downwind in the unmirrored simulation frame.
export function airVelocity(weather,out){
  const a=weather.angle*PI/180,speed=weather.wind*knot;
  return out.set(speed*cos(a),0,speed*sin(a));
}
function day(name,wind,waves,current,period,angle=0){
  /** @type {{wind:number,waves:number,current:number,period:number,angle:number,localWind?:boolean,reef?:boolean,gateField?:boolean}} */
  const weather={wind,waves,current,period,angle};
  return {name,weather};
}
export function presets(site){
  const third=site.id==='third',maui=site.id==='hookipa';
  return [
    third?day('Channel reach',22,1.3,-.8,4,8):maui?day('Trade winds',24,2.4,-.5,8,12):
      day('Gate reach',23,1.65,-1.6,5,6),
    day('Flat water',14,.1,0,6),
    maui?day('North swell',31,3.9,-1,10,22):third?day('Big ebb swell',30,2.5,-2,5,12):
      day('Wind against ebb',29,2.55,-3,6,10),
    day('Glass',0,0,0,6),
    day('Light breeze',9,.55,.5,4,-8),
    day('Rolling swell',18,maui?2.9:1.85,-.6,maui?7:5,15),
    ...(site.id==='crissy'?[{...day('Downwind lines',23,1.65,-1.6,4,6),id:'downwind'}]:[])
  ];
}
// Base setup for explicit launches, including the original quick-start
// tapes. A new player's first session uses the offshore lineup below.
export function defaultSetup(site=activeBreak()){
  return {sets:false,startOutside:false,varied:false,neighbors:false,...(canVarySwell(site)?{varySwell:false}:{}),
    ...canSurge(site)&&{highSplash:false},
    ...site.open&&{deepFlight:false,tipDrag:false,freeDeck:false},
    time:'sunset',gear:site.open?'wing':'surf',launch:site.open?'sail':(site.id==='jaws'||site.shoreward)?'tow':'paddle',
    weather:site.open?presets(site)[0].weather:day('',site.id==='jaws'?24:20,site.meters,0,10,-15).weather};
}
// Special riders bring their own kit, including at open-water spots.
// The float launches under kick power, using the paddle launch path.
export function fixedRig(rider){
  const gear=rider.body?'body':rider.bodyboard?'boogie':rider.float?'float':null;
  if(gear)return {gear,launch:fixedLaunch(gear)};
}
export function fixedLaunch(gear){
  return gear==='body'?'swim':gear==='boogie'||gear==='float'?'paddle':null;
}
export function allowedLaunches(site,gear){
  const fixed=fixedLaunch(gear);
  if(fixed)return [fixed];
  if(gear==='wing')return ['sail','tow'];
  if(gear==='surf'||gear==='foil')return site.open?['tow']:['paddle','tow'];
  return [];
}
export const weatherBounds={wind:[0,40],angle:[-180,180],waves:[0,4],period:[4,15],current:[-4,4]};
const settings=new Map(),previews=new Map();
function clean(site,entry){
  const config=defaultSetup(site);
  if(site.id==='hookipa'){
    const crossing=typeof entry?.weather?.reef==='boolean'?entry.weather.reef:defaultReef;
    if(crossing||defaultReef)config.weather.reef=crossing;
  }
  if(site.id==='crissy'){
    const crossing=entry?.weather?.gateField??gateTrial;
    if(crossing||gateTrial)config.weather.gateField=!!crossing;
  }
  if(site.open)Object.assign(config,{deepFlight:entry?.deepFlight===true,tipDrag:entry?.tipDrag===true,freeDeck:entry?.freeDeck===true});
  if(!entry)return config;
  const {gear,launch,weather}=entry;
  if(['day','dawn','sunset'].includes(entry.time))config.time=entry.time;
  if(!allowedLaunches(site,gear).includes(launch))return config;
  if(site.open)for(const [key,[lo,hi]] of Object.entries(weatherBounds)){
    if(Number.isFinite(weather?.[key]))config.weather[key]=min(hi,max(lo,weather[key]));
  }
  // Gusts modify local air, never the offshore swell parameters.
  if((site.id==='crissy'||site.id==='third')&&weather?.localWind===true)config.weather.localWind=true;
  config.sets=hasSets(site)&&entry.sets===true;
  config.startOutside=entry.startOutside===true&&!!outerStart(site);
  config.varied=config.sets&&entry.varied===true;
  config.neighbors=!site.open&&entry.neighbors===true;
  if(canVarySwell(site))config.varySwell=entry.varySwell===true;
  if(canSurge(site))config.highSplash=entry.highSplash===true;
  const design=cleanDesign(entry.design);
  const startApproach=entry.startApproach===true&&gear==='surf'&&launch==='paddle'&&
    !config.sets&&!config.startOutside&&!!outerStart(site);
  return {...config,gear,launch,...(startApproach?{startApproach}:{}),...(design?{design}:{})};
}
function savedSetup(site,saved){
  const config=clean(site,saved);
  // Preserve an explicit saved station, including Quick. Start offshore
  // for fresh profiles and profiles that predate the station selector.
  if(typeof saved?.startOutside!=='boolean'&&!("startApproach" in config)&&outerStart(site))
    config.startOutside=true;
  return config;
}
export function getSetup(site=activeBreak(),preferBoard=false){
  if(!settings.has(site.id)){
    const saved=readJSON('doug.setup.'+site.id);
    // Migrate exact matches to the old presets once. Leave sliders that
    // the player customized, including their wind direction, alone.
    if(saved?.weather&&site.open&&!saved.seaVersion){
      const old={third:[[22,.85,-.8,5,8],[30,2.1,-2,6,12]],
        crissy:[[23,1.15,-1.6,6,6],[29,1.95,-3,7,10]],
        hookipa:[[24,1.8,-.5,10,12],[31,3.4,-1,13,22]]};
      const rows=old[site.id];
      const match=rows?[...rows,[9,.35,.5,5,-8]].findIndex(row=>
        ['wind','waves','current','period','angle'].every((k,i)=>saved.weather[k]===row[i])):-1;
      if(match>=0)saved.weather=presets(site)[[0,2,4][match]].weather;
    }
    const config=savedSetup(site,saved);
    settings.set(site.id,config);
    selectSurge(site,config);
  }
  const preview=previews.get(site.id);
  if(preview&&(!preferBoard||!fixedLaunch(preview.gear)))return structuredClone(preview);
  const saved=settings.get(site.id);
  if(preferBoard&&fixedLaunch(saved.gear)){
    const prior=readJSON('doug.rig.'+site.id);
    const board=savedSetup(site,prior);
    return {...board,time:saved.time,weather:structuredClone(saved.weather),
      ...canVarySwell(site)&&{varySwell:saved.varySwell},
      ...canSurge(site)&&{highSplash:saved.highSplash}};
  }
  return structuredClone(saved);
}
export function setSetup(entry,temporary=false){
  const site=activeBreak(),config=clean(site,{time:getSetup(site).time,...entry});
  prepareBed(site,config.weather);
  selectSurge(site,config);
  if(temporary){previews.set(site.id,config);return}
  previews.delete(site.id);
  const prior=getSetup(site);
  if(fixedLaunch(config.gear)&&!fixedLaunch(prior.gear)){
    writeJSON('doug.rig.'+site.id,prior);
  }
  settings.set(site.id,config);
  writeJSON('doug.setup.'+site.id,{...config,seaVersion:2});
}

// Experimental runs keep separate records. Wing gear already carries
// standing drag, and prone equipment never develops the standing area.
const trials=new URLSearchParams(globalThis.location?.search);
const windage=trials.get('windage');
export const sectional=trials.has('sectional');
export const riderWind=gear=>(gear==='surf'||gear==='foil')&&(windage==='body'||windage==='still'||windage==='pose'||windage==='poseStill')?windage:null;
// URL overrides are temporary and leave the rider's saved rig untouched.
export const flightOverride=trials.has('highFoil')?trials.get('highFoil')!=='0':null;
export const tipOverride=trials.has('wingCatch')?trials.get('wingCatch')!=='0':null;
export const feetOverride=trials.has('freeFeet');
export const freeDeck=setup=>feetOverride||!!setup.freeDeck;
export const highFlight=setup=>flightOverride??!setup.deepFlight;
export const catchesTips=setup=>tipOverride??!!setup.tipDrag;
export function recordSuffix(variedSwell=false){
  const setup=getSetup(),{gear,launch,weather:w}=setup;
  const key=designKey(activeDesign(gear,setup.design));
  const responsive=jetTrial&&!activeBreak().open;
  const paddle=gear==='surf'&&launch==='paddle';
  const setTags=[];
  if(variedSwell&&canVarySwell(activeBreak()))setTags.push('swell-varied');
  if(surgeActive(activeBreak()))setTags.push('surge');
  if(trials.has('bulk')&&!activeBreak().open&&!activeBreak().shoreward)setTags.push('bulk');
  if(!activeBreak().open&&!activeBreak().shoreward&&trials.has('carryJet')){
    setTags.push('carry');
    if(trials.has('bulk')&&trials.has('detachedStrike'))setTags.push('strike');
  }
  const ripple=rippleAvailable&&rippleMode(activeBreak().id,w);
  if(ripple)setTags.push(ripple===1?'ripple-mean':'ripple-scatter');
  if(activeBreak().open&&(gear==='foil'||gear==='wing')){
    if(highFlight(setup))setTags.push('high');
    if(freeDeck(setup))setTags.push('feet');
    if(gear==='wing'&&catchesTips(setup))setTags.push('tips');
  }
  if(gear==='surf'&&sectional)setTags.push('sectional');
  if(riderWind(gear))setTags.push('windage-'+riderWind(gear));
  if(paddle&&setup.sets)setTags.push(setup.varied?'sets-varied':'sets');
  if(paddle&&setup.startOutside)setTags.push(longSetLane(activeBreak(),setup.sets)?'offshore':'outer');
  if(paddle&&setup.startApproach)setTags.push(activeBreak().id==='mavericks'?'approach5of8':'approach');
  if(paddle&&!key&&!setTags.length&&!responsive)return '';
  return '.'+[gear,launch,...(responsive?['jet']:[]),...setTags,...(activeBreak().open?[w.wind,w.waves,w.period,w.angle,w.current]:[]),...(activeBreak().id==='crissy'&&w?.gateField?['gate-field']:[]),...(w?.localWind?['gust']:[]),...(activeBreak().id==='hookipa'&&w.reef?['reef-transit']:[]),...(key?[key]:[])].join('_');
}

// Directional waves in a translating current. Crissy uses a narrower
// wind sea plus transmitted Pacific swell. The Rust
// sampler adds a bound harmonic and a local spilling-crest approximation.
// Finite-depth dispersion over fitted transects. No tide prediction.
// Heights, orbital motion, mesh normals and the board use the same phases.
const spectra=new Map();
export function spectrum(weather){
  const site=activeBreak().id,gate=site==='crissy';
  const profile=transects[site]||transects.hookipa;
  if(!spectra.has(site))spectra.set(site,new WeakMap());
  const cache=spectra.get(site);
  let terms=cache.get(weather);
  if(terms)return terms;
  terms=[];
  const {waves,period,current,angle,wind}=weather;
  function component(amplitude,P,degrees,phase){
    const omega=2*PI/P,k=wavenumber(omega,profile.max),b=degrees*PI/180;
    const x=cos(b),z=sin(b),kx=k*x,kz=k*z;
    const c={a:amplitude,kx,kz,x,z,omega,w:omega+current*knot*kx,phase};
    terms.push({...c,table:ray(c,profile,current*knot)});
  }
  // The short train arrives obliquely so a board matching the long
  // crests still encounters other rideable faces. Limit the steepness
  // of individual short components at extreme custom slider settings.
  const steep=(a,p,limit)=>min(a,limit*9.81*(p/(2*PI))**2);
  const groundswell=min(1,max(0,(period-6)*.5));
  const mix=(a,b)=>a+(b-a)*groundswell;
  const windSea=min(.80*period,4.3);
  const cross=min(.61*period,3.35);
  if(gate){
    // Dominant wind sea with a narrow pair of dispersive sidebands.
    // A 66-degree crossing train was as steep as the primary, replacing
    // long ridges with isolated peaks. A weaker short sea remains.
    const a=steep(waves*.49,period,.196);
    component(a,period,angle,.32);
    component(.21*a,period*1.083,angle-3.2,2.78);
    component(.16*a,period*.904,angle+4.6,4.6);
    component(steep(.068*waves,period*.69,.036),period*.69,angle-16,.59);
    component(steep(.021*waves,2.32,.016),2.32,angle+32,2.55);
    // Ocean set comes from outside the Gate, independent of local wind.
    // Rust attenuates this train east of the strait. Glass stays flat.
    component(min(1.32,.45*waves),11.65,4,1.12);
    // Combine only the three near-parallel wind-sea trains. Apply the
    // existing exposure envelope to the complete profile in Rust.
    for(const [i,j] of [[0,1],[0,2],[1,2]])terms.push(sumBand(terms[i],terms[j],profile.step));
    cache.set(weather,terms);
    return terms;
  }
  component(waves*mix(.384,.41),period,angle+9,.32);
  component(steep(waves*.23,windSea,mix(.13,.105)),windSea,angle-mix(66,33),2.47);
  component(steep(waves*.11,cross,mix(.09,.085)),cross,angle+mix(18,54),4.3);
  const chop=min(1,wind/24)*min(1,waves*1.8);
  component(chop*.057,2.08,angle-9,.75);
  component(chop*.03,1.49,angle+44,3.1);
  cache.set(weather,terms);
  return terms;
}
// Keep setup and the bird model's primary-swell description in JS. Only
// stage the spectral terms when changing weather or switching between replays.
import {presidioShelf} from './open-depth.js';
const capacity=9; // Matches open.rs TERMS, six free plus three bound.
const termsView=new Float64Array(wasm.memory.buffer,wasm.open_spectrum(),capacity*8);
const sampleView=new Float64Array(wasm.memory.buffer,wasm.open_result(),12);
const raysView=new Float64Array(wasm.memory.buffer,wasm.open_rays(),capacity*count*stride);
new Float64Array(wasm.memory.buffer,wasm.open_bed(),20).set(shoals.flat());
new Float64Array(wasm.memory.buffer,wasm.open_presidio_shelf(),presidioShelf.length).set(presidioShelf);
let staged,stageSite,gateKey;
const gateTrial=new URLSearchParams(globalThis.location?.search).get('gateField')==='1';
function enableField(w,c){
  const key=[w.current,c.a].join('/');
  if(key===gateKey)return true;
  const data=new Float32Array(wasm.memory.buffer,wasm.gate_field(),gateSize);
  gateKey=null;
  const solve=gateSolve(c,w.current*knot,data);
  if(!solve||!(Math.abs(solve.error)<1e-8))return false;
  gateKey=key;
  return true;
}
export function prepareBed(site,weather){
  useReef(site.id==='hookipa'&&(weather.reef??defaultReef));
}
function stageSpectrum(weather){
  const site=activeBreak().id,gate=site==='crissy';
  if(staged===weather&&site===stageSite)return;
  prepareBed(activeBreak(),weather);
  stageSite=site;
  const {start,step}=transects[site]||transects.hookipa;
  const terms=spectrum(weather);
  let i=0;
  for(const c of terms){
    raysView.set(c.table,(i/8)*count*stride);
    termsView[i++]=c.a;termsView[i++]=c.kx;termsView[i++]=c.kz;
    termsView[i++]=c.x;termsView[i++]=c.z;termsView[i++]=c.omega;
    termsView[i++]=c.w;termsView[i++]=c.phase;
  }
  // Wind and opposing current make it easier for a steep crest to spill.
  const opposition=max(0,-weather.current*terms[0].x);
  wasm.open_weather(.235-.045*min(1,weather.wind/28)-.011*opposition,gate,start,step,weather.current*knot,site==='hookipa'&&!!transects.hookipa.spilling);
  if(gate&&terms[5].a>0&&(weather.gateField??gateTrial))wasm.gate_enable(enableField(weather,terms[5]));
  const ripple=rippleMode(site,weather);
  if(ripple&&rippleAvailable)wasm.open_ripple(ripple);
  if(ridges[site]){
    const {amplitude,kx,kz,channel}=ridges[site];
    wasm.open_ridge(amplitude,kx,kz,channel?.start??0,channel?.end??0,
      channel?.depth??0,channel?.rise??0);
  }
  staged=weather;
}
export function seaHeight(x,z,t,weather){
  stageSpectrum(weather);
  return wasm.open_height(x,z,t);
}
export function seaSample(x,z,t,weather,vx=0,vz=0){
  stageSpectrum(weather);
  wasm.open_sample(x,z,t,vx,vz,weather.current*knot);
  return {y:sampleView[0],dx:sampleView[1],dz:sampleView[2],dt:sampleView[3],
    u:sampleView[4],v:sampleView[5],bias:sampleView[6],spill:sampleView[7]};
}
let contactRows;
export function seaContactSamples(centers,t,weather){
  if(centers.length>32)throw new RangeError('Tube sample capacity is 32');
  stageSpectrum(weather);
  contactRows??=new Float64Array(wasm.memory.buffer,wasm.open_contact_rows(),32*5);
  for(let i=0;i<centers.length;i++){
    contactRows[5*i]=centers[i].x;
    contactRows[5*i+1]=centers[i].z;
  }
  wasm.open_contact(centers.length,t);
  return contactRows;
}
export function foilFlow(x,z,t,weather,depth,relative){
  stageSpectrum(weather);
  wasm.open_flow(x,z,t,depth,weather.current*knot);
  relative.x-=sampleView[8];relative.y-=sampleView[9];relative.z-=sampleView[10];
  return sampleView[11];
}
export function seaGrid(x,z,t,weather){
  stageSpectrum(weather);
  wasm.open_mesh(x,z,t);
}
// Incident guide tangent used by the camera and birds. The optional
// coherent Third Avenue surface stays in seaSample and can have several
// directions, especially where direct and returning waves interfere.
export function primarySwell(weather,x=0,z=0){
  stageSpectrum(weather);
  wasm.open_primary(x,z);
  const [a,kx,kz,p,depth,column]=sampleView;
  const k=Math.hypot(kx,kz),{w}=spectrum(weather)[0];
  return {a,kx,kz,x:kx/k,z:kz/k,phase:p-kx*x-kz*z,w,omega:w-weather.current*knot*kx,depth,column};
}
