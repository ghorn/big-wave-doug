import {seededRandom} from './random.js';
import {smoothstep as smooth} from './math.js';

// Generic coastal shoals. Counts, depth preferences and colors are
// illustrative habitat choices, not an inventory of species at these spots.
const habitats={
  blacks:{seed:319,count:7,depth:2.0,chance:.68},
  swamis:{seed:741,count:7,depth:2.4,chance:.72},
  pipeline:{seed:453,count:7,depth:2.0,chance:.70},
  teahupoo:{seed:557,count:7,depth:2.1,chance:.66},
  hookipa:{seed:913,count:8,depth:2.7,chance:.76},
  crissy:{seed:183,count:8,depth:3.1,chance:.64},
  third:{seed:617,count:8,depth:2.3,chance:.72}
};
const {sin,cos,atan2,hypot,floor,max,imul,PI,exp}=Math;
const cell=8,count=16,step=.1,viewRadius=12,bodyClear=.38;

export const fishHabitat=id=>habitats[id]??null;
const squared=(x,z)=>x*x+z*z;
const distance=(x,z,p)=>hypot(x-p.x,z-p.z);

function makeSchool(habitat,cx,cz){
  const random=seededRandom(imul(cx,737527)^imul(cz,310399)^habitat.seed);
  const chance=random(),x=(cx+.18+.64*random())*cell,z=(cz+.18+.64*random())*cell;
  if(chance>habitat.chance)return null;
  const phase=2*PI*random(),heading=phase;
  const fish=Array.from({length:habitat.count},(_,i)=>{
    const row=i%3,left=floor(i/3),along=.48*(row-1)+.09*(random()-.5),cross=.54*(left-1)+.15*(random()-.5);
    return {x:x+along*cos(heading)-cross*sin(heading),y:0,
      z:z+along*sin(heading)+cross*cos(heading),u:cos(heading)*.55,v:sin(heading)*.55,
      yaw:heading,tail:2*PI*random(),length:.21+.13*random(),tone:.85+.20*random(),valid:false};
  });
  return {cx,cz,x,z,phase,fish};
}

