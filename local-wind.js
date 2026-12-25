import {activeBreak} from './breaks.js';
import {airVelocity,knot} from './conditions.js';
import {city,marin,island,span} from './strait.js';

// Optional horizontal true wind at rider height. Coordinates are game-world
// metres, time is ride seconds, speed is m/s, and angle points downwind from +X.
const {sin,cos,exp,abs,min,max,PI}=Math;
const tau=2*PI;
const cubic=t=>t*t*(3-2*t);
const smooth=(from,to,v)=>cubic(min(1,max(0,(v-from)/(to-from))));

// One advected streamfunction mode per row. Wavelengths in metres along
// and across the prevailing wind, then fractional along-wind amplitude
// and phase. Each mode's two velocity components share the same phase.
const gustModes=[
  [180,135,.042,1.1],
  [310,-190,.032,3.63],
  [490,275,.022,5.18],
].map(([along,across,amplitude,phase])=>{
  const kx=tau/along,kz=tau/across;
  return {kx,kz,along:amplitude,across:-amplitude*kx/kz,phase};
});
const phaseBySite={crissy:0,third:1.73};

/**
 * Effective footprints from strait.js. The shoreline points capture the
 * exposed bends. An inland edge completes each hill footprint. Widths
 * of the bridge bases (75 x 39 m) mirror the plinth blocks in golden-gate.js.
 * Hill heights and maximum deficits are illustrative, independent of the
 * high-frequency variation in the rendered mesh.
 * @param {{
 *   city: number[][], marin: number[][], island: number[][],
 *   span: (u:number,v?:number)=>number[]
 * }} map
 */
export function crissyObstacles({city,marin,island,span}){
  const footprint=(shore,inland)=>[...shore,...shore.map(([x,z])=>[x,z+inland])];
  const tower=u=>[-37.5,37.5].flatMap(a=>[-19.5,19.5].map(b=>span(u+a,b)));
  return [
    {name:'Presidio bluffs',points:footprint(city.slice(6,12),350),height:65,loss:.25},
    {name:'Marin Headlands',points:footprint(marin.slice(5,12),580),height:190,loss:.33},
    {name:'Alcatraz',points:island,height:35,loss:.22},
    {name:'South Tower base',points:tower(-640),height:30,loss:.32},
    {name:'North Tower base',points:tower(640),height:30,loss:.32},
  ];
}

function wakeParameters(obstacle,c,s){
  let xMin=Infinity,xMax=-Infinity,zMin=Infinity,zMax=-Infinity;
  for(const [x,z] of obstacle.points){
    const u=c*x+s*z,v=-s*x+c*z;
    xMin=min(xMin,u);xMax=max(xMax,u);
    zMin=min(zMin,v);zMax=max(zMax,v);
  }
  const width=(zMax-zMin)/2;
  const peak=xMax+.5*max(10,width);
  // Wake expands and recovers downstream. Cap the midpoint loss through
  // the input loss parameter, and blend the near edge over a finite distance.
  return {start:xMax,peak,end:peak+10*obstacle.height,
    center:(zMin+zMax)/2,width,loss:obstacle.loss};
}

/**
 * Sample into a caller-owned Vector3 or plain object. Gust and wake weights
 * are diagnostic controls in [0,1]. The setup switch is off by default.
 * @param {{
 *   site?: string, speed: number, angle: number, enabled?: boolean,
 *   obstacles?: ReturnType<typeof crissyObstacles>, gust?: number,wake?: number
 * }} config
 */
export function createLocalWind({site='',speed,angle,enabled=false,obstacles=[],gust=1,wake=1}){
  const c=cos(angle),s=sin(angle),x=speed===0?0:speed*c,z=speed===0?0:speed*s;
  const supported=site==='crissy'||site==='third';
  if(enabled!==true||!supported||speed<=0){
    return {variable:false,x,z,sample(_x,_z,_t,out){
      out.x=x;out.y=0;out.z=z;
      return out;
    }};
  }

  const gustWeight=min(1,max(0,gust)),wakeWeight=min(1,max(0,wake));
  const wakes=site==='crissy'&&wakeWeight>0?obstacles.map(o=>wakeParameters(o,c,s)):[];
  const phase0=phaseBySite[site];
  return {variable:true,x,z,sample(worldX,worldZ,elapsed,out){
    const along=c*worldX+s*worldZ,across=-s*worldX+c*worldZ;
    const advected=along-speed*elapsed;
    let gustU=0,gustV=0;
    if(gustWeight>0)for(const mode of gustModes){
      const a=cos(mode.kx*advected+mode.kz*across+mode.phase+phase0);
      gustU+=a*mode.along;
      gustV+=a*mode.across;
    }
    let exposure=1,deflection=0;
    for(const w of wakes){
      if(along<=w.start||along>=w.end)continue;
      const offset=(across-w.center)/(.72*w.width+.10*(along-w.start));
      if(abs(offset)>=3)continue; // The lateral taper and slope reach zero here.
      const concentration=exp(-.5*offset*offset)*(1-smooth(2,3,abs(offset)));
      const recovery=smooth(w.start,w.peak,along)*(1-smooth(w.peak,w.end,along));
      const shadow=wakeWeight*w.loss*recovery*concentration;
      exposure*=1-shadow;
      // Mild outward diversion either side of the wake centerline.
      deflection+=.28*shadow*offset;
    }
    const u=speed*exposure*(1+gustWeight*gustU);
    const v=speed*exposure*(gustWeight*gustV+deflection);
    out.x=c*u-s*v;
    out.y=0;
    out.z=s*u+c*v;
    return out;
  }};
}


// Weather is immutable during a ride and shared by steering forecasts
// and replay checkpoints. Keep the stateless sampler outside rider state.
const fields=new WeakMap();
const gateObstacles=crissyObstacles({city,marin,island,span});
export function hasLocalWind(weather,id=activeBreak().id){
  return weather.localWind===true&&(id==='crissy'||id==='third');
}
export function localAir(weather,x,z,t,out,id=activeBreak().id){
  if(!hasLocalWind(weather,id))return airVelocity(weather,out);
  let entry=fields.get(weather);
  if(entry?.id!==id){
    const field=createLocalWind({site:id,speed:weather.wind*knot,angle:weather.angle*PI/180,
      enabled:true,obstacles:gateObstacles});
    fields.set(weather,entry={id,field});
  }
  return entry.field.sample(x,z,t,out);
}
