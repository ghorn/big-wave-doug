// Fixed-frequency propagation over a smooth transect. Conserve the component
// of k parallel to depth contours. Integrating k_perp avoids the spurious
// spatial gradients of k(x)*x. No changing tide or reflected branch.
const {sqrt,tanh,abs,sign,min,max}=Math;
const g=9.81;
export function wavenumber(sigma,h){
  const deep=sigma*sigma/g;
  let k=max(deep,sqrt(deep/h));
  for(let i=0;i<7;i++){
    const b=tanh(k*h);
    k-=(k*b-deep)/(b+k*h*(1-b*b));
  }
  return k;
}
const group=(k,h,sigma)=>.5*sigma/k*(1+2*k*h/Math.sinh(2*k*h));
export const count=257,stride=4; // integral, amplitude, second harmonic, depth

export function ray(c,profile,U){
  const {step,start,depth,alongX,max:H,spilling}=profile;
  const {kx,kz,omega,a}=c,k0=Math.hypot(kx,kz),kn=alongX?kx:kz,kt=alongX?kz:kx;
  const normalCurrent=alongX?U:0;
  const cg0=group(k0,H,omega),flux0=cg0*kn/k0+normalCurrent;
  const branch=sign(flux0)||1;
  const table=new Float64Array(count*stride);
  const limits=spilling?new Float64Array(count):null;
  const bound=spilling?new Float64Array(count):null;
  let prior=0,integral=0;
  for(let j=0;j<count;j++){
    const h=depth(start+j*step);
    let q=kn;
    if(h!==H){
      if(normalCurrent===0)q=branch*sqrt(max(0,wavenumber(omega,h)**2-kt*kt));
      // Solve stationary Doppler dispersion on the incoming group branch.
      // Short waves already in deep water cannot resolve the bed.
      else if(k0*h<8){
        const residual=d=>{
          const r=kn+branch*d,k=sqrt(kt*kt+r*r);
          return sqrt(g*k*tanh(k*h))+normalCurrent*branch*d-omega;
        };
        let lo=0,hi=k0*.0001;
        while(hi<k0*4&&residual(hi)<0)hi*=2;
        if(residual(hi)>=0){
          for(let i=0;i<30;i++){
            const mid=(lo+hi)*.5;
            if(residual(mid)<0)lo=mid;else hi=mid;
          }
          q=kn+branch*(lo+hi)*.5;
        }
      }
    }
    const k=sqrt(kt*kt+q*q),sigma=omega-normalCurrent*(q-kn);
    const flux=group(k,h,sigma)*q/k+normalCurrent;
    // In the grazing limit a one-way wave-action model is singular.
    // Retain a local wind train there, fading in transported action with
    // the fraction of group velocity crossing the contours.
    const normalFraction=min(1,abs(flux0)/cg0);
    const action=flux0*flux>0?sqrt((sigma/omega)*flux0/flux):1;
    const target=a*(1+normalFraction*(action-1));
    const b=tanh(k*h);
    const limit=.446*b/k; // Miche limiting steepness for a single component
    const A=spilling?target:min(target,limit);
    if(limits){
      limits[j]=target>0?min(limit,.39*h)/target:1;
      bound[j]=k*(3-b*b)/(4*b*b*b);
    }
    // Second order Stokes coefficient. Limit B/A to 1/4 where the
    // truncated profile would grow a synthetic crest at its trough.
    const B=min(A*.25,k*A*A*(3-b*b)/(4*b*b*b));
    if(j)integral+=(prior+q)*.5*step;
    const i=j*stride;
    table[i]=integral;table[i+1]=A;table[i+2]=B;table[i+3]=h;
    prior=q;
  }
  if(limits){
    // Finite-depth breaking removes outgoing action. Order each ray by
    // the cross-reef component of its group velocity, including cross seas.
    let transmission=1;
    for(let k=0;k<count;k++){
      const j=branch>0?k:count-1-k,i=j*stride;
      transmission=min(transmission,limits[j]);
      const A=table[i+1]*transmission;
      table[i+1]=A;
      table[i+2]=min(A*.25,bound[j]*A*A);
    }
  }
  // Anchor shelf rays to the incoming offshore phase. Existing transects
  // retain their phase origin at the middle station.
  const origin=spilling?(branch>0?0:count-1):128;
  const center=origin*stride,offset=kn*(start+origin*step)-table[center];
  for(let i=0;i<table.length;i+=stride)table[i]+=offset;
  return table;
}

// Sum-frequency bound elevation, long-crested deep-water limit.
// For i=j the coefficient is k A² / 2. Cross pairs occur twice,
// yielding (k_i+k_j) A_i A_j / 2. Use only the Gate wind-sea cluster,
// whose three directions span <8°. Short chop and distant ocean swell
// do not belong to this narrow-band group. Fade the approximation from
// intermediate to deep (kh = π), before the one-way ray model degrades.
export function sumBand(i,j,step){
  const table=new Float64Array(count*stride);
  for(let p=0;p<table.length;p+=stride){
    const h=i.table[p+3];
    const k=c=>{
      const q=(c.table[min(p+stride,table.length-stride)]-c.table[max(0,p-stride)])/
          (p===0||p===table.length-stride?step:2*step);
      return Math.hypot(q,c.kz);
    };
    const ki=k(i),kj=k(j);
    const f=max(0,min(1,min(ki,kj)*h*2/Math.PI-1));
    table[p]=i.table[p]+j.table[p];
    table[p+1]=.5*(ki+kj)*i.table[p+1]*j.table[p+1]*f*f*(3-2*f);
    table[p+3]=h;
  }
  return {a:0,kx:i.kx+j.kx,kz:i.kz+j.kz,x:0,z:0,w:i.w+j.w,omega:i.omega+j.omega,phase:i.phase+j.phase,table};
}
