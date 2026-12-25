import {gateDepth,bayDepth,reefDepth,reefRidgeGain,reefTransit,ridges,ridgeDepth} from './open-depth.js';
import {smoothstep as smooth,mix} from './math.js';
// Distances in metres. +x is along the ride, +z toward shore in the
// *inertial* frame of the solver. A higher z means farther inshore,
// regardless of how the camera or the crest has moved. See SEABED.md
// for real observations, game-scale approximations and vertical datum.
const {sin,cos,max,floor,imul}=Math;
function hash(x,z){
  let v=imul(x,0x1664525)^imul(z,0x1b873593);
  v=imul(v^(v>>>16),0x7feb352d);
  v=imul(v^(v>>>15),0x846ca68b);
  return ((v^(v>>>16))>>>0)/4294967296;
}
function n(x,z){
  const a=floor(x),b=floor(z),u=smooth(0,1,x-a),v=smooth(0,1,z-b);
  return mix(mix(hash(a,b),hash(a+1,b),u),mix(hash(a,b+1),hash(a+1,b+1),u),v)-.5;
}

// Swami’s SD-0660. SANDAG 2022 table and USACE 2015 appendix list
// historical closure locations (875 ft, –12 ft) and (1650 ft, –30 ft)
// from two survey periods. Use only their broad grade, not tide or absolute
// registration. Retain the game’s central 4.52 m depth and existing channel.
// Join the old shallow bench and the outer extent with continuous slopes.
export function swamiGrade(d){
  const slope=18/775;
  const h=4.52-slope*d;
  // Beyond the modeled reef, ease to a constant at each end. The
  // curved endcaps (0.4 m either side) are not surveyed topography.
  const round=x=>x<=-.4?0:x>=.4?x:(x+.4)**2/1.6;
  return 1.96+round(h-1.96)-round(h-7.6);
}

// kind selects sand, sedimentary rock, reef limestone or coral.
// Colour and visibility are art direction for the chosen conditions.
export const beds={
  jaws:{kind:1,name:'Volcanic ledge',mist:[.02,.29,.39],haze:.112,sediment:.15,
    profile(x,z){return 18-8*smooth(-32,40,z-.12*x)+3.5*smooth(95,168,x)+1.5*n(x*.1,z*.08)}},
  crissy:{kind:0,name:'Bay sand',mist:[.078,.285,.26],haze:.24,sediment:.79,
    profile(x,z){
      // Schematic strait, inner shoals and island shelf. Metres below datum.
      return gateDepth(x,z)+1.2*n(x*.02,z*.04);
    }},
  third:{kind:0,name:'Bay silt',mist:[.16,.295,.236],haze:.29,sediment:.92,
    profile(x,z){return bayDepth(z)+ridgeDepth(ridges.third,x,z)}},
  hookipa:{kind:3,name:'Outer reef',mist:[.013,.39,.47],haze:.095,sediment:.19,
    profile(x,z){
      const h=reefDepth(z),reef=ridgeDepth(ridges.hookipa,x,z),noise=n(x*.1,z*.08);
      return reefTransit?h+reefRidgeGain(z)*(reef+noise):h+reef+noise;
    }},
  blacks:{kind:0,name:'Sandbar',mist:[.064,.335,.337],haze:.14,sediment:.88,
    profile(x,z){
      const bar=z+3.6*sin(.078*x)+1.8*sin(.18*x);
      return max(1.08,4.75-.072*bar)+.39*sin(.27*bar+.5*cos(.23*x))+.21*n(.1*x,.1*z);
    }},
  nazare:{kind:0,name:'Sand',mist:[.075,.269,.302],haze:.205,sediment:.63,
    profile(x,z){
      // Surfing on a shoaling shelf, not in the abyssal canyon.
      const bank=z+12*sin(.026*x);
      return max(2.1,23.5-.049*bank)+.67*sin(.068*bank+.55*sin(.036*x))+.7*n(.04*x,.045*z);
    }},
  mavericks:{kind:1,name:'Rock shelf',mist:[.039,.283,.266],haze:.155,sediment:.26,
    profile(x,z){
      const d=z-.13*x+3.3*sin(.12*x);
      const spur=sin(.58*x-.19*z+.36*sin(z*.4));
      return 6.65+4.1*(1-smooth(-9,6,d))-1.42*smooth(12,30,d)+
        2.2*smooth(.4,.96,spur)+2.5*smooth(115,168,x)+.67*n(.18*x,.23*z);
    }},
  wedge:{kind:0,name:'Sand',mist:[.128,.377,.357],haze:.165,sediment:1.15,
    profile(x,z){
      // Steep shorebreak backed by a shallow sand apron.
      return 1.04+max(0,3.12-.09*z)+.15*sin(x*.42+z*.27)+.23*n(.18*x,.24*z);
    }},
  pipeline:{kind:2,name:'Limestone reef',mist:[.008,.465,.55],haze:.085,sediment:.31,
    profile(x,z){
      const d=z-.085*x+.86*sin(.21*x);
      const slot=smooth(.63,.99,cos(1.18*x+.57*z+.5*sin(z*.53)));
      return 1.57+3.65*(1-smooth(-14,13,d))+4.7*(1-smooth(-150,-82,d))
        +.64*slot+1.15*n(x*.19,z*.36);
    }},
  teahupoo:{kind:3,name:'Coral reef',mist:[.012,.51,.552],haze:.069,sediment:.19,
    profile(x,z){
      // The hollow's low point is y=0, about three metres below mean
      // water. A steep fore reef rises to a bench, then a second lip.
      const d=z-.19*x+1.6*sin(.13*x);
      const face=7.15+10.1*(1-smooth(-30,-12,d))-5.89*smooth(0,21,d);
      const pass=5.9*smooth(81,128,x-.45*z);
      return face+pass+.28*sin(.65*x-.13*z)+.26*n(x*.27,z*.3);
    }},
  swamis:{kind:1,name:'Rock reef',mist:[.096,.36,.311],haze:.12,sediment:.42,
    profile(x,z){
      const d=z-.19*x+2.45*sin(.056*x);
      const channel=2.85*smooth(140,195,x-.36*z);
      return swamiGrade(d)+channel+.33*sin(.56*d)+.54*n(.2*x,.21*z);
    }}
};

