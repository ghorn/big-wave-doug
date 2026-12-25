// Open-water whitecap residue. Active spray is still driven by native
// spill. This second stage carries the last few seconds of entrained
// bubbles and foam on the prevailing current. No feedback into contact.
// The 64 m window scrolls in whole cells, so the rider and camera cannot
// drag the foam or blur it on every move.
const n=128,step=.5;
export const capSpan=n*step;
export function capHistory(row,positions,slopes){
  const buffers=[new Float32Array(3*n*n),new Float32Array(3*n*n)];
  const pixels=new Uint8Array(n*n*2);
  let source=buffers[0],dest=buffers[1];
  let last,clock=0,left=0,top=0;
  // A rolling window is regular even though the water vertex spacing
  // increases offshore. Precompute separable bilinear addresses per axis.
  const cols=new Int32Array(n),rows=new Int32Array(n);
  const tx=new Float32Array(n),tz=new Float32Array(n);
  function axis(origin,idx,frac,stride){
    for(let i=0,k=0;i<n;++i){
      const x=origin+i*step;
      while(k+2<row&&positions[3*(k+1)]<=x)k++;
      idx[i]=stride*k;
      frac[i]=(x-positions[3*k])/(positions[3*k+3]-positions[3*k]);
    }
  }
  function update(ride,t,x,z,current){
    const dt=t-clock;
    if(last===ride&&dt>=0&&dt<1/30-1e-7)return false;
    // Discard stale history on a seek, a new ride or a long suspension.
    const cold=last!==ride||dt<0||dt>.3;
    last=ride;clock=t;
    const u=x-current*t;
    const l=Math.round(u/step)-n/2,b=Math.round(z/step)-n/2;
    axis(l*step-u,cols,tx,3);
    axis(b*step-z,rows,tz,3*row);
    const dx=l-left,dz=b-top;
    left=l;top=b;
    // Same two decay times as the surf tracer. Both are visual assumptions.
    // dB/dt = r(spill - B), dF/dt = k(B - F) with reservoir levels
    // normalized to unit steady spill. Exact update for mean sampled input.
    const r=2,k=.625,eB=Math.exp(-r*dt),eF=Math.exp(-k*dt),lag=k*(eF-eB)/(r-k);
    for(let j=0;j<n;++j){
      const y=j+dz;
      const keep=!cold&&y>=0&&y<n;
      for(let i=0;i<n;++i){
        const m=3*(i+j*n),a=cols[i]+rows[j]+2,c=a+3*row;
        const low=slopes[a]+(slopes[a+3]-slopes[a])*tx[i];
        const high=slopes[c]+(slopes[c+3]-slopes[c])*tx[i];
        const spill=low+(high-low)*tz[j];
        let gas=0,foam=0;
        const col=i+dx;
        if(keep&&col>=0&&col<n){
          const key=3*(col+y*n);
          const prev=source[key],mean=.5*(source[key+2]+spill);
          gas=prev*eB+mean*(1-eB);
          foam=source[key+1]*eF+prev*lag+mean*(1-eF-lag);
        }
        dest[m]=gas;dest[m+1]=foam;dest[m+2]=spill;
        const p=2*(i+j*n);
        pixels[p]=Math.round(gas*255);pixels[p+1]=Math.round(foam*255);
      }
    }
    const tmp=source;source=dest;dest=tmp;
    return true;
  }
  return {size:n,pixels,update,get x(){return (left-.5)*step},get z(){return (top-.5)*step}};
}
