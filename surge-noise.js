// Visual-only turbulence. The integer lattice repeats along all axes.
// Each octave is baked once with eased interpolation. The draw samples
// this texture at two physical scales without generating noise per frame.
export function surgeNoise(size=48,seed=713929){
  const voxels=new Uint8Array(4*size**3);
  const volume=new Float32Array(voxels.length);
  const weights=[.58,.28,.14];
  const ease=t=>t*t*t*(10+t*(6*t-15));
  const lerp=(a,b,t)=>a+(b-a)*t;
  for(let octave=0;octave<weights.length;octave++){
    const n=4<<octave,mask=n-1;
    const lattice=new Float32Array(4*n**3);
    for(let i=0;i<lattice.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      lattice[i]=seed/4294967296;
    }
    const axes=Array.from({length:size},(_,i)=>{
      const center=(i+.5)*n/size,cell=Math.floor(center);
      return [cell&mask,(cell+1)&mask,ease(center-cell)];
    });
    const at=(x,y,z)=>4*(x+n*(y+n*z));
    let offset=0;
    for(const [z0,z1,tz] of axes)for(const [y0,y1,ty] of axes)for(const [x0,x1,tx] of axes){
      const a=at(x0,y0,z0),b=at(x1,y0,z0),c=at(x0,y1,z0),d=at(x1,y1,z0);
      const e=at(x0,y0,z1),f=at(x1,y0,z1),g=at(x0,y1,z1),h=at(x1,y1,z1);
      for(let k=0;k<4;k++){
        const low=lerp(lerp(lattice[a+k],lattice[b+k],tx),lerp(lattice[c+k],lattice[d+k],tx),ty);
        const high=lerp(lerp(lattice[e+k],lattice[f+k],tx),lerp(lattice[g+k],lattice[h+k],tx),ty);
        volume[offset++]+=weights[octave]*lerp(low,high,tz);
      }
    }
  }
  for(let i=0;i<voxels.length;i++)voxels[i]=Math.round(255*volume[i]);
  return voxels;
}