// Relief is part of the collision surface. Only sub-grid detail such as
// shell grit, short algae and the tips of coral is added by the renderer.
export function bedVertex(site,x,z){
  const depth=site.profile(x,z);
  if(!site.kind)return -depth+.028*sin(12*z+.59*x+.78*sin(1.23*x))+.056*n(1.2*x,2.6*z);
  const joint=n(1.14*x,.81*z),fine=n(3.1*x,2.79*z);
  if(site.kind===1){
    const dip=.29*x+.1*z;
    const ledge=smooth(-.41,.17,sin(4*dip+1.3*joint));
    return -depth+.26*(ledge-.5)+.36*joint+.12*fine;
  }
  const lens=smooth(.06,.39,joint+.33*fine);
  if(site.kind===2)return -depth+.23*(lens-.38)+.36*joint+.14*fine;
  return -depth+.24*(lens-.3)+.19*joint+.108*fine;
}

// Three's plane divides each cell on the (1,0) to (0,1) diagonal.
// Interpolate the actual triangles for ragdoll and board contacts.
export const grid=6;
/** @param {{set:(x:number,y:number,z:number)=>{normalize:()=>unknown}}} [normal] */
export function bedHeight(site,x,z,normal){
  const i=floor(grid*x),j=floor(grid*z),u=grid*x-i,v=grid*z-j;
  const X=i/grid,Z=j/grid,d=1/grid;
  const b=bedVertex(site,X+d,Z),c=bedVertex(site,X,Z+d);
  if(u+v<=1){
    const a=bedVertex(site,X,Z);
    if(normal)normal.set((a-b)/d,1,(a-c)/d).normalize();
    return (1-u-v)*a+u*b+v*c;
  }
  const a=bedVertex(site,X+d,Z+d);
  if(normal)normal.set((c-a)/d,1,(b-a)/d).normalize();
  return (u+v-1)*a+(1-v)*b+(1-u)*c;
}
