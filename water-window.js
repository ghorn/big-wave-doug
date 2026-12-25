// Geometry for the upward view from beneath a wave. Follow the water
// connected to the bed. A vertical ray can leave it, cross a dry barrel,
// enter the lip and leave again. Keep the intervening gap dry. Units m.
export const span=25,spacing=.75;

// Parity integration on a folded surface. Subtract the first (lowest)
// interface from the sum of signed intersections to get the thickness
// of *other* liquid lying above it. Half-open intervals count a shared
// vertex once. Self intersections with reversed winding are clamped.
export function columnWindow(points,z0,dz,size,write,y=new Float64Array(size),occupied=new Float64Array(size)){
  y.fill(Infinity);occupied.fill(0);
  let prevY=0,prevZ=1000;
  for(const p of points){
    const sign=p.z<prevZ?1:-1;
    const start=Math.max(0,Math.ceil((Math.min(p.z,prevZ)-z0)/dz));
    const end=Math.min(size,Math.ceil((Math.max(p.z,prevZ)-z0)/dz));
    for(let j=start;j<end;j++){
      const h=prevY+(p.y-prevY)*(z0+j*dz-prevZ)/(p.z-prevZ);
      y[j]=Math.min(y[j],h);
      occupied[j]+=sign*h;
    }
    prevY=p.y;prevZ=p.z;
  }
  for(let j=0;j<size;j++){
    if(Number.isFinite(y[j]))write(j,y[j],Math.max(0,occupied[j]-y[j]));
    else write(j,prevY,0);
  }
}

// Store local slopes rather than deriving them from screen derivatives
// at the horizon. Slopes near a fold are bounded for the one-sheet lookup.
export function waterWindow(T){
  const raster=new Uint16Array(span*span*4),level=new Float32Array(span*span);
  const map=new T.DataTexture(raster,span,span,T.RGBAFormat,T.HalfFloatType);
  map.magFilter=map.minFilter=T.LinearFilter;
  const coverage=new Uint8Array(span*span);
  const froth=new T.DataTexture(coverage,span,span,T.RedFormat);
  froth.magFilter=froth.minFilter=T.LinearFilter;
  const origin=new T.Vector2();
  const half=T.DataUtils.toHalfFloat;
  const slope=(a,b)=>half(Math.max(-3,Math.min(3,(a-b)/(2*spacing))));
  function update(flow,focus,shift){
    const x=flow.gridX(focus.x)-spacing*(span>>1);
    const z=spacing*(Math.round((focus.z+shift)/spacing)-(span>>1));
    origin.set(x,z-shift);
    for(let i=0;i<span;i++){
      flow.windowAt(x+spacing*i,z,spacing,span,(j,h,cover,air)=>{
        const k=j*span+i;
        level[k]=h;
        coverage[k]=Math.round(255*Math.max(0,Math.min(1,air)));
        raster[4*k]=half(h);
        raster[4*k+3]=half(cover);
      });
    }
    for(let j=0;j<span;j++)for(let i=0;i<span;i++){
      const k=j*span+i;
      raster[4*k+1]=i&&i<span-1?slope(level[k+1],level[k-1]):0;
      raster[4*k+2]=j&&j<span-1?slope(level[k+span],level[k-span]):0;
    }
    froth.needsUpdate=map.needsUpdate=true;
  }
  return {map,origin,update,froth};
}

// Snell and Fresnel, looking out from water. The sky and sun follow the
// ride's time of day. The transmitted path uses a single local sheet and
// a vertical roof optical depth, not a multi-bounce renderer.
export const underwaterLight=/* glsl */`
uniform sampler2D topField, airField;
uniform vec2 topOrigin;
uniform vec3 airSun, wetSun;
const float indexWater=1.333;
float frothAt(vec2 xz){
  vec2 uv=(xz-topOrigin)/${spacing.toFixed(5)};
  float edge=max(abs(uv.x-${(span>>1)}.),abs(uv.y-${(span>>1)}.));
  return texture2D(airField,(uv+.5)/float(${span})).r*(1.-smoothstep(9.,12.,edge));
}
vec4 interfaceAt(vec2 xz){
  vec2 uv=(xz-topOrigin)/${spacing.toFixed(5)};
  vec4 at=texture2D(topField,(uv+.5)/float(${span}));
  float edge=max(abs(uv.x-12.),abs(uv.y-12.));
  return mix(at,vec4(surface,0.,0.,0.),smoothstep(9.,12.,edge));
}
// Return spectral contrast remaining after travelling a given distance.
// Site haze and channel ratios are art direction, not in situ readings.
vec3 visibility(float distance){
  return exp(-haze*vec3(1.9,1.00,.92)*distance);
}
float skyFraction(float cosine,float incident){
  if(incident<=0.||cosine<=0.)return 0.;
  float rs=(indexWater*cosine-incident)/(indexWater*cosine+incident);
  float rp=(cosine-indexWater*incident)/(cosine+indexWater*incident);
  return 1.-.5*(rs*rs+rp*rp);
}
`;
