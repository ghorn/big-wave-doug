// Instantaneous fields in m/s. Water samples the moving boundary used
// by hull drag. Air is the prescribed true wind used by the hand wing,
// independent of the rider’s speed. Both use the same speed scale.
import * as T from './vendor/three.module.min.js';
import {geometry,sheetVelocity,sampleWater} from './dynamics.js';
import {airVelocity,knot} from './conditions.js';
import {hasLocalWind,localAir} from './local-wind.js';
import {aeration} from './spill.js';
import {section,smooth} from './shape.js';
import {rearPoint,rearScale} from './rear.js';
import {extraRows,rearRows} from './crest.js';
import {trough} from './sea.js';

const {PI,round,min,max,abs,sqrt}=Math;
const capacity=2048,V=T.Vector3;
const ramp=[0x83dcff,0x29f6ab,0xffde50,0xff9236,0xff5064].map(hex=>new T.Color(hex));
const speeds=[0,1.5,4,8,12];
function paint(color,speed){
  let i=0;
  while(i<3&&speed>speeds[i+1])i++;
  return color.lerpColors(ramp[i],ramp[i+1],min(1,(speed-speeds[i])/(speeds[i+1]-speeds[i])));
}
// Monotonic compressed scale in metres per glyph. Preserve contrast at
// low speeds without letting fast jets overlap the next grid station.
export const arrowLength=speed=>2.35*speed/(speed+4);
export function surfaceComponent(water,n,out){
  return out.copy(water).addScaledVector(n,-water.dot(n));
}
export function proximity(distance){return smooth((distance-.68)/2.25)}

