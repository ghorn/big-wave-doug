// Thin-section approximation to the rolling water around a fallen rider.
// World velocities are in the inertial frame. The drawing origin follows
// the wave. Use the same unrolled eddies and large swell as the ride.
import {seaSample} from './conditions.js';
import {Vector3} from './vendor/three.module.min.js';
import {rearHeight,rearChop,reach} from './rear.js';
import {rollerTop} from './whitewater.js';
import {waveSpeed} from './breaks.js';
import {aeration} from './spill.js';
import {swell} from './swell.js';
import {plunge,contactEdge,layerWeight} from './plunge.js';
import {smooth,section,boreFraction,runAt,flatWater,flatAngle,backScale,backHeight,jetRun,jetPacket} from './shape.js';
import {disturbance,current,ARC} from './eddies.js';
const {min,max,sin,cos,exp,PI,sqrt}=Math;
const V=()=>new Vector3();
export function wash(s){
  if(s.open){
    const wave={...s,rope:null,driver:null},velocity=V(),normal=V();
    const update=age=>{wave.elapsed=s.elapsed+age;wave.t=s.t+age};
    function at(p){
      const {y,u,v,dt,dx,dz}=seaSample(s.position.x+p.x,s.position.z+p.z,wave.elapsed,s.weather);
      normal.set(-dx,1,-dz).normalize();
      velocity.set(u,dt+dx*u+dz*v,v);
      return {velocity,normal,depth:(y-p.y)*normal.y,angle:0,foam:0,outside:true};
    }
    return {wave,at,update};
  }
  const t0=s.elapsed-(s.lead||0),x0=s.travel;
  const wave={...s};
  let time=t0,shift=0;
  // Keep contact in beach coordinates. Only the drawing origin follows
  // the ragdoll. The loose board may be several metres away by now.
  let field,water;
  const flats=s.shoreward?0:22,face=42+flats,lip=face+14,back=lip+14,count=back+24;
  function cut(){
    const points=Array.from({length:count+1},()=>({y:0,z:0,a:0}));
    function build(x){
      const r=section(x,field),{rz,h,shape,width,breaking}=r;
      const edge=contactEdge(r,field);
      function write(i,a,y,z){
        const p=points[i];
        p.a=a;p.y=y;p.z=z+r.shift+shift;
      }
      for(let i=0;i<flats;i++){
        const z=.8*(flats-i);
        write(i,flatAngle(z,r),flatWater(z,r)+water.height(r.u,z),rz+z);
      }
      for(let i=flats;i<=face;i++){
        const a=PI*(i-flats)/(face-flats),z=-runAt(a,r);
        const lift=water?layerWeight(a)*water.height(r.u,z):0;
        write(i,a,h*(1-cos(a))+lift,rz+z);
      }
      if(s.shoreward){
        const crest=rz-runAt(PI,r),scale=backScale(r);
        for(let i=face+1;i<=count;i++){
          const v=(i-face)/(count-face),l=32*v+180*v*v;
          write(i,PI+l/scale,backHeight(l/scale,r),crest-l);
        }
        return;
      }
      for(let i=1;i<=14;i++){
        const f=i/14,c=f*(edge-PI);
        const y=h*(2-.58*c*c),z=rz-(1-shape)*width*PI+jetRun(r,c);
        write(face+i,PI+c,y,z);
        if(i<14)write(back-i,PI+c,y+(1-f)*(.12+.62*breaking),z+.78*(.12+.62*breaking)*sin(PI*f));
      }
      const rear=section(x,field,true);
      for(let i=0;i<=24;i++){
        const l=i+i*i*.10;
        const z=-runAt(PI,r)-l;
        write(back+i,PI,rearHeight(rear,z)+rearChop(r.u,z,time),rz+z);
      }
    }
    return {points,build};
  }
  // Interpolate between fixed cuts. The 75 cm spacing trades lip detail
  // for cost. Build only touched cuts and reuse their storage each step.
  const spacing=.75,cache=new Map(),pool=[];
  function column(i){
    let row=cache.get(i);
    if(!row){
      row=pool[cache.size]??=cut();
      row.build(i*spacing);
      cache.set(i,row);
    }
    return row;
  }
  function update(age,center){
    time=t0+age;shift=waveSpeed()*age;
    Object.assign(wave,swell(time,x0+center.x));
    field=swell(time,0);
    water=plunge(field);
    cache.clear();
  }
  const splatter={},velocity=V(),normal=V(),out={velocity,normal};
  function at(p){
    const x=x0+p.x,grid=x/spacing,k=Math.floor(grid),f=grid-k,h=1-f;
    const left=column(k),right=column(k+1);
    let y=0,z=1e3,a=0;
    let best=Infinity,angle=0,ny=1,nz=0,id=0,inside=false;
    // Odd-even inside test handles an overhanging wave and its thin
    // falling curtain. Depth is distance to the nearest segment.
    for(let i=0;i<=count;i++){
      const l=left.points[i],r=right.points[i];
      const Y=h*l.y+f*r.y,Z=h*l.z+f*r.z,A=h*l.a+f*r.a;
      const dy=Y-y,dz=Z-z;
      if((Z>p.z)!==(z>p.z)&&p.y<y+dy*(p.z-z)/dz)inside=!inside;
      const q=dy*dy+dz*dz;
      if(q>1e-9){
        const t=max(0,min(1,((p.y-y)*dy+(p.z-z)*dz)/q));
        const d=(p.y-y-t*dy)**2+(p.z-z-t*dz)**2;
        if(d<best){
          best=d;id=i;angle=a+t*(A-a);
          const len=sqrt(q);ny=-dz/len;nz=dy/len;
          if(i===0)angle=min(0,(Z-p.z)/8);
        }
      }
      y=Y;z=Z;a=A;
    }
    if(p.y<0&&id===0)inside=true;
    let depth=sqrt(best)*(inside?1:-1);
    // Pressure, air and the velocity of the returning splash persist
    // after a fall. No extra volume is filled in under a closing roof.
    const r=section(x,field,true),d=r.d,z0=p.z-shift-r.rz-r.shift;
    const surge=water?.sample(r.u,z0);
    const airLayer=rollerTop(r,water,z0);
    if(airLayer>0)depth=max(depth,min(.42,airLayer-p.y));
    let bore=0,downflow=0;
    if(water){
      // The submerged jet spreads as it descends. Include both the
      // incoming jet and the pressure from secondary impacts.
      const spread=.6+.26*max(0,depth);
      const P=.5*water.pressure(r.u,z0)+.25*(water.pressure(r.u,z0-spread)+water.pressure(r.u,z0+spread));
      downflow=sqrt(2*P/(1+.58*max(0,depth)));
      const spray=water.intercept(r.u,z0,p.y-.23,.46,splatter);
      bore=1-exp(-9*spray);
      if(bore>0)depth=max(depth,-.25+.52*bore);
    }
    const local=s.shoreward?r:null;
    if(local&&angle<0)angle=flatAngle(-8*angle,local);
    const e=disturbance(time,d,angle,0,field.developed);
    const turbulence=local
      ?aeration(local,angle,field.t)
      :boreFraction(r,field.developed);
    const surf=current(ARC*angle);
    const jet=smooth((angle-PI)/1.42);
    // Resolved orbital return flow, an accelerating sheet and a
    // descending bore where it plunges into the rolling whitewater.
    const run=(surf+(4.4-surf)*(1-field.developed)+jet*3.4)*(id>lip?-1:1);
    const exposed=exp(-max(depth,0)*.42);
    const foam=local?turbulence:max(bore,surge.air,turbulence*smooth((angle+1.65)/1.55));
    const roller=foam*exp(-max(0,depth)*.58);
    const currentV=run+e.v/.42;
    const backWater=local?angle>PI:id>=back;
    let drop=backWater?0:nz*currentV,shore=backWater?2.3:waveSpeed()-ny*currentV;
    if(!local&&angle>PI){
      const packet=jetPacket(r,angle-PI),mix=smooth((angle-PI)/.65);
      drop+=mix*(packet.vy-drop);
      shore+=mix*(waveSpeed()+packet.speed-shore);
    }
    velocity.set(e.u/.42*exposed+.55*roller,
      drop*exposed*(1-.88*foam)-roller*(3.2+1.25*cos((p.z-shift)*.85)),
      shore*exposed*(1-.57*foam)+3.15*roller);
    if(surge){
      velocity.x+=surge.u*exposed;
      velocity.z+=surge.w*exposed;
      velocity.y-=downflow;
      velocity.z+=bore*(waveSpeed()+splatter.w-velocity.z);
      velocity.y+=bore*(splatter.v-velocity.y);
    }
    normal.set(0,ny,nz);
    // Evaluate the moving active wave at the fallen body, independently
    // of the now loose board and of time since the fall.
    out.outside=reach(r,z0)>.6||2*r.h<1.65||(z0>3.5&&foam<.14);
    out.angle=angle;out.depth=depth;out.foam=foam;
    return out;
  }
  return {at,update,wave};
}

// Relaxation toward the local current. A semi-implicit
// quadratic resistance step cannot overshoot the water velocity.
export function drag(v,flow,wet,k,dt){
  const rate=dt*wet*k*(.55+v.distanceTo(flow));
  v.lerp(flow,rate/(1+rate));
}
export const immersed=(depth,radius)=>smooth(.5+.5*depth/radius);
