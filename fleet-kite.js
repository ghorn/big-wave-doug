// Decorative wind-window geometry. Axes in kite space are span, chord,
// and radial (positive away from the bar). Dimensions are metres.
import * as T from './vendor/three.module.min.js';

const {PI,sin,cos,sqrt}=Math;
const rad=PI/180;
const cloths=[
  [0xf361a1,0x832369,0xffafcf],
  [0xf9dc47,0xac5e23,0xffee99],
  [0x37d0c5,0x17677e,0xa8f5df],
  [0xe879ba,0x7d4178,0xffc6d4],
];
const point=(style,u,v)=>{
  const a=u*1.16,tip=u*u;
  return new T.Vector3(
    (3.13+.18*style)*sin(a),
    (.70-2.18*v)*(1-.77*tip*tip)-1.26*tip,
    -(2.68+.17*style)*(1-cos(a))+.29*sin(PI*v)*(1-tip),
  );
};

export function fleetKiteModel(style){
  const [cloth,trim,light]=cloths[style];
  const vertices=[],colors=[],color=new T.Color();
  const triangle=(a,b,c,ink)=>{
    color.setHex(ink);
    for(const p of [a,b,c]){vertices.push(p.x,p.y,p.z);colors.push(color.r,color.g,color.b)}
  };
  for(let i=0;i<18;i++){
    const u=i/9-1,next=(i+1)/9-1;
    const tip=i<2||i>=16;
    for(const [v,w,ink] of [[0,.12,trim],[.12,.74,tip?trim:cloth],[.74,1,i===3||i===14?light:cloth]]){
      const a=point(style,u,v),b=point(style,next,v),c=point(style,next,w),d=point(style,u,w);
      triangle(a,b,c,ink);triangle(a,c,d,ink);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.computeBoundingSphere();
  return {geometry,tips:[point(style,-1,.14),point(style,1,.14)]};
}

export function createFleetKite(scene){
  const canopy=new T.Mesh(undefined,new T.MeshBasicMaterial({
    side:T.DoubleSide,vertexColors:true,transparent:true,depthWrite:false,forceSinglePass:true,
  }));
  canopy.name='Traffic kite canopy';
  canopy.renderOrder=1;
  const lineGeometry=new T.BufferGeometry();
  const lines=new T.BufferAttribute(new Float32Array(12),3).setUsage(T.DynamicDrawUsage);
  lineGeometry.setAttribute('position',lines);
  const strings=new T.LineSegments(lineGeometry,new T.LineBasicMaterial({
    color:0x253740,transparent:true,depthWrite:false,
  }));
  strings.name='Traffic kite lines';
  strings.renderOrder=1;strings.frustumCulled=false;
  scene.add(canopy,strings);
  return {canopy,strings,lines,matrix:new T.Matrix4(),
    axis:new T.Vector3(),level:new T.Vector3(),up:new T.Vector3(),span:new T.Vector3(),chord:new T.Vector3(),radial:new T.Vector3(),
    bar:new T.Vector3(),anchors:[new T.Vector3(),new T.Vector3()],ends:[new T.Vector3(),new T.Vector3()]};
}

export function placeFleetKite(rig,body,model,rider,wind,alpha,day){
  const {canopy,strings,lines,matrix,axis,level,up,span,chord,radial,bar,anchors,ends}=rig;
  const {style,phase,side}=rider,tack=-side;
  const elevation=(19+style*1.8+2.6*sin(phase*.54)+.75*sin(phase*1.48))*rad;
  const azimuth=tack*(30+style*1.9+3.3*sin(phase*.66))*rad;
  const roll=tack*(72+style*1.9+4.5*sin(phase*.77))*rad;
  const length=23+style*.9;
  const angle=wind+azimuth;
  axis.set(cos(elevation)*cos(angle),sin(elevation),cos(elevation)*sin(angle));
  level.set(axis.z,0,-axis.x).normalize();
  up.crossVectors(axis,level);
  span.copy(level).multiplyScalar(cos(roll)).addScaledVector(up,sin(roll));
  chord.copy(up).multiplyScalar(cos(roll)).addScaledVector(level,-sin(roll));
  // The kite carries angle of attack as well as roll. Tilt the chord
  // toward the bar so a crosswind viewer sees the filled canopy.
  const pitch=14*rad;
  radial.copy(axis).multiplyScalar(cos(pitch)).addScaledVector(chord,sin(pitch));
  chord.multiplyScalar(cos(pitch)).addScaledVector(axis,-sin(pitch));
  canopy.quaternion.setFromRotationMatrix(matrix.makeBasis(span,chord,radial));
  canopy.geometry=model.canopy.geometry;
  body.updateMatrix();
  anchors[0].copy(model.barEnds[0]).applyMatrix4(body.matrix);
  anchors[1].copy(model.barEnds[1]).applyMatrix4(body.matrix);
  // Match the kite's span orientation to the two ends of the bar.
  if(bar.subVectors(anchors[1],anchors[0]).dot(span)<0){
    bar.copy(anchors[0]);anchors[0].copy(anchors[1]);anchors[1].copy(bar);
  }
  bar.copy(anchors[0]).lerp(anchors[1],.5);
  let axial=0,offset2=0;
  for(let i=0;i<2;i++){
    ends[i].copy(model.canopy.tips[i]).applyQuaternion(canopy.quaternion).add(bar).sub(anchors[i]);
    axial+=.5*ends[i].dot(axis);
    offset2+=.5*ends[i].lengthSq();
  }
  // The centered bar and bridle follow the prescribed root-mean-square
  // flying-line length while the two individual endpoints remain attached.
  const radius=sqrt(length*length+axial*axial-offset2)-axial;
  canopy.position.copy(bar).addScaledVector(axis,radius);
  canopy.visible=strings.visible=true;
  canopy.material.color.setScalar(day===0?1:.87);
  canopy.material.opacity=alpha;
  strings.material.opacity=.30*alpha;
  for(let i=0;i<2;i++){
    ends[i].addScaledVector(axis,radius).add(anchors[i]);
    lines.setXYZ(i*2,anchors[i].x,anchors[i].y,anchors[i].z);
    lines.setXYZ(i*2+1,ends[i].x,ends[i].y,ends[i].z);
  }
  lines.needsUpdate=true;
}

export function hideFleetKite(rig){if(rig)rig.canopy.visible=rig.strings.visible=false}
