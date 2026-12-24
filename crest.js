// Nose, outer skin and rounded back rows from native/src/sea.rs.
export const rearRows=35,extraRows=6+20+rearRows;

// Both sides of the plunging jet share the same Lagrangian label.
// Free fall stretches the parcels and the bubbles born inside them.
// Use a metric coordinate along the crown outside the overturning part.
export const crestShading=/* glsl */`
if(vCap.x>0. && depth>.002) {
  float thick=surf.y>.5 ? .22+.57*smoothstep(0.,3.,edge):max(0.,vCap.y);
  float fallTime=max(0.,vJet.x);
  float plunging=smoothstep(.01,.64,fallTime);
  // A parcel retains the label of its emission. Lateral shear and
  // turnover stretch pockets of air instead of straight vertical bands.
  float emission=time-fallTime;
  vec2 fall=vec2(x,min(a-3.14159,0.)*5.5-5.6*emission);
  fall.y+=mix(0.,-thick*1.4,vJet.y*(1.-plunging));
  if(surf.y>.5)fall.y=.78*z-.83*vPos.y-3.45*time;
  vec3 pool=texture2D(uNoise,fall*vec2(.012,.019)+.006*drift).rgb;
  vec2 winding=fall+vec2(1.01,1.16)*(pool.gr-.5)+.32*drift;
  winding.x+=.41*fallTime*(pool.b-.5);
  vec3 ribbons=texture2D(uNoise,winding*vec2(.037,.044)).rgb;
  vec2 curlUV=winding+.30*(ribbons.rg-.5);
  vec3 silkJet=texture2D(uNoise,mat2(.13,-.064,.055,.087)*curlUV).rgb;
  vec3 spray=texture2D(uNoise,curlUV*vec2(.226,.149)+.011*silkJet.gb).rgb;
  vec3 beads=texture2D(uNoise,curlUV*vec2(.482,.36)+.035*spray.gr).rgb;
  float tear=1.-smoothstep(.06,1.8,edge);
  float down=smoothstep(.26,1.4,fallTime);
  float brine=.31*pool.r+.25*ribbons.g+.20*silkJet.g+.15*spray.r+.09*beads.b;
  // Keep the connected water surface closed. The native parcel
  // emitter handles the droplets shed around this turbulent boundary.
  float fingers=.33*silkJet.g+.31*ribbons.b+.21*spray.x+.15*beads.g;
  vec2 bump=.13*(ribbons.gr-.5)+vec2(.166,.128)*(silkJet.gb-.5)+.074*(beads.rb-.5);
  vec3 normal=normalize(vn+B*bump.x+T*bump.y);
  if(!gl_FrontFacing)normal=-normal;
  vec3 shine=reflect(-V,normal);
  float spec=max(0.,dot(shine,uSun));
  float rim=pow(1.-sat(dot(normal,V)),3.);
  float key=sat(dot(normal,uSun));
  float glass=exp(-(.39+1.4*(1.-brine))*thick/max(.47,abs(dot(normal,V))));
  float cold=coastMix.y;
  vec3 deep=mix(vec3(.008,.155,.235),vec3(.014,.11,.108),cold);
  vec3 clear=mix(vec3(.08,.716,.721),vec3(.105,.46,.365),cold);
  vec3 body=mix(deep,clear,sat(.05+.89*glass+.35*(pool.g-.5)+.13*key));
  body+=vec3(.12,.28,.23)*(.42*key+glass)*(.25+.65*ribbons.r);
  body*=.66+.23*normal.y+.28*key+.24*brine+.12*silkJet.g;
  body=mix(body,mix(deep,sky(shine),smoothstep(-.32,.18,shine.y)),.061+.55*rim);
  body=seaLight(body)+lightTint()*(.14*pow(spec,19.)+.88*pow(spec,256.));
  float outer=vJet.y;
  float frothing=brine+.13*(fingers-.48)+.14*tear+.055*plunging+.025*outer+.15*down+.08*down*(spray.g-.5)
                  +.035*eddy+.06*depth+.08*surf.y-.06*(1.-outer);
  float veil=smoothstep(.40,.84,frothing);
  float foamJet=smoothstep(.62,.85,frothing);
  float laceJet=1.-smoothstep(.008,.08,abs(spray.r-.5)+.025*beads.r);
  // All vertices on a rolled tip share a release time. Use a
  // metric, three-axis foam field there so that a single streak
  // cannot wrap all the way around the rounded cross-section.
  vec3 adv=vec3(x-.51*time,vPos.y+2.31*time,z-1.68*time);
  // Rotate all three projections together. Axis-aligned samples used
  // to meet in a grid across the lower edge of the curling sheet.
  mat3 eddyFrame=mat3(.36,.48,-.80, .80,-.60,0., .48,.64,.60);
  adv=eddyFrame*adv;
  vec3 direction=eddyFrame*vn;
  vec3 wgt=direction*direction;
  wgt=wgt*wgt;
  wgt/=max(.001,wgt.x+wgt.y+wgt.z);
  vec3 tuft=texture2D(uNoise,.087*adv.xy).rgb*wgt.z
           +texture2D(uNoise,.087*adv.yz).rgb*wgt.x
           +texture2D(uNoise,.087*adv.zx).rgb*wgt.y;
  vec2 frothUV=vec2(x-.32*z,.69*vPos.y+.83*z)+vec2(-.16,.47)*time;
  vec3 clots=texture2D(uNoise,.132*frothUV+.008*tuft.gr).rgb;
  vec3 fizz=texture2D(uNoise,.27*vec2(x+.43*z,vPos.y-.31*z)+
                       vec2(-.09,.41)*time+.012*tuft.rb).rgb;
  float rollNoise=.29*tuft.g+.26*clots.g+.19*fizz.r+.13*tuft.b+.13*clots.b;
  float lather=.36*tuft.r+.27*clots.r+.18*fizz.g+.19*rollNoise;
  float bubble=smoothstep(.32,.68,lather+.41*(rollNoise-.50));
  float air=sat(.16*veil+.24*foamJet+(.13*laceJet+.1*beads.g)*veil
                +.12*tear+.17*down+.25*outer+.61*(bubble-.5));
  float rough=sat(.24+.74*tear+.22*down+.22*outer);
  air=mix(air,sat(.13+.56*bubble+.32*(clots.b-.5)+.22*down+.11*tear),rough);
  // The belly sees the trough, the exterior sees the sky. Keep the
  // underside in shade, even when looking straight through the barrel.
  float sunlit=sat(.42+.50*normal.y+.34*outer+.16*key);
  body=mix(seaLight(vec3(.026,.123,.147)),body,.31+.53*sunlit);
  vec3 suspended=mix(vec3(.012,.145,.202),vec3(.09,.51,.50),.22+.4*sunlit+.3*tuft.r+.13*key);
  body=mix(body,seaLight(suspended),.76*rough);
  float scatter=sat(.24+.12*key+.26*sunlit+.11*facingSun+.09*brine+.09*rim+.08*outer+.11*tear);
  vec3 shadow=mix(vec3(.065,.24,.283),vec3(.137,.233,.259),cold);
  vec3 spume=mix(shadow,vec3(1.,.997,.978),scatter);
  spume+=.16*(clots.r-.5)+.24*(tuft.g-.5)+.17*(fizz.g-.5)+.12*(bubble-.5);
  body=mix(body,mistLight(spume),air);
  body+=.15*(clots.b-.5)+.19*(fizz.g-.5)+.18*(tuft.b-.5);
  if(surf.y<.5){
    // Direct light penetrates the thin leading rim. The thick, shaded
    // interior remains green and dark. Aeration gathers on the windward
    // top and grows again near the impact, leaving a connected glass lip.
    // A plume of wind-stripped bubbles collects on the upper boundary.
    // The lower branch stays in shade behind the projecting mass.
    float exposed=smoothstep(.88,1.,height+.16*(lather-.5)+.14*(tuft.g-.5));
    float crown=outer*smoothstep(.04,.72,normal.y+.2*(tuft.r-.5))
               *(1.-smoothstep(.18,1.04,fallTime))*exposed;
    float base=1.-smoothstep(.12,1.8,vPos.y);
    float windFoam=smoothstep(.42,.77,lather+.37*(rollNoise-.5)+.34*crown+.31*base);
    float bubbly=sat(.014+.12*tear+.016*plunging+.88*crown+.87*base);
    float transmit=sat(.43*tear+.18*key+.08*outer+.19*glass+.31*(lather-.5));
    vec3 poolLight=mix(vec3(.004,.078,.099),vec3(.019,.345,.326),transmit);
    poolLight=mix(poolLight,vec3(.02,.21,.202),cold*.35);
    poolLight+=vec3(.086,.21,.20)*(.34*sunlit+.38*(rollNoise-.38)+.21*(tuft.g-.39));
    vec3 hollow=seaLight(poolLight)+lightTint()*(.072*pow(spec,14.)+.40*pow(spec,185.));
    // Thick water filters incident light. Keep bright refracted
    // fibres on the thin, scalloped nose where the sheet stretches.
    float under=sat(.64-.60*normal.y-.28*outer);
    hollow*=1.-.44*under;
    hollow=mix(hollow,body,.055+.12*rim+.10*tear);
    float wisps=tear*smoothstep(.47,.74,lather+.33*(tuft.g-.5)+.2*(ribbons.g-.5));
    hollow+=seaLight(vec3(.06,.18,.145))*wisps;
    float scum=windFoam*(bubbly+.30*smoothstep(.58,.77,lather+.34*(rollNoise-.51)));
    body=mix(hollow,mistLight(spume),sat(scum));
  }
  float wetCap=vCap.x*smoothstep(.012,.36,depth);
  water=mix(water,body,wetCap*(1.-coastMix.x*(.94-.94*depth)));
}
`;
