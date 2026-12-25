// Low gliding flight in the same inertial frame and wave train as the rider.
// See HEAVE.md for the biological observations and staging assumptions.
import * as T from './vendor/three.module.min.js';
import {knot,seaHeight,primarySwell} from './conditions.js';
import {activeBreak} from './breaks.js';
const {sin,cos,PI,sqrt,min,max,abs}=Math, tau=2*PI;
const random=n=>{const x=sin(n*72.417+27.6)*7777;return x-Math.floor(x)};

// Choose an encounter once. No following or turning with the camera.
// Resolve a nominal airspeed into a cross-crest leg that matches phase
// speed and the remaining speed along the crest. In very long swell
// let the crest overtake the birds rather than teleport to its face.
export function passage(w,t,x,z,seed,maui=false){
  const c=primarySwell(w,x,z),k=Math.hypot(c.kx,c.kz),phaseSpeed=c.w/k;
  const wind=w.wind*knot*.56,air=maui?13.6:12.4;
  const wn=wind*cos(PI/20),wt=-wind*sin(PI/20);
  const across=max(-air*.85,min(air*.85,phaseSpeed-wn));
  const sign=seed===0?1:random(seed)>.5?1:-1;
  const along=sign*sqrt(air*air-across*across);
  const dx=(c.x*across-c.z*along)/air,dz=(c.z*across+c.x*along)/air;
  const normalSpeed=across+wn,speed=along+wt;
  const vx=c.x*normalSpeed-c.z*speed,vz=c.z*normalSpeed+c.x*speed;
  const phase=c.kx*x+c.kz*z-c.w*t+c.phase;
  // For a following wind that outruns the swell, rising air switches
  // sides. First-order kinematic boundary condition w = eta_t + U.grad eta.
  const best=(phaseSpeed<wn?-1:1)*1.32;
  const shift=w.waves<.2?0:Math.atan2(sin(best-phase),cos(best-phase))/k;
  const n=seed===0?4:[2,2,2,3,3,4,5,6][Math.floor(8*random(seed+2))];
  return {w,c,k,t,x:x+c.x*shift,z:z+c.z*shift,vx,vz,dx,dz,seed,n,maui,wn,phaseSpeed,
    vee:random(seed+3)<.52,span:maui?1.01:2.10};
}
export function birdAt(pass,i,t){
  const {w,x,z,vx,vz,dx,dz,seed,vee,span,maui,wn}=pass;
  const u=t-pass.t,j=seed*8+i,r=random(j+2)*tau;
  // Followers lag by a few spans. Small, independently varying offsets
  // around echelon positions keep adjacent wing tips loosely staggered.
  const slot=vee?Math.ceil(i/2):i,side=vee&&i%2?-1:1;
  const lag=span*(slot*(maui?2.51:1.74)+(i?.19:.09)*sin(.67*t+r)+.24*random(j+5));
  const cross=span*(side*slot*(maui?1.57:1.03)+(i?.18:.09)*cos(.75*t+r));
  const X=x+vx*u-dx*lag-dz*cross,Z=z+vz*u-dz*lag+dx*cross;
  const local=primarySwell(w,X,Z),waveNumber=Math.hypot(local.kx,local.kz);
  const phase=local.kx*X+local.kz*Z-local.w*t+local.phase;
  const lift=local.a*sin(phase)*(local.w-waveNumber*wn);
  const level=seaHeight(X,Z,t,w);
  // A wave of short flapping bouts travels back through the group.
  // Glide for longer in rising air. Reduce the amplitude at each end.
  const beat=t-.19*slot+.085*sin(r),rate=maui?4.5:2.65;
  const drive=max(0,min(1,4*(cos(beat*(maui?1.67:.96))-.43-min(.48,lift*.77))));
  const flap=.066+.051*sin(.96*t+r)+.63*drive*sin(tau*rate*beat+.31*r);
  const bank=(maui?.29:.082)*sin(.98*t+r);
  const scale=span*(.965+.07*random(j)),half=scale/2;
  let y=level+half*(.39+.18*random(j+1)+.06*sin(1.2*t+r)+drive*.44);
  for(const sign of [-1,1]){
    const wing=sign*half*cos(flap);
    const under=seaHeight(X-dz*wing,Z+dx*wing,t,w);
    y=max(y,under+.09-half*sin(flap-sign*bank));
  }
  return {x:X,y,z:Z,dx,dz,scale,flap,bank,phase,lift,level,drive};
}

