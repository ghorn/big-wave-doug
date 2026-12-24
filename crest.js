// Nose, outer skin and rounded back rows from native/src/sea.rs.
export const extraRows=6+20+35;

// Both sides of the plunging jet share the same Lagrangian label.
// Free fall stretches the parcels and the bubbles born inside them.
// Use a metric coordinate along the crown outside the overturning part.
export const crestShading=/* glsl */`
if(vCap.x>0. && depth>.002) {
  float thick=surf.y>.5 ? .22+.57*smoothstep(0.,3.,edge):max(0.,vCap.y);
  float fallTime=vJet.x;
  float plunging=smoothstep(.01,.64,fallTime);
  float rushing=fallTime*6.7+min(a-3.14159,0.)*5.5;
  vec2 fall=vec2(x,rushing-6.7*time);
  fall.y+=mix(0.,-thick*1.4,vJet.y*(1.-plunging));
  if(surf.y>.5)fall.y=.78*z-.83*vPos.y-3.45*time;
  vec3 pool=texture2D(uNoise,fall*vec2(.012,.019)+.006*drift).rgb;
  vec2 winding=fall+vec2(.66,.88)*(pool.gr-.5)+.24*drift;
  vec3 ribbons=texture2D(uNoise,winding*vec2(.049,.021)).rgb;
  vec2 curlUV=winding+.24*(ribbons.rg-.5);
  vec3 silkJet=texture2D(uNoise,curlUV*vec2(.188,.024)).rgb;
  vec3 spray=texture2D(uNoise,curlUV*vec2(.226,.149)+.011*silkJet.gb).rgb;
  vec3 beads=texture2D(uNoise,curlUV*vec2(.482,.36)+.035*spray.gr).rgb;
  float tear=1.-smoothstep(.06,1.8,edge);
  float down=smoothstep(.26,1.4,fallTime);
  float brine=.31*pool.r+.25*ribbons.g+.20*silkJet.g+.15*spray.r+.09*beads.b;
  // Only the free, thin lower edge disintegrates. Its holes and striae
  // travel with the jet in metres, independently of screen resolution.
  float fingers=.56*silkJet.g+.31*ribbons.b+.13*spray.x;
  if(fallTime>.09 && edge<.83 && edge<(.56-fingers)*2.23*(1.-smoothstep(.55,1.4,thick)))discard;
  vec2 bump=.13*(ribbons.gr-.5)+vec2(.21,.063)*(silkJet.gb-.5)+.074*(beads.rb-.5);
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
  float air=sat(.16*veil+.72*foamJet+(.25*laceJet+.14*beads.g)*veil+.14*tear+.11*down);
  float scatter=sat(.19+.33*key+.19*normal.y+.13*facingSun+.26*brine+.12*rim+.12*outer);
  vec3 shadow=mix(vec3(.095,.39,.446),vec3(.215,.345,.362),cold);
  vec3 spume=mix(shadow,vec3(1.,.997,.978),scatter);
  spume+=.18*(spray.y-.5)+.21*(beads.r-.5)+.09*(silkJet.g-.5);
  float streakLight=smoothstep(.26,.84,.54*silkJet.r+.28*spray.g+.18*beads.g);
  body+=vec3(.047,.106,.101)*streakLight;
  body=mix(body,mistLight(spume),air);
  float wetCap=vCap.x*smoothstep(.016,.46,depth);
  water=mix(water,body,wetCap*(1.-coastMix.x*(.94-.94*depth)));
}
`;
