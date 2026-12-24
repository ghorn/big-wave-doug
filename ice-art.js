import {railPower} from './hull.js';

// The 64 samples around each shortboard section leave 16 bands from the
// stringer to each rail. Wrap the bright edge around to the underside.
const twilight=[
  0x3644bc,0x253398,0x152479,0x192885,0x2934a9,0x444bd5,0x7465ed,
  0x4551d2,0x479af5,0x5deefe,0xafffff,0x16b5df,0x044f9b,0x173880,
  0x00bee1,0x67ffff,0xd3ffff
];
const lagoon=[
  0x087bb8,0x035493,0x063c7f,0x024986,0x0664a7,0x0786cc,0x04abdc,
  0x1188d4,0x29deef,0xc4ffff,0x09cadc,0x077aaa,0x3833a4,0x392785,
  0x03c1db,0x6bffff,0xd3ffff
];
export function icePaint(x,a){
  const band=Math.round(Math.asin(Math.abs(Math.sin(a)))*32/Math.PI);
  const tip=Math.abs(x);
  if(tip>1.026)return band<5?0xe7ffff:0x47f9f5;
  const t=Math.min(1,Math.max(0,(tip-.08)*4.5),Math.max(0,(x+.76)*4));
  const a0=twilight[band],a1=lagoon[band];
  const mix=k=>Math.round(((a0>>k)&255)*(1-t)+((a1>>k)&255)*t);
  return mix(16)<<16 | mix(8)<<8 | mix(0);
}

// Embossed facets on the existing gloss mesh. Reconstruct the superellipse
// used by the loft so even the tips follow the rocker and curved shoulders.
export function snowflakes({builds,V,vertex},deck,profile){
  const mesh=builds.get(deck),power=2/railPower;
  const white=0xffffff,ice=0xabffff,blue=0x61dfff,gold=0xffde88;
  function inset(x,z,color,rise=0){
    const [,w,d,h]=profile(x);
    const y=h+d*(1-(Math.abs(z)/w)**power)**(1/power);
    const id=mesh.positions.length/3;
    vertex(mesh,V(x,y+.002+rise,z),color);
    return id;
  }
  function flake(x,radius,angle){
    const center=inset(x,0,blue,.004);
    for(let i=0;i<6;i++){
      const a=angle+i*Math.PI/3, dx=radius*Math.cos(a), dz=radius*Math.sin(a);
      const point=(u,v,c,rise=0)=>inset(x+u*dx-v*dz,u*dz+v*dx,c,rise);
      const base=point(.138,0,white,.002);
      const tip=point(1,0,white);
      // Two bevels per arm. Each fork shares its root with the shaft.
      const rows=[[.138,.138/Math.sqrt(3)],[.34,.068],[.50,.068],
        [.70,.058],[.81,.124]];
      const ridge=rows.map(([u],k)=>k?point(u,0,white,.0025):base);
      for(const s of [-1,1]){
        function face(p,q,r){
          if(s>0)mesh.indices.push(p,q,r);
          else mesh.indices.push(p,r,q);
        }
        const edge=rows.map(([u,v])=>point(u,s*v,s>0?ice:white));
        face(center,edge[0],base);
        for(let j=1;j<rows.length;j++){
          face(ridge[j-1],edge[j-1],edge[j]);
          face(ridge[j-1],edge[j],ridge[j]);
        }
        face(ridge[4],edge[4],tip);
        const twig=point(.624,s*.302,white);
        const barb=point(.69,s*.24,ice);
        face(edge[1],twig,barb);
        face(edge[1],barb,edge[2]);
      }
      // A suspended gold-tipped prism in the space between branches.
      const inner=point(.23,.133,blue), outer=point(.49,.283,gold);
      const left=point(.294,.24,white), right=point(.355,.134,ice);
      mesh.indices.push(inner,left,outer,inner,outer,right);
    }
  }
  flake(-.064,.215,.08);
  flake(.736,.148,-.07);
  flake(-.805,.139,.15);

  // Four-point glints down the rails, clear of both stance patches.
  for(const [x,z,r] of [[-.65,.10,.037],[-.35,-.11,.054],[-.265,.106,.033],
    [.164,-.103,.04],[.25,.11,.058],[.522,-.099,.048],[.575,.08,.031],[.936,0,.042]]){
    const core=inset(x,z,white,.002);
    const ring=[];
    for(let k=0;k<8;k++){
      const t=k*Math.PI/4,l=k%2?r*.31:r;
      ring.push(inset(x+l*Math.cos(t),z+.76*l*Math.sin(t),k%2?white:ice));
    }
    for(let k=0;k<8;k++)mesh.indices.push(core,ring[(k+1)%8],ring[k]);
  }
}
