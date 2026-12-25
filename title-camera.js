// A spectator lens, isolated from the tracking filters on the playing camera.
import * as T from './vendor/three.module.min.js';
import {seaHeight} from './conditions.js';
const limit=T.MathUtils.clamp;
export function titleCamera(canvas,enabled,review=false){
  const launch=document.querySelector('.launch'),brand=document.querySelector('.brand');
  const nav=document.querySelector('nav'),keys=document.querySelector('.controls');
  let area,azimuth=0,elevation=0,zoom=1,panX=0,panY=0,lastAngle,lo=-Infinity,hi=Infinity;
  const pointers=new Map();
  let tap,lastTap;
  function cancel(){
    for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    pointers.clear();tap=lastTap=null;
  }
  function reset(){
    cancel();
    azimuth=elevation=panX=panY=0;zoom=1;lastAngle=undefined;area=null;
  }
  const invalidate=()=>{area=null};
  const layout=new ResizeObserver(invalidate);
  for(const el of [launch,brand,nav,keys])layout.observe(el);
  window.addEventListener('resize',()=>{cancel();invalidate()});
  function space(w,h){
    // Use real UI edges. The panel can be beside or underneath the rider,
    // and the browser's safe insets need not be symmetric.
    const menu=launch.getBoundingClientRect(),logo=brand.getBoundingClientRect();
    const buttons=nav.getBoundingClientRect(),controls=keys.getBoundingClientRect();
    const margin=limit(Math.min(w,h)*.038,10,30);
    const top=Math.max(logo.bottom,buttons.bottom)+margin;
    const left=Math.max(logo.left,margin);
    const bottom=Math.min(controls.height?controls.top-margin:h-margin,menu.bottom);
    const beside=menu.left-left>Math.min(180,.26*w)&&bottom>top+85;
    const right=beside?menu.left-margin:Math.min(w-margin,buttons.right);
    const floor=beside?bottom:menu.top-margin;
    return {x:(left+right)/2,y:(top+floor)/2,w:Math.max(32,right-left),h:Math.max(32,floor-top)};
  }
  // One pointer orbits. With two contacts measure the ratio of successive
  // spans and pan by the centroid displacement, even as fingers change.
  const scale=k=>{zoom=limit(zoom*k,.58,4)};
  canvas.addEventListener('pointerdown',e=>{
    if(!enabled()||e.button!==0||pointers.size>=2)return;
    const {pointerId:id,clientX:x,clientY:y}=e;
    canvas.setPointerCapture(id);
    pointers.set(id,{x,y});
    tap=pointers.size===1?{x,y,t:e.timeStamp}:null;
    if(!tap)lastTap=null;
  });
  canvas.addEventListener('pointermove',e=>{
    const old=pointers.get(e.pointerId);
    if(!old)return;
    const x=e.clientX,y=e.clientY,dx=x-old.x,dy=y-old.y;
    if(tap&&Math.hypot(x-tap.x,y-tap.y)>6)tap=lastTap=null;
    if(pointers.size===2||e.shiftKey){
      const [a,b]=pointers.values(),other=a===old?b:a;
      if(other){
        const span=(x,y)=>Math.max(12,Math.hypot(x-other.x,y-other.y));
        scale(span(x,y)/span(old.x,old.y));
      }
      panX+=dx/pointers.size;panY+=dy/pointers.size;
    }else{
      const unit=3/Math.min(innerWidth,innerHeight);
      azimuth=limit(azimuth-dx*unit*hand,lo,hi);
      elevation=limit(elevation+dy*unit*.6,-baseTilt+.025,1.22-baseTilt);
    }
    old.x=x;old.y=y;
  });
  function end(e){
    if(!pointers.delete(e.pointerId))return;
    if(e.type==='pointerup'&&tap&&e.timeStamp-tap.t<320){
      if(lastTap&&tap.t-lastTap.t<360&&Math.hypot(tap.x-lastTap.x,tap.y-lastTap.y)<28)reset();
      else lastTap=tap;
    }
    tap=null;
  }
  for(const name of ['pointerup','lostpointercapture','pointercancel'])canvas.addEventListener(name,end);
  canvas.addEventListener('wheel',e=>{
    if(!enabled())return;
    e.preventDefault();
    const px=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
    scale(Math.exp(-px*(e.ctrlKey?.009:.0019)));
  },{passive:false});

  const pivot=new T.Vector3(),box=new T.Box3(),part=new T.Box3();
  const vp=new T.Matrix4(),clip=new T.Matrix4();
  let hand=1,baseTilt=.15;
  // The replay has no title card to avoid. The user can inspect any side
  // of a wave, including the back, without changing the regular chase rig.
  function orbit(camera,focus,mirror){
    hand=mirror;
    const range=7/zoom;
    camera.clearViewOffset();
    camera.fov=56;
    camera.updateProjectionMatrix();
    pivot.copy(focus);
    camera.position.setFromSphericalCoords(range,Math.PI/2-baseTilt-elevation,.79+azimuth).add(pivot);
    camera.lookAt(pivot);
    const unit=range/Math.max(1,innerHeight);
    camera.translateX(-panX*hand*unit);
    camera.translateY(panY*unit-.062*range);
    camera.updateMatrixWorld();
  }
  function frame(camera,s,mode,dt,doug,wingSide){
    if(review){
      pivot.copy(doug.group.position);
      pivot.y+=s.stand?.69:.26;
      return orbit(camera,pivot,s.handedness);
    }
    const w=innerWidth,h=innerHeight;
    const safe=area??=space(w,h);
    const wide=mode===0;
    hand=s.handedness;
    let angle=mode===1?-.98:wide?.63:.90;
    if(s.open){
      const bearing=s.turn+3.5+(s.wing?wingSide??s.wingSide??1:1)*(mode===1?.29:wide?.56:1.3);
      angle=bearing-Math.PI/2;
      if(lastAngle!==undefined){
        const d=angle-lastAngle;
        angle=lastAngle+Math.atan2(Math.sin(d),Math.cos(d))*(1-Math.exp(-dt*3));
      }
      lastAngle=angle;
    }
    // A breaking face is opaque. Stay on the water side of the wall.
    lo=s.open?-Infinity:-1.38-angle;hi=s.open?Infinity:1.38-angle;
    azimuth=limit(azimuth,lo,hi);
    angle+=azimuth;
    baseTilt=wide?.32:s.open?.19:.155;
    const tilt=baseTilt+elevation,range=wide?(s.open?12:14+s.height*.53):s.open?6.3:mode===1?5:6.2;
    pivot.copy(doug.group.position);
    pivot.y+=s.stand?.67:.25;
    camera.position.setFromSphericalCoords(range,Math.PI/2-tilt,angle).add(pivot);
    if(s.open){
      // Keep a low orbit above the crossing swell, including after pinch.
      for(let i=2;i<=10;i++){
        const u=i/10;
        const level=seaHeight(s.position.x+camera.position.x*u,
          s.position.z+camera.position.z*u,s.elapsed,s.weather);
        camera.position.y=Math.max(camera.position.y,pivot.y+(level-pivot.y)/u+.26);
      }
    }
    camera.lookAt(pivot);
    camera.fov=wide?54:62;
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    // Project the visible board, body and rig into the unshifted view.
    // Object-space boxes bound every vertex, including through a turn.
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    box.makeEmpty();
    doug.group.updateMatrixWorld(true);
    doug.group.traverseVisible(o=>{
      if(!o.isMesh||o===doug.rig.submerged||o.material.visible===false)return;
      const g=o.geometry;
      if(!g.boundingBox)g.computeBoundingBox();
      clip.multiplyMatrices(vp,o.matrixWorld);
      box.union(part.copy(g.boundingBox).applyMatrix4(clip));
    });
    const {min,max}=box;
    const bw=(max.x-min.x)*w/2,bh=(max.y-min.y)*h/2;
    const fit=Math.min(safe.w/bw,safe.h/bh);
    const base=Math.min(1,.78*fit);
    zoom=Math.min(zoom,fit/base);
    const k=zoom*base;
    const mx=(safe.w-k*bw)/2,my=(safe.h-k*bh)/2;
    panX=limit(panX,-mx,mx);panY=limit(panY,-my,my);
    const x=safe.x+panX,y=safe.y+panY;
    // View offsets are pre-mirror pixels. Varying their window size gives
    // optical zoom without moving through the rider or changing gameplay FOV.
    camera.setViewOffset(w,h,w*(.5+.25*(max.x+min.x))-(w/2+hand*(x-w/2))/k,
      h*(.5-.25*(max.y+min.y))-y/k,w/k,h/k);
  }
  return {frame,cancel,reset,orbit};
}
