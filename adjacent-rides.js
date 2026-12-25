import * as T from './vendor/three.module.min.js';
import {activeBreak} from './breaks.js';
import {clamp,smoothstep} from './math.js';
import {createDoug,tropicalSite,baySuit} from './surfer.js';


const recentDrops=14;
const sample=(a,b,w,j)=>a[j]+w*(b[j]-a[j]);

function makeTrail(scene,waterAt,pixels){
  const geometry=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array(3*recentDrops),3).setUsage(T.DynamicDrawUsage);
  const grains=new T.BufferAttribute(new Float32Array(2*recentDrops),2).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('grain',grains);
  const material=new T.ShaderMaterial({
    uniforms:{pixels:{value:1}},
    transparent:true,depthWrite:false,
    vertexShader:`attribute vec2 grain; uniform float pixels; varying float opacity;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(pixels*projectionMatrix[1][1]*grain.x/max(1.,gl_Position.w),1.,16.);
        opacity=grain.y;
      }`,
    fragmentShader:`varying float opacity; void main(){
      vec2 uv=gl_PointCoord-.5;
      gl_FragColor=vec4(.85,.95,.96,opacity*(1.-smoothstep(.02,.24,dot(uv,uv))));
    }`
  });
  const points=new T.Points(geometry,material);
  points.name='Adjacent surf trail';points.frustumCulled=false;
  scene.add(points);

  return {points,draw(frames,f,takeHz,x,z,wx,wz,fade){
    let count=0;
    for(let i=1;i<=recentDrops;i++){
      const age=i*.033,at=f-age*takeHz,k=Math.floor(at);
      if(k<1)break;
      const a=frames[k],b=frames[k+1],w=at-k;
      if(!a.at(-2)||!a.at(-1))continue;
      const dx=b[7]-a[7],dz=b[8]-a[8],length=Math.hypot(dx,dz);
      if(length<.085)continue;
      // Approximate the recent emitted path in the current chart, then
      // lock each visible fleck to the freshly built lower water surface.
      const side=(i%2?-1:1)*(.065+.28*age);
      const px=x+sample(a,b,w,7)-wx-side*dz/length;
      const pz=z+sample(a,b,w,8)-wz+side*dx/length;
      const py=waterAt(px,pz),boardY=sample(a,b,w,1);
      if(!Number.isFinite(py)||Math.abs(py-boardY)>.7)continue;
      positions.setXYZ(count,px,py+.032+.12*age,pz);
      grains.setXY(count++,.088+.34*age,fade*.42*(1-age/.51)*smoothstep(.085,.28,length));
    }
    geometry.setDrawRange(0,count);
    points.visible=count>0;
    if(count){
      material.uniforms.pixels.value=pixels();
      positions.needsUpdate=grains.needsUpdate=true;
    }
  }};
}

export function adjacentRides(scene,option,waterAt,pixels){
  let requested=false,requestedSet=false,standard,alternate,model,materials,tropical,rider,trail;
  const endRotation=new T.Quaternion(),balance=new T.Vector3();
  const axis=new T.Vector3(),offset=new T.Vector3();
  const settings={t:0,balance:null,riding:false};

  return function adjacent(s,p,camera){
    if(model)model.group.visible=false;
    if(trail)trail.points.visible=false;
    const enabled=option===null?s.neighbors===true:option!=='off';
    if(!enabled||s.open||s.title||s.stage==='preview'||s.tow||s.foil||s.launchMode!=='paddle')return;
    if(!requested){
      // Loading is opt-in and does not consume a simulation tick or RNG.
      requested=true;
      import('./adjacent-takes.js').then(data=>{standard=data}).catch(error=>console.warn('Adjacent surf tracks unavailable',error));
    }
    if(s.series&&!requestedSet){
      requestedSet=true;
      import('./second-takes.js').then(data=>{alternate=data}).catch(error=>console.warn('Second surf tracks unavailable',error));
    }
    // A later wave has a different paddler, equipment and measured take.
    // Each recording lives in its member's own wave/position coordinates.
    const second=s.series>0&&s.series%2===0;
    const tracks=second?alternate:standard,variant=second?0:2;
    if(!tracks)return;
    const site=activeBreak(),track=tracks.takes[site.id];
    if(!track||!s.position)return;

    // Site clock, independent of the player's starting lead or replay order.
    // Z already belongs to this clock's water mesh, including refraction.
    const phase=s.t-1,f=(phase+track.plan.lead)*tracks.takeHz;
    const last=track.frames.length-1;
    if(f<0||f>=last)return;
    const i=Math.floor(f),a=track.frames[i],b=track.frames[i+1],w=f-i;
    const m=j=>sample(a,b,w,j);
    const sx=m(7),sz=m(8),x=m(0)-s.travel,y=m(1),z=m(2);
    const gap=Math.hypot(sx-s.position.x,sz-s.position.z);
    let fade=smoothstep(0,.55,f/tracks.takeHz)*smoothstep(0,.75,(last-f)/tracks.takeHz)
      *smoothstep(18,22,sx)*smoothstep(9,10.8,gap);
    if(!fade)return;

    axis.subVectors(camera.position,p);
    offset.set(x-p.x,y-p.y,z-p.z);
    const length=axis.lengthSq();
    if(length>1e-6){
      const along=offset.dot(axis)/length;
      const ray=offset.addScaledVector(axis,-clamp(along)).length();
      fade*=smoothstep(2,3.5,ray);
    }
    if(fade<.015)return;

    const warm=tropicalSite(site),bay=baySuit(site);
    if(!model||tropical!==warm||model.group.userData.baySuit!==bay||variant!==rider){
      if(model){scene.remove(model.group);model.dispose()}
      tropical=warm;rider=variant;
      model=createDoug(T,variant,tropical,null,bay);
      model.group.name='Adjacent surfer';
      model.rig.submerged.visible=false;
      materials=new Set();
      model.group.traverse(o=>{
        o.castShadow=false;
        if(o instanceof T.Mesh&&o.material instanceof T.MeshStandardMaterial){
          o.material.alphaHash=true;
          materials.add(o.material);
        }
      });
      scene.add(model.group);
    }
    const {group}=model;
    for(const material of materials)material.opacity=fade;
    group.visible=true;
    group.position.set(x,y,z);
    group.quaternion.fromArray(a,3).slerp(endRotation.fromArray(b,3),w);
    group.scale.z=-site.hand;
    settings.t=phase+1;
    settings.balance=balance.set(m(9),m(10),m(11)).normalize();
    for(let j=0;j<tracks.takeKeys.length;j++)settings[tracks.takeKeys[j]]=m(j+12);
    if(settings['stand']===0)settings.balance=null;
    settings.riding=!!a.at(-1);
    model.update(settings);
    model.rig.leash.visible=false;
    if(waterAt&&settings.riding)(trail??=makeTrail(scene,waterAt,pixels)).draw(track.frames,f,tracks.takeHz,x,z,sx,sz,fade);
    group.userData.rider=variant;
    group.userData.takePhase=phase;
    group.userData.stand=settings['stand'];
    group.userData.fade=fade;
  };
}
