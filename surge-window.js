// Keep the optical voxel grid on whole metre boundaries. Shift only
// when the live packet supports fit inside a better 96 m window.
export function surgeWest(reference,width,a,b,phase){
  let left=Infinity,right=-Infinity;
  function include(source,weight){
    if(!source||weight<=0)return;
    for(let i=0;i<source.length;i+=7){
      const x=source[i],age=source[i+4],up=source[i+5];
      const radius=1.4+.049*Math.max(0,up+9.81*age)*age;
      left=Math.min(left,x-radius);
      right=Math.max(right,x+radius);
    }
  }
  include(a,1-phase);
  include(b,phase);
  const lo=Math.ceil(right-width),hi=Math.floor(left);
  return lo<=hi?Math.max(lo,Math.min(reference,hi)):reference;
}