export function velocityField(scene,sea,kind='water'){
  const wind=kind==='wind',current=kind==='current';
  // Interleave seeds when the player enables both fields. Chest height
  // is a plotting plane only. The weather model has no vertical shear.
  const offset=wind?.5:current?-.25:0,chest=wind?1.3:0,uniform=new V();
  // One transparent draw, with the same edge falloff for arrows and
  // ribbons. No depth writes or rider silhouettes cut out of the water.
  const plane=new T.PlaneGeometry();
  const fade=new T.InstancedBufferAttribute(new Float32Array(3*capacity),3);
  fade.setUsage(T.DynamicDrawUsage);
  plane.setAttribute('appearance',fade);
  const arrows=new T.InstancedMesh(plane,new T.ShaderMaterial({
    defines:wind?{TRUE_WIND:1}:current?{MEAN_CURRENT:1}:{},
    transparent:true,side:T.DoubleSide,depthTest:true,depthWrite:false,forceSinglePass:true,
    vertexShader:`
      attribute vec3 appearance;
      varying vec2 p;
      varying vec3 tint,style;
      void main(){
        p=uv;tint=instanceColor;style=appearance;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      varying vec3 tint,style;
      void main(){
        float y=abs(p.y-.5);
        float stem=min(.72-p.x,.087-y);
        float head=min(p.x-.64,.49-1.37*(p.x-.64)-y);
        float d=style.z>.5?.42-y:min(p.x,max(stem,head));
        #ifdef TRUE_WIND
          // Open chevron and interrupted stream ribbons distinguish
          // wind from filled water arrows without a second colour key.
          float cut=min(p.x-.635,.31-1.37*(p.x-.64)-y);
          if(style.z>.5)d=min(d,.36-abs(p.x-.5));
          else d=min(p.x,max(stem,min(head,-cut)));
        #elif defined(MEAN_CURRENT)
          // Double chevrons and dotted paths separate this steady
          // background term from wave orbital motion in the total flow.
          float chevron=abs(abs(p.y-.5)-1.25*(.98-p.x));
          float tail=abs(abs(p.y-.5)-1.25*(.55-p.x));
          if(style.z>.5)d=.46-length(vec2((p.x-.5)*3.,y));
          else d=min(.49-y,.14-min(chevron,tail));
        #endif
        float key=clamp(.60*fwidth(d),.005,.10);
        float alpha=mix(style.x,style.y,p.x)*smoothstep(-key,key,d);
        vec3 ink=mix(vec3(.005,.045,.071),tint,smoothstep(-.42*key,.85*key,d));
        gl_FragColor=vec4(ink,alpha);
        #include <colorspace_fragment>
      }`
  }),capacity);
  arrows.name=wind?'Wind velocity':current?'Prevailing current':'Surface velocity';
  arrows.frustumCulled=false;arrows.visible=false;arrows.count=0;
  arrows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  arrows.setColorAt(0,ramp[0]);
  arrows.instanceColor.setUsage(T.DynamicDrawUsage);
  scene.add(arrows);

  const at=new V(),eye=new V(),side=new V(),axis=new V(),center=new V(),tangent=new V();
  const matrix=new T.Matrix4(),color=new T.Color(),clip=new T.Vector4();
  const projection=new T.Matrix4(),origin=new V(),focus=new V();
  let spacing,scale,range,camera,state,lines,surfaceOnly,localWind;
  function visibility(p){
    eye.subVectors(camera.position,p);
    const d=eye.lengthSq(),radius=p.distanceTo(origin);
    if(d<=1||radius>=range)return 0;
    clip.set(p.x,p.y,p.z,1).applyMatrix4(projection);
    if(abs(clip.x)>clip.w*1.15||abs(clip.y)>clip.w*1.22)return 0;
    // Fade probes as the board approaches and as probes pass in front
    // of the rider. The same fade applies to each end of a line segment.
    const along=focus.dot(eye)/d;
    const ray=sqrt(max(0,focus.lengthSq()-along*along*d));
    const mask=1-smooth((along-.92)/.18)*(1-proximity(ray));
    return mask*proximity(radius)*smooth((range-radius)/(4*scale))*smooth((sqrt(d)-1)/2);
  }
  function submit(n,width,speed,start,end,segment){
    if(arrows.count>=capacity||max(start,end)<.003)return;
    side.crossVectors(eye,axis).setLength(width);
    matrix.makeBasis(axis,side,n).setPosition(center);
    arrows.setMatrixAt(arrows.count,matrix);
    arrows.setColorAt(arrows.count,paint(color,speed));
    fade.setXYZ(arrows.count++,start,end,+segment);
  }
  function opacity(visible,n,speed){
    // Keep air probes on the exposed top side of an overturning sheet.
    const facing=wind?smooth((n.y+.05)/.24):smooth((n.dot(eye)/eye.length()+.07)/.35);
    return visible*facing*smooth((speed-.01)/.13);
  }
  function glyph(water,n,alpha,speed){
    const length=arrowLength(speed)*scale*(lines?.58:1);
    const width=min(.32*length,.165*length+min(.11*scale,.005*eye.length()));
    axis.copy(water).multiplyScalar(length/speed);
    center.copy(at);
    if(!wind)center.addScaledVector(n,.063+.5*abs(axis.dot(n)));
    submit(n,width,speed,alpha,alpha,false);
  }

  const {position,field}=sea.geometry.attributes;
  const stride=sea.geometry.parameters.widthSegments+1;
  const last=position.count/stride-1,firstRear=last-rearRows+1;
  const sample={},column={},prev=new V(),next=new V(),other=new V();
  function probe(x,a,back){
    const s=state;
    if(s.open){
      const f=geometry({x,a,t:s.elapsed,weather:s.weather});
      if(localWind)localAir(s.weather,x,-8*a,s.elapsed,f.water);
      else if(wind||current)f.water=uniform;
      return f;
    }
    const q={x,a,t:s.t-1},point=back?rearPoint:undefined;
    const f=geometry(q,point);
    if(wind){f.water=uniform;return f}
    f.T=sheetVelocity(q,point);
    sample.backside=back;
    // A probe has no rider-specific history. Use the local aeration.
    if(s.shoreward)sample.foam=aeration(section(x-s.travel,s,true,false,column),a,s.t);
    const b=sampleWater(sample,q,f,undefined,true);
    if(!(b.contact>0))return;
    f.water=b.water;
    return f;
  }

  // Interpolate the draw mesh in X and the contact chart. The jet
  // doubles back, so a height-field lookup at (x,z) would jump sheets.
  const pa=new V(),pb=new V(),rearOrigin={};
  let rearZ;
  function meshAngle(k,u,back){
    if(back){
      // The rear profile label is used for shading. The physics chart
      // uses the displayed world Z, in the same frame as the rider.
      const z=position.getZ(k)*(1-u)+position.getZ(k+1)*u;
      return PI+(rearZ-z)/rearScale;
    }
    return field.getX(k)*(1-u)+field.getX(k+1)*u;
  }
  function skin(x,a,back,f){
    if(state.open){
      at.set(x-state.position.x,f.p.y,-8*a-state.position.z);
      return true;
    }
    const local=x-state.travel;
    let lo=0,hi=stride-1;
    if(local<position.getX(lo)||local>position.getX(hi))return false;
    while(hi-lo>1){
      const i=(lo+hi)>>1;
      if(position.getX(i)<local)lo=i;else hi=i;
    }
    const u=(local-position.getX(lo))/(position.getX(hi)-position.getX(lo));
    const angle=j=>meshAngle(j*stride+lo,u,back);
    const row=(j,out)=>out.fromBufferAttribute(position,j*stride+lo)
      .lerp(other.fromBufferAttribute(position,j*stride+hi),u);
    let l=back?firstRear:0,r=back||state.shoreward?last:last-extraRows;
    if(a<angle(l)||a>angle(r))return false;
    while(r-l>1){
      const m=(l+r)>>1;
      if(angle(m)<a)l=m;else r=m;
    }
    at.lerpVectors(row(l,pa),row(r,pb),(a-angle(l))/max(1e-8,angle(r)-angle(l)));
    return true;
  }

  // Instantaneous streamline of the tangent projection, integrated both
  // ways in the non-orthogonal surface coordinates. Freeze time, including
  // the wave phase. A full three-dimensional streamline would leave the
  // surface and require a subsurface velocity field the game doesn't have.
  // In Absolute mode the glyph and colour still include normal motion.
  const start=new V(),from=new V(),to=new V();
  function streamline(x0,a0,back,seed,initialAlpha){
    start.copy(at);
    for(const sign of [-1,1]){
      let f=seed,x=x0,a=a0,alpha=initialAlpha,oldX,oldA;
      from.copy(start);
      if(!wind)from.addScaledVector(f.n,.064);
      for(let i=0;i<6;i++){
        const step=.53*scale*sign;
        // Absolute air streamlines stay level even over steep water.
        // Their depth test hides any part that runs into the wave.
        if(wind&&!surfaceOnly){
          const v=localWind?localAir(state.weather,from.x+state.position.x,from.z+state.position.z,
            state.elapsed,tangent):uniform;
          const speed=v.length();
          if(localWind&&speed<.035)break;
          to.copy(from).addScaledVector(v,step/speed);
          const nextAlpha=visibility(to)*smooth((5-i)/3)*smooth((speed-.01)/.13);
          axis.subVectors(to,from);
          center.lerpVectors(from,to,.5);
          submit(f.n,.029*scale+min(.049*scale,.0026*eye.length()),speed,.61*alpha,.61*nextAlpha,true);
          from.copy(to);alpha=nextAlpha;
          continue;
        }
        const v=surfaceComponent(f.water,f.n,tangent),len=v.length();
        if(len<.035)break;
        // Solve dx X + da A = v / |v|. Second-order Adams-Bashforth
        // after the first step. Stop at stagnation, at a fold or off mesh.
        const daScale=f.A.length(),dxScale=f.X.dot(f.line);
        if(daScale<.08||dxScale<.05)break;
        const dx=v.dot(f.line)/(dxScale*len),da=(v.dot(f.up)/len-dx*f.X.dot(f.up))/daScale;
        x+=step*(i?1.5*dx-.5*oldX:dx);a+=step*(i?1.5*da-.5*oldA:da);
        oldX=dx;oldA=da;
        const g=probe(x,a,back);
        if(!g||g.n.dot(f.n)<.48||!skin(x,a,back,g))break;
        at.y+=chest;
        to.copy(at);
        if(!wind)to.addScaledVector(g.n,.064);
        axis.subVectors(to,from);
        if(axis.lengthSq()>1.8*step*step||sign*axis.dot(v)<0)break;
        const speed=surfaceOnly?surfaceComponent(g.water,g.n,tangent).length():g.water.length();
        const nextAlpha=opacity(visibility(at),g.n,speed)*smooth((5-i)/3);
        center.lerpVectors(from,to,.5);
        submit(g.n,.029*scale+min(.049*scale,.0026*eye.length()),speed,.61*alpha,.61*nextAlpha,true);
        from.copy(to);alpha=nextAlpha;f=g;
      }
    }
    at.copy(start);
  }
  function station(x,a,back,f,vis){
    if(!f)return;
    const vector=surfaceOnly?surfaceComponent(f.water,f.n,tangent):f.water;
    const speed=vector.length(),alpha=opacity(vis,f.n,speed);
    if(!(alpha>.002&&speed>.01&&Number.isFinite(speed)))return;
    glyph(vector,f.n,.76*alpha,speed);
    if(lines)streamline(x,a,back,f,alpha);
  }
  function open(s){
    const {position}=s;
    const x0=round(position.x/spacing),z0=round(position.z/spacing);
    const limit=lines?5:8;
    for(let i=-limit;i<=limit;i++)for(let j=-limit;j<=limit;j++){
      const x=(x0+i+offset)*spacing,z=(z0+j+offset)*spacing;
      const f=probe(x,-z/8,false);
      at.set(x-position.x,f.p.y+chest,z-position.z);
      const vis=visibility(at);
      if(vis)station(x,-z/8,false,f,vis);
    }
  }
  function surf(s){
    if(!s.shoreward){
      const r=section(0,s,false,true,rearOrigin);
      rearZ=r.rz+r.shift;
    }
    const end=s.shoreward?last:last-extraRows;
    const x0=round(s.travel/spacing),limit=lines?5:8;
    Object.assign(sample,s);
    let col=0;
    for(let i=-limit;i<=limit;i++){
      const x=(x0+i+offset)*spacing,local=x-s.travel;
      if(local<position.getX(0)||local>position.getX(stride-1))continue;
      while(col<stride-2&&position.getX(col+1)<local)col++;
      const u=(local-position.getX(col))/(position.getX(col+1)-position.getX(col));
      // Start at the trough in either direction so distant changes in
      // the length of the flats don't shift all the arrows on the face.
      // Walk the offshore shoulder independently from its own seam.
      function walk(first,stop,step,back){
        let priorAngle=0,gap=spacing*.5;
        for(let j=first;j!==stop;j+=step){
          const k=j*stride+col;
          const angle=meshAngle(k,u,back);
          next.fromBufferAttribute(position,k).lerp(other.fromBufferAttribute(position,k+1),u);
          if(j!==first){
            const ds=next.distanceTo(prev);
            while(gap<ds){
              const v=gap/ds;
              gap+=spacing;
              at.lerpVectors(prev,next,v);
              at.y+=chest;
              const vis=visibility(at);
              if(!vis)continue;
              const a=priorAngle+(angle-priorAngle)*v;
              station(x,a,back,probe(x,a,back),vis);
            }
            gap-=ds;
          }
          prev.copy(next);priorAngle=angle;
        }
      }
      walk(trough,-1,-1,false);
      walk(trough,end+1,1,false);
      if(!s.shoreward)walk(firstRear,last+1,1,true);
    }
  }

  function update(s,cam,p,options={}){
    state=s;camera=cam;lines=!!options.lines;surfaceOnly=!!options.surface||(!wind&&lines);
    localWind=wind&&s.open&&s.weather.wind>0&&hasLocalWind(s.weather);
    if(wind||current){
      // open_sample adds this signed background term in world X before
      // the orbital and spill terms. It is already included in Water.
      if(wind)airVelocity(s.weather,uniform);
      else uniform.set(s.open?s.weather.current*knot:0,0,0);
      if(uniform.lengthSq()<1e-8){arrows.count=0;arrows.visible=false;return}
    }
    origin.copy(p);
    focus.subVectors(camera.position,origin);
    const extent=camera.position.distanceTo(origin)/camera.projectionMatrix.elements[5];
    scale=extent>22?2.5:1;
    spacing=(lines?4:2.5)*scale;
    range=20*scale;
    arrows.count=0;
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(s.open)open(s);else surf(s);
    fade.needsUpdate=arrows.instanceMatrix.needsUpdate=arrows.instanceColor.needsUpdate=true;
    arrows.visible=arrows.count>0;
  }
  return {update,hide(){arrows.visible=false}};
}