// All school coordinates are fixed to the world chart, independent of
// the camera and floating origin. Sample water and floor only underwater.
export function createSchools(id){
  const habitat=fishHabitat(id);
  const schools=[];
  let cx,cz,last,scan;
  function place(tick,eye,water,bed){
    const nextX=floor(eye.x/cell),nextZ=floor(eye.z/cell);
    if(nextX===cx&&nextZ===cz&&(schools.length||tick-scan<5))return;
    cx=nextX;cz=nextZ;scan=tick;
    for(let i=schools.length-1;i>=0;i--)
      if(distance(schools[i].x,schools[i].z,eye)>viewRadius+3)schools.splice(i,1);
    const choices=[];
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
      const x=cx+dx,z=cz+dz;
      if(schools.some(s=>s.cx===x&&s.cz===z))continue;
      const school=makeSchool(habitat,x,z);
      if(school&&distance(school.x,school.z,eye)<viewRadius)choices.push(school);
    }
    choices.sort((a,b)=>distance(a.x,a.z,eye)-distance(b.x,b.z,eye));
    for(const school of choices){
      if(schools.length===2)break;
      const floorY=bed(school.x,school.z);
      if(!Number.isFinite(floorY))continue;
      const y=max(floorY+.75,-habitat.depth);
      const {depth,foam=0}=water(school.x,y,school.z);
      if(depth<.65||foam>.64)continue;
      for(const f of school.fish)f.y=y+.14*sin(f.tail);
      schools.push(school);
      school.born=tick*step;
      keepWet(school,water,bed);
    }
  }

  function keepWet(school,water,bed){
    for(const f of school.fish){
      const lower=bed(f.x,f.z)+bodyClear;
      if(!Number.isFinite(lower)){f.valid=false;f.foam=1;continue}
      f.y=max(f.y,lower);
      let w=water(f.x,f.y,f.z);
      if(w.depth<bodyClear&&f.y>lower){
        f.y=max(lower,f.y-(bodyClear-w.depth+.04));
        w=water(f.x,f.y,f.z);
      }
      f.valid=w.depth>=bodyClear-.05;
      f.foam=w.foam??0;
    }
  }

  function move(time,school,rider,water,bed,current){
    const {fish,x,z,phase}=school;
    let X=0,Z=0,Y=0,U=0,W=0;
    for(const f of fish){X+=f.x;Z+=f.z;Y+=f.y;U+=f.u;W+=f.v}
    const n=fish.length;
    X/=n;Z/=n;Y/=n;U/=n;W/=n;
    const flow=current(X,Y,Z);
    // Respond to the resolved current with a bounded fraction, since a
    // shoal can hold its ground but should be carried by a stronger tide.
    const driftScale=.52/max(1,hypot(flow.x,flow.z)/1.65);
    const driftX=flow.x*driftScale,driftZ=flow.z*driftScale;
    const a=phase+.20*time;
    const goalX=x+1.65*cos(a),goalZ=z+1.65*sin(a);
    const dx=goalX-X,dz=goalZ-Z,bias=.78/max(.7,hypot(dx,dz));
    const swimX=dx*bias-.36*sin(a),swimZ=dz*bias+.36*cos(a);

    // Use the previous positions for every fish. This avoids an update
    // order bias as a shoal turns or separates around the same obstacle.
    for(const f of fish){
      let u=swimX+.62*(X-f.x)+.55*(U-f.u);
      let v=swimZ+.62*(Z-f.z)+.55*(W-f.v);
      for(const other of fish){
        const dx=f.x-other.x,dz=f.z-other.z,d=hypot(dx,dz);
        if(d>1e-6&&d<.39){
          const push=(.39-d)*3.8/d;
          u+=dx*push;v+=dz*push;
        }
      }
      const ax=f.x-rider.x,az=f.z-rider.z;
      const d=Math.sqrt(squared(ax,az)+(f.y-rider.y)**2);
      if(d<1.85&&d>1e-6){
        const evade=(1.85-d)*1.65/d;
        u+=ax*evade;v+=az*evade;
      }
      const speed=hypot(u,v),gain=1.22/max(1.22,speed);
      f.nextU=u*gain;f.nextV=v*gain;
    }
    const mix=1-exp(-4*step);
    for(const f of fish){
      f.oldX=f.x;f.oldZ=f.z;f.oldY=f.y;f.oldYaw=f.yaw;
      f.u+=(f.nextU-f.u)*mix;f.v+=(f.nextV-f.v)*mix;
      f.x+=(f.u+driftX)*step;f.z+=(f.v+driftZ)*step;
      f.y+=step*(.72*(Y-f.y)+.11*sin(time*1.4+f.tail)-.22*smooth(.38,.78,f.foam));
      if(hypot(f.u,f.v)>.09)f.yaw=atan2(f.v,f.u);
    }
    keepWet(school,water,bed);
  }

  function advance(time,eye,rider,water,bed,current){
    if(!habitat)return schools;
    const tick=floor((time+1e-7)/step);
    if(last===undefined||tick<last||tick-last>5){
      cx=cz=scan=undefined;
      schools.length=0;
      last=tick;
    }
    place(tick,eye,water,bed);
    // Cap catch-up during replay jumps and slow frames. The ambient
    // system never drives the game simulation or takes a long catch-up.
    for(let i=max(last,tick-3);i<tick;i++)for(const school of schools)
      move((i+1)*step,school,rider,water,bed,current);
    last=tick;
    return schools;
  }
  return {advance};
}

