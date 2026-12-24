// PlaneGeometry keeps the original grid dimensions and attribute names.
// The round tip, outer shell and rear rows are built in native/src/sea.rs.
export const extraRows=6+20+35;

// Project the cap shading in metre-scale world coordinates. The stretched
// return rows on a shallow swell shouldn't stretch the bubbles with them.
export const crestShading=/* glsl */`
if(vCap.x>0.) {
  float thick=surf.y>.5 ? .22+.57*smoothstep(0.,3.,edge):max(0.,vCap.y);
  vec3 p=vec3(x,vPos.y+1.6*time,z-3.45*time);
  vec2 fall=vec2(p.x+.16*p.y,.78*p.z-.83*p.y);
  vec2 crosswind=vec2(.59*p.x+.73*p.y,.71*p.z+.21*p.y-.64*p.x);
  vec3 curl=texture2D(uNoise,fall*.034+.005*drift).rgb;
  vec2 twist=.032*(curl.rg-.5)+.026*drift;
  vec3 boiling=texture2D(uNoise,crosswind*.063+twist).rgb;
  vec2 curlUV=fall+.83*(curl.rg-.5)+.37*(boiling.gr-.5);
  vec3 rivulet=texture2D(uNoise,curlUV*vec2(.115,.033)).rgb;
  vec3 spray=texture2D(uNoise,curlUV*vec2(.203,.116)+.048*boiling.gb).rgb;
  vec3 beads=texture2D(uNoise,crosswind*.359+.091*spray.gr).rgb;
  vec2 bump=.26*(boiling.gr-.5)+.34*(rivulet.gb-.5)+.16*(beads.rb-.5);
  vec3 normal=normalize(vn+B*bump.x+T*bump.y);
  if(!gl_FrontFacing)normal=-normal;
  vec3 shine=reflect(-V,normal);
  float spec=max(0.,dot(shine,uSun));
  float rim=pow(1.-sat(dot(normal,V)),3.);
  float key=sat(dot(normal,uSun));
  float facets=.22*curl.g+.27*boiling.r+.18*spray.r+.33*rivulet.r;
  float through=exp(-thick*(.77+.92*(1.-facets)));
  float glass=sat(.18+facets*.83+.47*through+.14*normal.y-.31);
  vec3 body=mix(vec3(.008,.164,.28),vec3(.008,.77,.72),glass);
  body+=vec3(.12,.27,.195)*(through+.29*key)*(.38+.66*curl.r);
  body*=.62+.33*max(0.,normal.z)+.21*normal.y+.21*key+.35*facets;
  vec3 reflected=mix(vec3(.06,.34,.43),sky(shine),smoothstep(-.35,.21,shine.y));
  body=mix(body,reflected,(.09+.64*rim)*(.8+.2*normal.y));
  body+=vec3(.92,.84,.67)*(.26*pow(spec,14.)+.82*pow(spec,172.));
  // Aerated lenses break into bright beads at the leading edge.
  float tear=1.-smoothstep(.0,1.65,edge);
  float gas=.32*boiling.r+.18*rivulet.g+.18*spray.r+.17*beads.r+.15*curl.g;
  float curling=smoothstep(3.26,4.91,a);
  float churn=depth*curling;
  // Fresh air drawn down the outside of the plunging sheet stretches
  // into fingers and hangs in little pockets inside the barrel.
  float band=smoothstep(.27,.69,curl.g*.39+rivulet.r*.61);
  float cloud=smoothstep(.47,.73,gas+.12*tear+.09*eddy+.023*depth+.23*churn*band+.13*surf.y*depth);
  float lace=1.-smoothstep(.018,.089,abs(spray.r-.5)+.022*rivulet.g);
  float bubble=smoothstep(.53,.78,.54*spray.g+.46*beads.b);
  float frost=sat(.93*cloud+(.29*lace+.64*bubble)*(.18+.48*tear+.37*depth+.14*eddy));
  float scatter=sat(.15+.39*key+.29*normal.y+.32*facingSun+.42*facets+.27*beads.g+.14*rim);
  body*=1.-.26*churn*(1.-key)-.19*surf.y;
  vec3 spume=mix(vec3(.17,.46,.58),vec3(1.,1.,.96),scatter);
  spume+=.21*(spray.y-.5)+.18*(beads.r-.5);
  spume+=vec3(.17,.045,.015)*smoothstep(.1,.9,facingSun)*smoothstep(.2,.72,scatter);
  if(dot(coastMix,vec4(1.))>.5){
    float curtain=smoothstep(.08,.82,curling+tear*.43);
    vec3 frostColor=mix(vec3(.403,.511,.62),vec3(.99,1.,1.),scatter);
    float ribs=texture2D(uNoise,vec2(.162*x+.007*fall.y,.012*fall.y)+twist*.53).g;
    float air=dot(coastMix,vec4(.86,1.,.59,.54));
    spume=mix(spume,frostColor,.68*air);
    spume+=air*curtain*(.24*(ribs-.5)+.09*(rivulet.r-.5));
    frost=sat(frost+coastMix.y*(.39*depth+.31*curtain)*(.74+.47*ribs)
      +.22*coastMix.x*depth-.24*coastMix.w*(1.-curtain)*(1.-tear));
    body=mix(body,vec3(.122,.164,.19)+.25*(glass-.44),.89*coastMix.y);
    body=mix(body,vec3(.12,.269,.209)+vec3(.26,.38,.288)*through,.72*coastMix.z);
    body=mix(body,vec3(.063,.365,.389)+vec3(.36,.474,.419)*(through+.28*facets),.73*coastMix.w);
  }
  body=mix(body,spume,frost);
  water=mix(water,body,vCap.x*(1.-coastMix.x*(.94-.94*depth)));
}
`;
