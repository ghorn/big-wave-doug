// Visual parcels of entrained air, born with the same entry impulse as
// the aerial spray. A parcel represents a cluster, not a single giant
// bubble. Cluster entrainment, expansion and retention time are fits.
// The ~0.20 m/s slip is for a representative 1 mm radius air bubble.
import * as T from './vendor/three.module.min.js';
import {seededRandom} from './random.js';

const limit=28, bubbles=24, drift=.20, relax=.14;
export function entryAir(){
  const active=[],idle=[];
  let budget=0,seq=0;
  function emit(p,n,water,u,impulse,radius){
    const inward=Math.max(0,-u.dot(n));
    if(!(inward>0&&impulse>0))return;
    budget+=impulse*inward/(inward+1.3)/7;
    const count=Math.min(3,Math.floor(budget),limit-active.length);
    budget%=1;
    for(let i=0;i<count;i++){
      const a=idle.pop()??{p:new T.Vector3(),slip:new T.Vector3(),flow:new T.Vector3()};
      a.seed=seq++;
      a.age=0;
      a.radius=radius*(.7+.2*i);
      a.p.copy(p).addScaledVector(n,-a.radius);
      a.flow.copy(water);
      a.slip.copy(u).multiplyScalar(.22+.075*i);
      a.sampleIn=1/30;
      a.depth=a.radius;
      active.push(a);
    }
  }
  function step(dt,water,floor){
    // Tracking the same column for small groups at 30 Hz bounds the
    // extra wash queries. Integrate the dissolving entry slip exactly.
    const decay=Math.exp(-dt/relax);
    for(let j=active.length-1;j>=0;j--){
      const a=active[j];
      a.age+=dt;
      a.p.addScaledVector(a.flow,dt).addScaledVector(a.slip,relax*(1-decay));
      a.p.y+=drift*dt;
      a.slip.multiplyScalar(decay);
      a.sampleIn-=dt;
      if(a.sampleIn>1e-8)continue;
      a.sampleIn+=1/30;
      const w=water(a.p);
      a.depth=w.depth;
      a.flow.copy(w.velocity);
      // Air escapes across the free boundary. Stop parcels at rock.
      if(a.age>=3||a.depth<=0||a.p.y<=floor(a.p.x,a.p.z)){
        active[j]=active[active.length-1];active.pop();idle.push(a);
      }
    }
  }
  return {active,emit,step};
}

export function bubbleCloud(scene,air){
  const g=new T.BufferGeometry(),positions=new T.BufferAttribute(new Float32Array(limit*bubbles*3),3);
  const optics=new T.BufferAttribute(new Float32Array(limit*bubbles*2),2);
  g.setAttribute('position',positions.setUsage(T.DynamicDrawUsage));
  g.setAttribute('lens',optics.setUsage(T.DynamicDrawUsage));
  const random=seededRandom(875);
  const samples=Array.from({length:limit*bubbles},()=>{
    const t=2*Math.PI*random(),y=2*random()-1,r=Math.sqrt(1-y*y);
    return {x:Math.cos(t)*r,y,z:Math.sin(t)*r,scale:Math.cbrt(random()),size:.009+.024*random()**3};
  });
  const px={value:1},view=new T.Vector2();
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{px},
    vertexShader:`
      uniform float px;
      attribute vec2 lens;
      varying float strength;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        float d=-eye.z;
        float width=lens.x*px*.5*projectionMatrix[1][1]/max(.2,d);
        strength=lens.y*min(1.,width*width)*smoothstep(.28,1.,d)*exp(-.088*d);
        gl_PointSize=clamp(width,1.,30.);
      }`,
    fragmentShader:`
      varying float strength;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=dot(p,p);
        if(r>1.) discard;
        float rim=smoothstep(.24,.84,r);
        float sun=1.-smoothstep(.04,.50,length(p+vec2(.34,.45)));
        gl_FragColor=vec4(vec3(.61,.85,.93)+.41*sun,
          strength*(.20+.57*rim+.78*sun)*(1.-smoothstep(.75,1.,r)));
      }`
  });
  const pts=new T.Points(g,mat);
  pts.onBeforeRender=renderer=>{px.value=renderer.getDrawingBufferSize(view).y};
  pts.name='Entry air';pts.frustumCulled=false;pts.visible=false;scene.add(pts);
  function draw(shift){
    let i=0;
    for(const a of air.active){
      const breadth=Math.min(a.depth,a.radius+.25*Math.sqrt(a.age));
      const alpha=1.08*Math.min(1,a.depth/.1)*(1-a.age/3)**2;
      const start=(a.seed%limit)*bubbles;
      for(let j=0;j<bubbles;j++,i++){
        const v=samples[start+j],d=breadth*v.scale;
        positions.setXYZ(i,a.p.x-shift.x+d*v.x,a.p.y-shift.y+d*v.y,a.p.z-shift.z+d*v.z);
        optics.setXY(i,v.size,alpha);
      }
    }
    g.setDrawRange(0,i);pts.visible=i>0;
    if(i)positions.needsUpdate=optics.needsUpdate=true;
  }
  return {draw,hide(){pts.visible=false},clear(){pts.removeFromParent();mat.dispose();g.dispose()}};
}