// One colored mesh per animal. Local X points toward the beak. Split
// the primaries into fingers on the broad pelican wing, taper the
// shearwater wing to a fine swept point. Each wing flexes at the wrist.
function makeBird(maui){
  const points=[],colors=[];
  const face=(a,b,c,color)=>{
    const tint=new T.Color(color);
    for(const p of [a,b,c]){points.push(...p);colors.push(tint.r,tint.g,tint.b)}
  };
  function body(stations,top,bottom){
    let prev;
    for(const [x,h,r,width] of stations){
      const ring=Array.from({length:8},(_,i)=>[x,h+r*cos(i*PI/4),width*sin(i*PI/4)]);
      if(prev)for(let i=0;i<8;i++){
        const j=(i+1)%8,tint=i<2||i>5?top:bottom;
        face(prev[i],ring[i],ring[j],tint);face(prev[i],ring[j],prev[j],tint);
      }
      prev=ring;
    }
  }
  const pale=maui?0xeddfc8:0xb6ada1;
  body([[-.24,.025,.01,.043],[-.105,0,.056,.06],[.058,.005,.074,.064],[.136,.014,.046,.039],[.155,.036,.02,.016]],0x494139,pale);
  if(maui){
    body([[.064,.043,.01,.02],[.142,.05,.04,.036],[.183,.05,.022,.023],[.223,.041,.001,.001]],0x312f30,0x998f81);
  }else{
    body([[.015,.074,.016,.013],[.08,.077,.046,.033],[.139,.081,.04,.04],[.17,.08,.015,.025]],0xffe8b4,0xebdec6);
    body([[.124,.067,.018,.031],[.177,.041,.03,.021],[.32,.026,.006,.006],[.324,.02,0,0]],0xffbf68,0xc66734);
  }
  const root=points.length;
  for(const d of [-1,1]){
    const chord=maui?[[.028,.065,-.088],[.245,.052,-.049],[.37,.023,-.054],[.5,-.083,-.085]]:
      [[.025,.07,-.113],[.21,.044,-.11],[.36,.067,-.066],[.446,.032,-.058]];
    let a,b;
    for(const [z,lead,trail] of chord){
      const A=[lead,.027,z*d],B=[trail,.006,z*d];
      if(a){
        face(a,b,B,z>.4?0x292631:0x554c47);
        face(a,B,A,z>.4?0x393435:0x877763);
      }
      a=A;b=B;
    }
    if(!maui)for(let j=0;j<6;j++){
      const x=.035-.016*j;
      face([x,.026,.43*d],[x-.023,.01,.42*d],[x-.014,.014,(.50-.0017*(2-j)**2)*d],0x251f26);
    }
  }
  const geo=new T.BufferGeometry(),attr=new T.Float32BufferAttribute(points,3);
  geo.setAttribute('position',attr);geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const bird=new T.Mesh(geo,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.86}));
  bird.frustumCulled=false;
  function pose(b,origin,opacity){
    bird.position.set(b.x-origin.x,b.y,b.z-origin.z);
    bird.rotation.set(b.bank,-Math.atan2(b.dz,b.dx),0,'YXZ');
    bird.scale.setScalar(b.scale);
    bird.material.transparent=true;bird.material.opacity=opacity;
    for(let i=root;i<points.length;i+=3){
      const r=points[i+2],angle=b.flap*(.7+.6*abs(r));
      attr.array[i+1]=points[i+1]+sin(angle)*abs(r);
      attr.array[i+2]=r*cos(angle);
    }
    attr.needsUpdate=true;geo.computeVertexNormals();
  }
  return Object.assign(bird,{pose});
}
export function makeFlock(group){
  const birds=[],shear=[];
  let pass,run,last;
  return {update(s){
    const maui=activeBreak().id==='hookipa',t=s.elapsed,origin=s.position;
    const flock=maui?shear:birds;
    if(run!==s.weather||t<last){
      for(const b of [...birds,...shear])b.visible=false;
      run=s.weather;
      const ahead=s.stage==='preview'?-19:19;
      pass=passage(run,t,origin.x+.32*ahead,origin.z+ahead,0,maui);
    }
    last=t;
    if(t-pass.t>10){
      const seed=pass.seed+1;
      const eta=t+5+random(seed+7)*4;
      // Stage the next distant flock at a future crossing, then let it fly.
      const X=origin.x+s.velocity.x*(eta-t)+22*cos(s.turn);
      const Z=origin.z+s.velocity.z*(eta-t)-22*sin(s.turn);
      pass=passage(run,eta,X,Z,seed,maui);
      pass.born=t;
    }
    const fade=min(1,10-(t-pass.t),t-(pass.born??-1));
    for(let i=0;i<6;i++){
      if(i>=pass.n){if(flock[i])flock[i].visible=false;continue}
      if(!flock[i])group.add(flock[i]=makeBird(maui));
      const b=birdAt(pass,i,t),bird=flock[i];
      const opacity=min(fade,(127-Math.hypot(b.x-origin.x,b.z-origin.z))/30);
      bird.visible=opacity>0;
      if(bird.visible)bird.pose(b,origin,opacity);
    }
  }};
}
