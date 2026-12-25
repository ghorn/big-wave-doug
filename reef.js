import {solar,daylight} from './daylight.js';
import {waterWindow,underwaterLight} from './water-window.js';
import {seededRandom} from './random.js';
import {beds,bedHeight,bedVertex,grid} from './bathymetry.js';
import {fishHabitat,createSchools,makeFish} from './fish.js';
import {foilFlow} from './conditions.js';
import {landAt} from './strait.js';
// The same continuous reef height field drives the solid mesh and contact solver.
export function makeReef(T) {
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0x086a82,.087);
  const light = new T.DirectionalLight(0xdefaff, 2.48);
  light.position.set(5,8,-2);
  const fill = new T.DirectionalLight(0x9deaf6, 1.2);
  fill.position.set(-4,1,5);
  scene.add(new T.HemisphereLight(0xa5edff,0x529fbd,1.65), light, fill);
  const rand=seededRandom(271828);
  const size=256;
  const texels=new Uint8Array(size*size*4);
  for(let i=0; i<texels.length; i++) texels[i] = 256*rand();
  const noise=new T.DataTexture(texels,size,size);
  noise.wrapS=noise.wrapT=T.RepeatWrapping;
  noise.minFilter=T.LinearMipmapLinearFilter;
  noise.magFilter=T.LinearFilter;
  noise.generateMipmaps=noise.needsUpdate=true;
  const canopy=waterWindow(T),sun=new T.Vector3(),key=new T.Vector3();
  function lightPath(flow,focus,shift,wave){
    canopy.update(flow,focus,shift);
    const hour=solar(wave,sun);
    uniforms.hour.value=hour;
    // Refract the key through a level patch for underwater illumination.
    key.copy(sun).multiplyScalar(1/1.333);
    key.y=Math.sqrt(1-key.x*key.x-key.z*key.z);
    light.position.copy(key);
    light.color.set(hour===1?0xffe2bd:hour===2?0xfbdcf9:0xdefaff);
    light.intensity=hour?1.87:2.67;
    scene.fog.density=site.haze*.50;
    scene.fog.color.setRGB(...site.mist,T.SRGBColorSpace);
  }
  const uniforms = { topField:{value:canopy.map},airField:{value:canopy.froth},topOrigin:{value:canopy.origin},
    airSun:{value:sun},wetSun:{value:key},hour:{value:0},tm:{value:0}, center:{value:new T.Vector3()}, grains:{value:noise},
    origin:{value:new T.Vector2()},sea:{value:new T.Vector3()},haze:{value:0},
    kind:{value:0},sediment:{value:0},surface:{value:0},burst:{value:0}, heightPx:{value:800} };
  const common = daylight + /* glsl */`
    uniform float tm,burst,kind,haze,surface;
    uniform vec2 origin;
    uniform vec3 sea;
    uniform vec3 center;
    uniform sampler2D grains;
    varying vec3 wp;
    ${underwaterLight}
    vec3 n(vec2 p){ return texture2D(grains,(p+.5)/256.).rgb; }
    float turbulence(vec2 p){
      vec3 a = n(p), b = n(p*2.04), c = n(p*4.17), d = n(p*8.58);
      return a.x*.5+b.y*.26+c.z*.15+d.y*.09;
    }
    // Shallow shafts share a vanishing point and move with the surface.
    float shafts(vec3 ray) {
      vec3 east=normalize(cross(wetSun,vec3(0.,0.,1.)));
      vec2 q=vec2(dot(ray,east),dot(ray,cross(wetSun,east)));
      float line = atan(q.x,-q.y+.00001)*58.;
      line+=1.42*n(vec2(3.*ray.y,3.*ray.x+tm*.25)).x;
      float f = n(vec2(line*.18,tm*.17)).r*.55+
        n(vec2(line*.82,tm*.27)).g*.28+n(vec2(line*2.93,tm*.55)).b*.17;
      return smoothstep(.28,.94,f)*(.31+smoothstep(-.6,.7,ray.y));
    }
    vec3 mist(vec3 d){
      vec3 water = mix(sea*vec3(.53,.28,.42),sea,
            smoothstep(-.27,.37,d.y));
      float glow = max(dot(d,wetSun),0.);
      water += vec3(.04,.27,.23)*pow(glow,6.);
      return water+vec3(.25,.61,.57)*.15*shafts(d);
    }
  `;
  const ceiling = new T.Mesh(new T.SphereGeometry(36,32,20), new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms,
    vertexShader:`varying vec3 wp;
      void main(){ wp=position+cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.); }`,
    fragmentShader:common + /* glsl */`
    void main(){
      vec3 d=normalize(wp-cameraPosition);
      vec3 col=mist(d);
      if(d.y>.018){
        float dy=max(.065,d.y);
        float t=max(.25,interfaceAt(cameraPosition.xz).x-cameraPosition.y)/dy;
        // One correction for a sloping surface. A steep lip can have
        // multiple hits, so fade to deep radiance toward grazing rays.
        vec4 front=interfaceAt(cameraPosition.xz+t*d.xz);
        t=clamp(t+(front.x-cameraPosition.y-t*d.y)/max(.45,dy-dot(front.yz,d.xz)),.18,32.);
        vec2 xz=cameraPosition.xz+t*d.xz;
        vec4 top=interfaceAt(xz);
        vec2 drift=vec2(.65,.19)*tm;
        vec2 swell=(xz+origin)*vec2(1.5,2.4)+drift;
        float a=turbulence(swell);
        vec3 b=n(swell*3.8-drift*1.7+a*3.);
        vec2 slope=top.yz+(b.rg-.5)*.32+(n(swell*1.3).gb-.5)*.18;
        vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
        float mu=clamp(dot(d,N),0.,1.);
        float exitCos=sqrt(max(0.,1.-indexWater*indexWater*(1.-mu*mu)));
        vec3 intoAir=indexWater*(d-N*mu)+exitCos*N;
        // The underside mirrors the water column at total internal reflection.
        vec3 back=reflect(d,N);
        vec3 reflection=mist(back)*(.98+.3*a);
        // Diffuse return from below, broken into patches at the rough
        // underside. Air scatters a broad lobe even outside the window.
        float gas=frothAt(xz);
        float patches=.64*a+.22*b.y+.14*n(1.6*swell+2.1*a).x;
        float silt=smoothstep(.30,.73,patches);
        float scatterLight=(.25+.95*silt)*(.48+.52*abs(back.y));
        vec3 scattered=sea*(.36+1.22*scatterLight);
        scattered+=vec3(.31,.44,.39)*smoothstep(.53,.75,patches)*(1.+gas);
        reflection+=scattered*.78;
        float windowLight=skyFraction(mu,exitCos)*exp(-1.34*top.w);
        vec3 daylightRay=airLight(intoAir,airSun);
        vec3 skin=mix(reflection,daylightRay,windowLight);
        vec3 foamLight=vec3(.46,.73,.73)*(.64+.82*silt);
        skin=mix(skin,foamLight,gas*(.53+.4*silt));
        float glint=smoothstep(.53,.84,.72*a+.28*b.b)*pow(max(0.,dot(d,wetSun)),9.);
        skin+=lightTint()*glint*.47*windowLight;
        vec3 gain=visibility(t)*smoothstep(.018,.36,d.y);
        col=mix(col,skin,gain);
      }
      gl_FragColor=vec4(col,1.);
    }`
  }));
  ceiling.frustumCulled=false;
  ceiling.renderOrder=-100;
  scene.add(ceiling);

  let site=beds.blacks,offsetX=0,offsetZ=0,cellX,cellZ,schools,fish;
  function locate(id,x,z){
    site=beds[id]||beds.blacks;
    offsetX=x;offsetZ=z;cellX=cellZ=undefined;schools=undefined;
    uniforms.kind.value=site.kind;
    uniforms.sea.value.fromArray(site.mist);
    uniforms.haze.value=site.haze;
    uniforms.sediment.value=site.sediment;
    uniforms.origin.value.set(x,z);
    return site;
  }
  locate('blacks',0,0);
  const floor=(x,z)=>bedHeight(site,x+offsetX,z+offsetZ);
  const groundVS = /* glsl */`
    varying vec3 wp, normalW, rockTint;
    attribute vec3 stone;
    void main(){
      wp=position;
      normalW=normal;
      rockTint=stone;
      gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
    }`;
  const groundFS = common + /* glsl */`
    varying vec3 normalW, rockTint;
    float ribbons(vec2 uv) {
      vec2 t=vec2(tm*.41,-tm*.33);
      vec2 a=n(uv*1.23+t).xy+n(-uv*1.39+t+5.).yx-1.;
      uv+=a*.44;
      float p=sin(uv.x*5.+sin(uv.y*3.4+tm*1.1))+
        sin(uv.y*5.3+sin(uv.x*4.4-tm*.76));
      float q=sin(uv.x*3.6+uv.y*3.7-tm*.78)+sin(uv.x*4.4-uv.y*3.5+tm);
      return pow(max(0.,1.-abs(p+.47*q)*.7),5.)+.65*pow(max(0.,1.-abs(q)*.73),7.);
    }
    void main(){
      vec3 v=wp-cameraPosition;
      float dist=length(v);
      vec3 ray=v/dist;
      vec2 pose=wp.xz+origin;
      vec2 uv=pose+wp.y*vec2(-.47,.55);
      vec3 grit=n(uv*65.);
      float r=turbulence(uv*3.);
      vec3 norm=normalize(normalW+.33*(grit-.5)+.36*(n(uv*7.)-.5));
      float ndl=max(0.,dot(norm,wetSun));
      float pool=smoothstep(.16,.76,turbulence(uv*.7+tm*.12));
      float caustic = ribbons(uv+tm*.19)*.9;
      vec3 rock;
      float ao=smoothstep(.46,1.,normalW.y)*.57+.43;
      float crevice=turbulence(pose*1.27);
      if(kind<.5){
        // Mobile ripples cross the long, shore-parallel sand ridges.
        float ridges=sin(12.*pose.y+.59*pose.x+.78*sin(1.23*pose.x)+1.15*r);
        float shell=smoothstep(.84,.97,grit.g)*smoothstep(.35,.64,r);
        rock=mix(vec3(.36,.265,.148),vec3(.98,.83,.58),.37+.25*r+.2*ridges);
        rock*=1.+.35*(grit.b-.5)+.42*shell;
      }else if(kind<1.5){
        // Bedding planes, dark rock fissures and olive encrusting algae.
        float strata=sin(dot(pose,vec2(3.4,1.4))+r*5.);
        rock=mix(vec3(.16,.146,.118),vec3(.55,.49,.32),.39+.18*strata+.3*r);
        rock=mix(rock,vec3(.185,.263,.111),smoothstep(.5,.72,crevice+.41*(grit.g-.5)));
      }else{
        // Pitted limestone and tessellated coral heads with crustose patches.
        vec2 q=pose*11.+(n(pose*5.).rg-.5)*.62;
        vec2 f=fract(q)-.5;
        float pit=smoothstep(.17,.29,length(f))*n(floor(q)).x;
        vec3 ridge=kind>2.5?vec3(.81,.61,.35):vec3(.48,.425,.36);
        rock=mix(vec3(.15,.105,.082),ridge,smoothstep(.12,.77,crevice+.55*(r-.42)));
        rock*=.67+.42*pit+.25*grit.b;
        rock=mix(rock,vec3(.63,.365,.4),smoothstep(.66,.83,r+.35*(grit.g-.5)));
        rock=mix(rock,vec3(.77,.68,.5),1.-smoothstep(.22,.36,crevice));
      }
      bool tips=rockTint.r>.001;
      if(tips){rock=rockTint;ao=.92;}
      vec4 top=interfaceAt(wp.xz);
      float waterDepth=max(0.,top.x-wp.y);
      vec4 above=interfaceAt(wp.xz+wetSun.xz*waterDepth/wetSun.y);
      vec3 beam=visibility(max(0.,above.x-wp.y+above.w)/wetSun.y);
      beam*=1.-.65*frothAt(wp.xz+wetSun.xz*waterDepth/wetSun.y);
      float cover=beam.g;
      float skylight=tint(vec3(1.),vec3(.64),vec3(.77)).r;
      vec3 col=rock*(.86+.28*grit.r)*vec3(.79,1.13,1.26)*
        (.33+.83*ndl)*ao*(.68+.55*pool)*(.45+.63*cover);
      col*=skylight*(.74+.32*beam);
      col+=vec3(.68,1.,.9)*ndl*pool*caustic*(.24+.53*ao)*beam*lightTint();
      if(tips)col+=rockTint*.27;
      vec2 offset=(wp.xz-center.xz)*vec2(.8,1.3);
      float shadow=exp(-dot(offset,offset)*2.)*exp(-.52*max(0.,center.y-wp.y));
      col*=1.-shadow*.8;
      vec3 atten=visibility(dist)*exp(-.0052*dist*dist)*(1.-smoothstep(9.,14.,dist));
      col=mix(mist(ray),col,atten);
      gl_FragColor=vec4(col,1.);
    }`;
  const groundMat=new T.ShaderMaterial({uniforms,vertexShader:groundVS,fragmentShader:groundFS});
  // A movable window over the same inertial grid, rebuilt only underwater.
  const width=40;
  const bed=new T.PlaneGeometry(width,width,width*grid,width*grid);
  bed.rotateX(-Math.PI/2);
  const pos=bed.getAttribute('position');
  bed.setAttribute('stone',new T.BufferAttribute(new Float32Array(pos.count*3),3));
  const bottom=new T.Mesh(bed,groundMat);
  bottom.frustumCulled=false;
  scene.add(bottom);
  let growth;
  // Scatter small details in deterministic 1 m squares. No coral on
  // Californian beach breaks, no tropical sea fans at wind-scoured Pipe.
  const branch=new T.CylinderGeometry(.59,1,2,5,1,false).toNonIndexed().attributes.position;
  const pebble=new T.IcosahedronGeometry(1,0).attributes.position;
  function scatter(x0,z0){
    if(growth){growth.geometry.dispose();growth.removeFromParent();growth=null}
    if(site.kind===0)return;
    const vertices=[],tints=[];
    function add(shape,x,y,z,w,h,d,a,b,c){
      for(let i=0;i<shape.count;i++){
        const t=shape.getY(i);
        vertices.push(x+shape.getX(i)*w+a*t,y+h*t,z+shape.getZ(i)*d+b*t);
        tints.push(c[0],c[1],c[2]);
      }
    }
    const kelp=site.kind===1,tropic=site.kind===3;
    const palette=kelp?[[.28,.33,.087],[.48,.31,.109],[.18,.224,.09]]:
      [[.68,.54,.32],[.68,.32,.29],[.56,.57,.335],[.72,.57,.4]];
    for(let ix=x0-14;ix<x0+14;ix++)for(let iz=z0-14;iz<z0+14;iz++){
      rand.reseed(Math.imul(ix,47821991)^Math.imul(iz,61543931));
      rand();rand();
      const x=ix+rand()-offsetX,z=iz+rand()-offsetZ;
      const h=floor(x,z);
      if(!tropic){
        // Chips of weathered rock or rubble, within the contact tolerance.
        for(let i=0;i<3;i++){
          const a=x+rand()*.3,b=z+rand()*.3,r=.035+rand()*.09;
          add(pebble,a,floor(a,b)-.02,b,r,.44*r,.66*r,.02,.01,[0,0,0]);
        }
      }
      if(rand()>(kelp?.175:tropic?.48:.056))continue;
      const col=palette[Math.floor(rand()*palette.length)];
      const r=(kelp?.21:.119)*(.42+rand()*.56);
      if(tropic)add(pebble,x,h,z,r,r*.37,r,0,0,col);
      for(let n=0;n<8;n++){
        const angle=n*2.4,dx=Math.cos(angle)*r*.55,dz=Math.sin(angle)*r*.55;
        const up=r*(.52+.45*rand());
        const y=floor(x+dx,z+dz);
        if(kelp){
          // Flattened blade with a folded tip.
          add(branch,x+dx,y+up*.38,z+dz,.023,up*.59,.007,.026+dx*.27,dz*.26,col);
          add(branch,x+dx*1.3+.07,y+up*1.08,z+dz*1.3,.016,up*.17,.009,.04,.02,col);
        }else{
          add(branch,x+dx,y+up*.34,z+dz,.019,up*.64,.017,dx*.64,dz*.65,col);
          add(branch,x+dx*1.45+.015,y+up*.82,z+dz*1.4,.013,up*.36,.014,.026,-.006,col);
        }
      }
    }
    const detail=new T.BufferGeometry();
    detail.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    detail.setAttribute('stone',new T.Float32BufferAttribute(tints,3));
    detail.computeVertexNormals();
    growth=new T.Mesh(detail,groundMat);
    growth.frustumCulled=false;
    scene.add(growth);
  }
  function windowAt(focus){
    const x=focus.x+offsetX,z=focus.z+offsetZ;
    if(cellX!==undefined&&Math.abs(x-cellX)<6&&Math.abs(z-cellZ)<6)return;
    cellX=Math.round(x);cellZ=Math.round(z);
    for(let j=0,i=0;j<=width*grid;j++)for(let k=0;k<=width*grid;k++,i++){
      const X=cellX-width*.5+k/grid,Z=cellZ-width*.5+j/grid;
      pos.setXYZ(i,X-offsetX,bedVertex(site,X,Z),Z-offsetZ);
    }
    pos.needsUpdate=true;
    bed.computeVertexNormals();
    scatter(cellX,cellZ);
  }

  const waterDust=new T.BufferGeometry();
  const count=3200, seeds=new Float32Array(count*3);
  for(let i=0;i<seeds.length;i++) seeds[i]=rand();
  waterDust.setAttribute('position',new T.BufferAttribute(seeds,3));
  const dust = new T.Points(waterDust,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader: /* glsl */`
      uniform float tm,burst,heightPx,sediment;
      uniform vec3 center;
      varying float alpha;
      void main(){
        vec3 p = position*vec3(19.,5.6,14.)-vec3(9.5,5.,9.);
        alpha=.16+position.x*.46;
        float size=.004+.014*position.z;
        if(position.z>.965){
          // Fine sediment stirred up on contact with the reef.
          float age=fract(position.x+tm*.44);
          float az=position.z*792.;
          float width=(.32+age*.83);
          p=center+vec3(cos(az)*width,age*.74-.24,sin(az)*width);
          size=.01+position.y*.31;
          alpha=burst*.23*sediment*(1.-age);
        }else{
          vec3 span=vec3(19.,5.6,14.);
          p=center+mod(p-center,span)-.5*span;
          p.x+=.23*sin(p.z+tm*.85);
          p.y+=.19*cos(p.x+tm*.65);
        }
        vec4 v=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(size*heightPx/max(.3,-v.z),1.,72.);
        alpha*=smoothstep(.45,2.,-v.z)*(1.-smoothstep(5.,13.,-v.z));
      }`,
    fragmentShader: /* glsl */`
      varying float alpha;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=length(p)*2.;
        float body=1.-smoothstep(0.,1.,r);
        gl_FragColor=vec4(.68,.95,1.,alpha*body);
      }`
  }));
  dust.frustumCulled=false;
  scene.add(dust);

  function update(t,focus,impact=0,level=0){
    windowAt(focus);
    uniforms.surface.value=level;
    uniforms.tm.value=t;
    uniforms.center.value.copy(focus);
    uniforms.burst.value=impact;
    uniforms.heightPx.value=window.innerHeight*Math.min(2,window.devicePixelRatio||1);
  }
  const eye=new T.Vector3(),rider=new T.Vector3(),sample=new T.Vector3(),drift=new T.Vector3();
  function updateFish(id,age,camera,focus,shift,flow,wave){
    if(!fishHabitat(id)){fish?.hide();return}
    eye.set(camera.position.x+offsetX,camera.position.y,camera.position.z+offsetZ);
    rider.set(focus.x+offsetX,focus.y,focus.z+offsetZ);
    // Wash samples use the original fall coordinates. The reef uses a
    // fixed chart offset and translates only the drawing origin in Z.
    const water=(x,y,z)=>flow(sample.set(x-offsetX,y,z-offsetZ+shift));
    const bed=(x,z)=>id==='crissy'&&landAt(x,z)?Infinity:floor(x-offsetX,z-offsetZ);
    const {depth,foam=0}=water(eye.x,eye.y,eye.z);
    if(depth<.16||eye.y<=bed(eye.x,eye.z)){fish?.hide();return}
    const current=(x,y,z)=>{
      const at=water(x,y,z);
      if(!wave.open)return at.velocity;
      foilFlow(x,z,wave.elapsed,wave.weather,Math.max(0,at.depth),drift.set(0,0,0));
      return drift.negate();
    };
    const visible=(schools??=createSchools(id)).advance(age,eye,rider,water,bed,current);
    (fish??=makeFish(T,scene)).draw(visible,eye,offsetX,offsetZ,age,foam,site);
  }
  return {scene,update,floor,locate,updateFish,lightPath};
}
