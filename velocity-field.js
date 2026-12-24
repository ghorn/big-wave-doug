// Shore-frame surface water velocity, in m/s. Draw positions are local to
// the camera's moving world, but neither the wave nor board speed is
// subtracted from the vectors. The canvas reflects right-hand breaks once.
import * as T from './vendor/three.module.min.js';
import {geometry,sheetVelocity,sampleWater} from './dynamics.js';
import {aeration} from './spill.js';
import {section} from './shape.js';
import {rearPoint,rearScale} from './rear.js';
import {extraRows} from './crest.js';

const capacity=384;
const {PI,round,min,sqrt}=Math;

export function velocityField(scene,sea){
  // One outlined, camera-facing arrow per sample in a single depth-tested draw.
  // Its long axis follows the full 3D velocity even on an overturning face.
  const arrows=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    side:T.DoubleSide,depthTest:true,depthWrite:true,
    vertexShader:`
      varying vec2 p;
      varying vec3 tint;
      void main(){
        p=uv;tint=instanceColor;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      varying vec3 tint;
      void main(){
        float y=abs(p.y-.5);
        float stem=min(.66-p.x,.145-y);
        float head=min(p.x-.59,1.22*(1.-p.x)-y);
        float d=min(p.x,max(stem,head));
        // Keep a visible core even on small phone screens.
        float key=clamp(.88*fwidth(d),.009,.075);
        if(d<0.)discard;
        gl_FragColor=vec4(mix(vec3(.002,.015,.033),tint,smoothstep(.7*key,1.35*key,d)),1.);
        #include <colorspace_fragment>
      }`
  }),capacity);
  arrows.name='Surface velocity';
  arrows.frustumCulled=false;arrows.visible=false;arrows.count=0;
  arrows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const cyan=new T.Color(0x54efff),yellow=new T.Color(0xffdc54),coral=new T.Color(0xff543c);
  arrows.setColorAt(0,cyan);
  arrows.instanceColor.setUsage(T.DynamicDrawUsage);
  scene.add(arrows);

  const V=T.Vector3,at=new V(),eye=new V(),side=new V(),axis=new V(),center=new V();
  const matrix=new T.Matrix4(),color=new T.Color(),clip=new T.Vector4();
  const projection=new T.Matrix4(),origin=new V(),focus=new V();
  let spacing,scale,range2;
  function visible(camera){
    eye.subVectors(camera.position,at);
    const d=eye.lengthSq();
    const radius2=at.distanceToSquared(origin);
    if(d<6||radius2<1.3||radius2>range2||arrows.count===capacity)return false;
    // Keep foreground probes off the rider and the middle of the board.
    const along=focus.dot(eye)/d;
    if(along>1&&focus.lengthSq()-along*along*d<1.25)return false;
    clip.set(at.x,at.y,at.z,1).applyMatrix4(projection);
    return Math.abs(clip.x)<clip.w*1.12&&Math.abs(clip.y)<clip.w*1.18;
  }
  function arrow(water,n){
    const speed=water.length();
    if(!(speed>.01&&Number.isFinite(speed))||n.dot(eye)<.055*eye.length())return;
    // Compress the range so slow tide and fast jets share a readable scale.
    const length=min(1.7,.18+.37*sqrt(speed))*scale,width=.22*length+min(.2*scale,.008*eye.length());
    axis.copy(water).multiplyScalar(length/speed);
    side.crossVectors(eye,axis).setLength(width);
    // Raise the glyph just clear of the drawn skin, including its tip
    // where the water is moving down through the current surface.
    center.copy(at).addScaledVector(n,.095+.5*Math.abs(axis.dot(n)));
    matrix.makeBasis(axis,side,n).setPosition(center);
    if(speed<6)color.lerpColors(cyan,yellow,speed/6);
    else color.lerpColors(yellow,coral,min(1,(speed-6)/6));
    arrows.setMatrixAt(arrows.count,matrix);
    arrows.setColorAt(arrows.count++,color);
  }
  function open(s,camera){
    const {position,elapsed:t,weather}=s;
    const x0=round(position.x/spacing),z0=round(position.z/spacing);
    for(let i=-8;i<=8;i++)for(let j=-8;j<=8;j++){
      const x=(x0+i)*spacing,z=(z0+j)*spacing;
      const f=geometry({x,a:-z/8,t,weather});
      at.set(x-position.x,f.p.y,z-position.z);
      if(visible(camera))arrow(f.water,f.n);
    }
  }

  const {position,field,jet}=sea.geometry.attributes;
  const stride=sea.geometry.parameters.widthSegments+1;
  const last=position.count/stride-1;
  const sample={},column={},prev=new V(),next=new V(),other=new V();
  function surf(s,camera){
    // Follow the actual mesh through vertical faces and under the lip.
    // field.x is the contact angle. A negative jet.x flags the rear
    // chart, with its moving trough coordinate stored in jet.y.
    const end=s.shoreward?last:last-extraRows;
    const t=s.t-1,x0=round(s.travel/spacing);
    Object.assign(sample,s);
    let col=0;
    for(let i=-8;i<=8;i++){
      const x=(x0+i)*spacing,local=x-s.travel;
      if(local<position.getX(0)||local>position.getX(stride-1))continue;
      while(col<stride-2&&position.getX(col+1)<local)col++;
      const u=(local-position.getX(col))/(position.getX(col+1)-position.getX(col));
      if(s.shoreward)section(local,s,true,false,column);
      let priorAngle=0,gap=0;
      for(let j=last;j>=0;j--){
        const k=j*stride+col;
        const back=!s.shoreward&&jet.getX(k)<0;
        if(j>end&&!back)continue; // the rounded cosmetic shell
        const angle=back?PI-(jet.getY(k)*(1-u)+jet.getY(k+1)*u)/rearScale:
          field.getX(k)*(1-u)+field.getX(k+1)*u;
        next.fromBufferAttribute(position,k).lerp(other.fromBufferAttribute(position,k+1),u);
        if(j===last||j===end){
          gap=j===last?spacing:0;
        }else{
          const ds=next.distanceTo(prev);
          while(gap<ds){
            const v=gap/ds;
            gap+=spacing;
            at.lerpVectors(prev,next,v);
            if(!visible(camera))continue;
            const a=priorAngle+(angle-priorAngle)*v;
            const q={x,t,a},point=back?rearPoint:undefined;
            const f=geometry(q,point);
            f.T=sheetVelocity(q,point);
            sample.backside=back;
            // A fixed probe has no rider-specific foam history. Use local
            // aeration at Nazaré, the only break where foam adds velocity.
            if(s.shoreward)sample.foam=aeration(column,a,s.t);
            const b=sampleWater(sample,q,f);
            if(b.contact>0)arrow(b.water,f.n);
          }
          gap-=ds;
        }
        prev.copy(next);priorAngle=angle;
      }
    }
  }

  function update(s,camera,p){
    origin.copy(p);
    focus.subVectors(camera.position,origin);
    // A much larger patch is visible from the long Nazaré shore lens.
    const extent=camera.position.distanceTo(origin)/camera.projectionMatrix.elements[5];
    scale=extent>22?2.5:1;
    spacing=2.5*scale;
    range2=(8*spacing)**2;
    arrows.count=0;
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(s.open)open(s,camera);
    else surf(s,camera);
    arrows.instanceMatrix.needsUpdate=arrows.instanceColor.needsUpdate=true;
    arrows.visible=arrows.count>0;
  }
  return {update,hide(){arrows.visible=false}};
}
