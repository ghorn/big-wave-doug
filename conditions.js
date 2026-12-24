// Scenario data. Wind and tide are expressed in the rider's launch frame.
// Positive X is left. A positive angle turns the wind toward the start line (+Z).
import {wasm} from './native.js';
import {activeBreak} from './breaks.js';
export const knot=1852/3600;
const {PI,sin,cos,min,max}=Math;
function day(name,wind,waves,current,period,angle=0){
  return {name,weather:{wind,waves,current,period,angle}};
}
export function presets(site){
  const third=site.id==='third',maui=site.id==='hookipa';
  return [
    third?day('Channel reach',22,.85,-.8,5,8):maui?day('Trade winds',24,1.8,-.5,10,12):
      day('Gate reach',23,1.15,-1.6,6,6),
    day('Flat water',14,.1,0,6),
    maui?day('North swell',31,3.4,-1,13,22):third?day('Big ebb swell',30,2.1,-2,6,12):
      day('Wind against ebb',29,1.95,-3,7,10),
    day('Glass',0,0,0,6),
    day('Light breeze',9,.35,.5,5,-8)
  ];
}
export function defaultSetup(site=activeBreak()){
  return {time:'sunset',gear:site.open?'wing':'surf',launch:site.open?'sail':site.id==='jaws'?'tow':'paddle',
    weather:site.open?presets(site)[0].weather:day('',site.id==='jaws'?24:20,site.meters,0,10,-15).weather};
}
// Special riders bring their own kit, including at open-water spots.
// The float launches under kick power, using the paddle launch path.
export function fixedLaunch(gear){
  return gear==='body'?'swim':gear==='boogie'||gear==='float'?'paddle':null;
}
const settings=new Map(),previews=new Map();
function clean(site,entry){
  const config=defaultSetup(site);
  if(!entry)return config;
  const {gear,launch,weather}=entry;
  if(['day','dawn','sunset'].includes(entry.time))config.time=entry.time;
  const fixed=fixedLaunch(gear);
  if(fixed){
    if(launch!==fixed)return config;
  }else{
    if(!['surf','wing','foil'].includes(gear))return config;
    if(launch!=='tow'&&launch!==(gear==='wing'?'sail':'paddle')||site.open&&launch==='paddle')return config;
  }
  if(site.open)for(const [key,lo,hi] of [['wind',0,40],['waves',0,4],['current',-4,4],['angle',-180,180],['period',4,15]]){
    if(Number.isFinite(weather?.[key]))config.weather[key]=min(hi,max(lo,weather[key]));
  }
  return {...config,gear,launch};
}
export function getSetup(site=activeBreak(),preferBoard=false){
  if(!settings.has(site.id)){
    let saved;
    try{saved=JSON.parse(localStorage.getItem('doug.setup.'+site.id))}catch{}
    settings.set(site.id,clean(site,saved));
  }
  const preview=previews.get(site.id);
  if(preview&&!preferBoard)return structuredClone(preview);
  const saved=settings.get(site.id);
  if(preferBoard&&fixedLaunch(saved.gear)){
    let prior;
    try{prior=JSON.parse(localStorage.getItem('doug.rig.'+site.id))}catch{}
    const board=clean(site,prior);
    return {...board,time:saved.time,weather:structuredClone(saved.weather)};
  }
  return structuredClone(saved);
}
export function setSetup(entry,temporary=false){
  const site=activeBreak(),config=clean(site,{time:getSetup(site).time,...entry});
  if(temporary){previews.set(site.id,config);return}
  previews.delete(site.id);
  const prior=getSetup(site);
  if(fixedLaunch(config.gear)&&!fixedLaunch(prior.gear)){
    try{localStorage.setItem('doug.rig.'+site.id,JSON.stringify(prior))}catch{}
  }
  settings.set(site.id,config);
  try{localStorage.setItem('doug.setup.'+site.id,JSON.stringify(config))}catch{}
}
export function recordSuffix(){
  const {gear,launch,weather:w}=getSetup();
  if(gear==='surf'&&launch==='paddle')return '';
  return '.'+[gear,launch,...(activeBreak().open?[w.wind,w.waves,w.period,w.angle,w.current]:[])].join('_');
}

// A sum of freely propagating components in a translating current. Intrinsic
// deep-water dispersion. No breaking, refraction or tidal depth prediction.
// Heights, orbital motion, mesh normals and the board use the same phases.
const spectra=new WeakMap();
function spectrum(weather){
  let terms=spectra.get(weather);
  if(terms)return terms;
  terms=[];
  const {waves,period,current,angle,wind}=weather;
  function component(amplitude,P,degrees,phase){
    const omega=2*PI/P,k=omega*omega/9.81,b=degrees*PI/180;
    const x=cos(b),z=sin(b),kx=k*x,kz=k*z;
    terms.push({a:amplitude,kx,kz,x,z,omega,w:omega+current*knot*kx,phase});
  }
  component(waves*.41,period,angle+9,.32);
  component(waves*.135,period*.78,angle-22,2.47);
  component(waves*.076,period*.63,angle+38,4.3);
  const chop=min(1,wind/24)*min(1,waves*1.8);
  component(chop*.055,2.08,angle-9,.75);
  component(chop*.032,1.49,angle+44,3.1);
  spectra.set(weather,terms);
  return terms;
}
// Keep setup and the bird model's primary-swell description in JS. Only
// stage the five terms when changing weather or switching between replays.
const termsView=new Float64Array(wasm.memory.buffer,wasm.open_spectrum(),5*8);
const sampleView=new Float64Array(wasm.memory.buffer,wasm.open_result(),7);
let staged;
function stageSpectrum(weather){
  if(staged===weather)return;
  const terms=spectrum(weather);
  let i=0;
  for(const c of terms){
    termsView[i++]=c.a;termsView[i++]=c.kx;termsView[i++]=c.kz;
    termsView[i++]=c.x;termsView[i++]=c.z;termsView[i++]=c.omega;
    termsView[i++]=c.w;termsView[i++]=c.phase;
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
    u:sampleView[4],v:sampleView[5],bias:sampleView[6]};
}
export function seaGrid(x,z,t,weather){
  stageSpectrum(weather);
  wasm.open_mesh(x,z,t);
}
export const primarySwell=weather=>spectrum(weather)[0];