// One depth-tested batch. The mesh uses a fusiform body, dorsal
// fin and vertical forked tail rather than camera-facing diamonds.
function silhouette(){
  const v=[],ids=[];
  for(const [x,h,w] of [[.45,.018,.016],[.23,.16,.077],[-.13,.13,.057],[-.32,.044,.025]]){
    for(let i=0;i<6;i++){
      const a=i*PI/3;
      v.push(x,h*cos(a),w*sin(a));
    }
  }
  for(let j=0;j<3;j++)for(let i=0;i<6;i++){
    const a=j*6+i,b=j*6+(i+1)%6;
    ids.push(a,a+6,b,b,a+6,b+6);
  }
  const tri=(a,b,c)=>{const i=v.length/3;v.push(...a,...b,...c);ids.push(i,i+1,i+2)};
  tri([-.31,0,0],[-.54,.14,0],[-.48,0,0]);
  tri([-.31,0,0],[-.48,0,0],[-.55,-.13,0]);
  tri([.15,.125,0],[-.04,.23,0],[-.17,.115,0]);
  return {v,ids};
}

export function makeFish(T,scene){
  const {v,ids}=silhouette(),mesh=new T.InstancedBufferGeometry();
  mesh.setAttribute('position',new T.Float32BufferAttribute(v,3));mesh.setIndex(ids);
  const position=new T.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const motion=new T.InstancedBufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage);
  const light=new T.InstancedBufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  mesh.setAttribute('at',position);mesh.setAttribute('swim',motion);mesh.setAttribute('shade',light);
  mesh.instanceCount=0;
  const uniforms={tm:{value:0},mist:{value:new T.Vector3()},haze:{value:0}};
  const group=new T.Mesh(mesh,new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    vertexShader:`
      attribute vec3 at;
      attribute vec4 swim;
      attribute vec3 shade;
      uniform float tm;
      varying vec3 point;
      varying vec4 tint;
      void main(){
        vec3 p=position;
        float tail=smoothstep(.055,.53,-p.x);
        p.z+=.11*tail*sin(23.*tm-6.*p.x+swim.w);
        p*=swim.z;
        point=at+vec3(swim.x*p.x-swim.y*p.z,p.y,swim.y*p.x+swim.x*p.z);
        tint=vec4(clamp(position.y*2.3+.5,0.,1.),shade);
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:`
      uniform vec3 mist;
      uniform float haze;
      varying vec3 point;
      varying vec4 tint;
      void main(){
        vec3 ray=point-cameraPosition;
        float d=length(ray);
        float visible=smoothstep(.5,1.4,d)*(1.-smoothstep(8.,12.,d));
        float k=visible*exp(-haze*d-.004*d*d)*(1.-.66*tint.z)*tint.w;
        vec3 fish=mix(vec3(.16,.25,.24),vec3(.029,.064,.069),tint.x)*tint.y;
        gl_FragColor=vec4(mix(fish,mist,.32*smoothstep(3.,10.,d)),k);
      }`
  }));
  group.name='Underwater shoals';
  group.frustumCulled=false;group.visible=false;scene.add(group);
  return {
    hide(){group.visible=false},
    draw(schools,eye,ox,oz,time,water,site){
      let i=0;
      for(const {fish,born} of schools)for(const f of fish){
        if(!f.valid||i===count||distant(f,eye))continue;
        // Interpolate between two wet samples to avoid 10 Hz stutter.
        const a=f.oldX===undefined?1:(time/step+1e-6)%1,b=1-a;
        const heading=b*atan2(sin(f.oldYaw-f.yaw),cos(f.oldYaw-f.yaw))||0;
        position.setXYZ(i,(f.oldX??f.x)*b+a*f.x-ox,(f.oldY??f.y)*b+a*f.y,(f.oldZ??f.z)*b+a*f.z-oz);
        motion.setXYZW(i,cos(f.yaw+heading),sin(f.yaw+heading),f.length,f.tail);
        light.setXYZ(i++,f.tone,max(f.foam,water*.45),smooth(0,.34,time-born));
      }
      mesh.instanceCount=i;group.visible=i>0;
      if(!i)return;
      uniforms.tm.value=time;uniforms.haze.value=site.haze;
      uniforms.mist.value.fromArray(site.mist);
      position.needsUpdate=motion.needsUpdate=light.needsUpdate=true;
    }
  };
}

function distant(f,eye){
  const d=(f.x-eye.x)**2+(f.y-eye.y)**2+(f.z-eye.z)**2;
  return d>.995*viewRadius*viewRadius||d<.25;
}
