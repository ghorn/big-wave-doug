// Nose, outer skin and rounded back rows from native/src/sea.rs.
export const rearRows=35,extraRows=6+20+rearRows;

// Effective RGB attenuation per metre. Suspended air is an optical
// parameter, separate from the void fraction driving the impact model.
export const lipExtinction=/*glsl*/`
vec3 lipSigma(float cold,float suspendedLoad,float strands){
  return mix(vec3(.68,.165,.094),vec3(.79,.38,.41),cold)
         +vec3(.21+.67*suspendedLoad+.24*strands);
}
`;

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
  #ifdef JET_SKIN
  if(surf.y<.5&&vJet.x>0.&&vFlow.w>0.){
    vec3 perturbed=jetSlip(vec2(x,emission-1.));
    vec2 original=vFlow.yz-vec2(0.,shoreSpeed);
    float speed=max(1.,length(original));
    // Map the movement down the free sheet into the existing emission
    // texture coordinate. The same physical label drives both skins.
    fall-=vFlow.w*vec2(perturbed.x,5.6*dot(perturbed.yz,original)/(speed*speed));
  }
  #endif
  // Resolve the rounded edge in arc length, even at constant flight
  // age. Fade back to the common label on both skins beyond the rim.
  float lipArc=1.5707963*thick*vJet.y;
  fall.y-=lipArc*mix(1.,1.-smoothstep(.0,1.5,edge),plunging);
  fall.x+=.35*lipArc*plunging*(1.-smoothstep(.0,1.5,edge));
  if(surf.y>.5)fall.y=.78*z-.83*vPos.y-3.45*time;
  // Release the tracer coordinates as parcels leave the connected
  // face. The Eulerian dye chart stops at the surface, so sampling
  // it in flight would re-attach suspended bubbles to the trough.
  vec2 slip=drift*(1.-vFlow.w);
  vec3 pool=texture2D(uNoise,fall*vec2(.012,.019)+.006*slip).rgb;
  vec2 winding=fall+vec2(1.01,1.16)*(pool.gr-.5)+.32*slip;
  winding.x+=.41*fallTime*(pool.b-.5);
  vec3 ribbons=texture2D(uNoise,winding*vec2(.037,.044)).rgb;
  // Retain the time-of-emission streaks in the body of the jet.
  // Surface air, small ripples and reflections roll continuously across it.
  vec3 tuft=vec3(skin.air,grain.b);
  vec3 spray=texture2D(uNoise,(winding+.30*(ribbons.rg-.5))*vec2(.226,.149)+.011*tuft.gr).rgb;
  // In free flight, switch from slow shore grain to fine inclusions
  // carried on the same release labels as the larger ribbons. Keep
  // the surface gradient and specular glints on the moving skin.
  vec3 inclusions=mix(grain,spray.gbr,vFlow.w);
  tuft.b=inclusions.b;
  float tear=1.-smoothstep(.06,1.8,edge);
  float down=smoothstep(.26,1.4,fallTime);
  float brine=.22*pool.r+.18*ribbons.g+.31*tuft.r+.16*tuft.g+.13*spray.r;
  // Keep the connected water surface closed. The native parcel
  // emitter handles the droplets shed around this turbulent boundary.
  float fingers=.32*tuft.g+.31*ribbons.b+.21*spray.x+.16*inclusions.g;
  vec3 normal=N;
  vec3 shine=R;
  float spec=spark;
  float rim=fresnel;
  float key=sat(dot(normal,uSun));
  // Shared inner/outer thickness, in metres. Effective extinction includes
  // suspended air. RGB values and phase response are artistic estimates,
  // separate from the concentration proxy used by the impact solver.
  float viewPath=inWaterPath(thick,dot(normal,V));
  float sunPath=inWaterPath(thick,dot(normal,uSun));
  // In free flight, use the shared ribbon labels for bulk extinction.
  // At the rounded nose these stretch around the rim. Preserve the
  // attached shoulder's colour grading as the flight weight fades.
  float pockets=.52*pool.r+.48*ribbons.g;
  float suspendedLoad=mix(1.-brine,pockets,vFlow.w);
  vec3 extinction=lipSigma(coastMix.y,suspendedLoad,ribbons.g);
  vec3 transmittance=exp(-viewPath*extinction);
  float glass=dot(transmittance,vec3(.17,.59,.24));
  float cold=coastMix.y;
  vec3 deep=mix(vec3(.008,.155,.235),vec3(.014,.11,.108),cold);
  vec3 clear=mix(vec3(.08,.716,.721),vec3(.105,.46,.365),cold);
  vec3 body=mix(deep,clear,sat(.05+.89*glass+.35*(pool.g-.5)+.13*key));
  body+=vec3(.12,.28,.23)*(.42*key+glass)*(.25+.65*ribbons.r);
  body*=.66+.23*normal.y+.28*key+.24*brine+.12*tuft.g;
  body=mix(body,mix(deep,skyR,smoothstep(-.32,.18,shine.y)),.061+.55*rim);
  body=seaLight(body)+lightTint()*(.14*glintLobe(spec,19.,glintVariance)+.88*glintLobe(spec,256.,glintVariance));
  float outer=vJet.y;
  float frothing=brine+.13*(fingers-.48)+.14*tear+.055*plunging+.025*outer+.15*down+.08*down*(spray.g-.5)
                  +.035*eddy+.06*depth+.08*surf.y-.06*(1.-outer);
  float veil=smoothstep(.40,.84,frothing);
  float foamJet=smoothstep(.62,.85,frothing);
  float laceJet=1.-smoothstep(.008,.08,abs(spray.r-.5)+.025*inclusions.r);
  vec3 clots=vec3(.63*tuft.r+.37*pool.g,ribbons.g,inclusions.r);
  vec3 fizz=vec3(spray.g,.66*inclusions.g+.34*tuft.g,inclusions.b);
  float rollNoise=.29*tuft.g+.26*clots.g+.19*fizz.r+.13*tuft.b+.13*clots.b;
  float lather=.36*tuft.r+.27*clots.r+.18*fizz.g+.19*rollNoise;
  float bubble=smoothstep(.32,.68,lather+.41*(rollNoise-.50));
  float air=sat(.16*veil+.24*foamJet+(.13*laceJet+.1*inclusions.g)*veil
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
    vec3 hollow=seaLight(poolLight);
    vec3 glint=lightTint()*(.072*glintLobe(spec,14.,glintVariance)+.40*glintLobe(spec,185.,glintVariance));
    // Thick water filters incident light. Keep bright refracted
    // fibres on the thin, scalloped nose where the sheet stretches.
    float under=sat(.64-.60*normal.y-.28*outer);
    // Light from above the lip reaches a submerged patch through a
    // different path than the view ray. The rim transmits the most.
    float throughSun=sat(dot(-normal,uSun))*smoothstep(-.04,.23,uSun.y);
    vec3 direct=exp(-sunPath*extinction);
    vec3 scattering=seaLight(mix(vec3(.012,.139,.203),vec3(.04,.178,.17),cold));
    // Mix incident radiance before filtering so a patch of sky
    // cannot erase the scattering inside a thick sheet.
    // Approximate the far boundary as locally parallel. Light from
    // behind the sheet crosses both interfaces, while the interior
    // contributes the complementary, optically thick limit.
    float window=plunging*under*(1.-outer)*smoothstep(-.12,.24,-V.y);
    float pass=(1.-rim)*(1.-rim);
    // Cosine-weighted fraction of the far normal's hemisphere
    // exposed to the sky. Approximate sky fill with the existing
    // scattering tint. The diffuse gain is an art control.
    float openSky=.5*(1.-normal.y)*plunging*(1.-outer);
    vec3 incident=mix(hollow+scattering*openSky,sky(-V),.65*window);
    vec3 behind=incident*transmittance*pass;
    vec3 volume=scattering*(1.-transmittance);
    vec3 forward=lightTint()*vec3(.18,.66,.72)*direct*throughSun*(.20+.71*facingSun);
    hollow=(behind+volume+forward)*(1.-.31*under)+glint;
    // Trace a thin network of the same stretched, released bubbles on
    // both sides of the jet. Preserve the clear window under the rim.
    float film=1.-smoothstep(.008,.074,abs(.52*ribbons.r+.48*spray.g-.50));
    hollow+=lightTint()*vec3(.038,.105,.105)*film*glass*(.28+.72*tear);
    hollow=mix(hollow,body,.098+.16*rim+.11*tear);
    // The inner face reflects the dark opposing wall. On the rim the
    // reflected view opens to sky, giving a moving band at grazing angles.
    vec3 reflected=mix(seaLight(deep)*.54,skyR,smoothstep(-.20,.30,shine.y)*sunlit);
    hollow=mix(hollow,reflected,rim*(.24+.49*sunlit));
    float wisps=tear*smoothstep(.47,.74,lather+.33*(tuft.g-.5)+.2*(ribbons.g-.5));
    hollow+=seaLight(vec3(.06,.18,.145))*wisps;
    // Stretch exposes the thin material at an unsupported rim. Sample
    // the moving release labels, independent of crest or camera speed.
    // This maps strain to a visual aerated fraction, not missing mass.
    float tension=smoothstep(.04,.72,vThin);
    float strip=1.-smoothstep(.0,.28+1.15*tension,edge);
    float filigree=.24*ribbons.g+.23*spray.x+.10*pool.g+.10*spray.b+.33*tuft.g;
    float froth=smoothstep(.41,.68,filigree+.12*strip+.16*(tuft.g-.5));
    float fray=tension*(.20+.80*strip)*froth;
    vec3 litEdge=mistLight(mix(vec3(.26,.55,.64),vec3(.99,1.,1.),sat(.09+.46*outer+.32*sunlit+.56*film)));
    hollow+=lightTint()*direct*vec3(.022,.11,.105)*tension*(.28+.63*strip+.4*film);
    hollow=mix(hollow,litEdge,sat(fray*(.25+.52*rollNoise+.16*film)));
    // The projected face has a continuous water core. At full
    // extension the outer boundary aerates, especially where the
    // thin returning sheet squeezes into the splash-up. Break the
    // highlights along material labels rather than vertical columns.
    float strained=outer*tension*smoothstep(.22,1.,fallTime);
    float foamPrint=smoothstep(.40,.74,.47*filigree+.27*lather+.26*rollNoise
                        +.21*(ribbons.r-.47)+.13*(spray.g-.5));
    float waterline=smoothstep(0.,.24,fallTime)*(1.-smoothstep(0.,.33,height));
    float airPath=strained*(.19+.34*foamPrint)+waterline*(.21+.26*foamPrint);
    vec3 bloom=mix(vec3(.031,.256,.293),vec3(.81,.96,.94),.31+.39*foamPrint+.25*sunlit);
    hollow=mix(hollow,mistLight(bloom),sat(airPath*(.24+.97*foamPrint)));
    float scum=windFoam*(bubbly+.30*smoothstep(.58,.77,lather+.34*(rollNoise-.51)));
    body=mix(hollow,mistLight(spume),sat(scum));
  }
  float wetCap=vCap.x*smoothstep(.012,.36,depth);
  water=mix(water,body,wetCap*(1.-coastMix.x*(.94-.94*depth)));
}
`;
