import {Vector3} from './vendor/three.module.min.js';

const radians=Math.PI/180;
const basePitch=24*radians;
const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
const fullTurn=2*Math.PI;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {() => boolean} enabled
 */
export function watchOrbit(canvas,enabled){
  const pointers=new Map(),pivot=new Vector3();
  let panX=0,panZ=0,zoom=1,yaw=0,pitch=0;
  let tap=null,lastTap=null,view=null;
  const horizontalSign=()=>canvas.style.transform==='scaleX(-1)'?-1:1;

  function cancel(){
    const ids=[...pointers.keys()];
    pointers.clear();
    tap=lastTap=null;
    for(const id of ids)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }

  function reset(){
    cancel();
    panX=panZ=yaw=pitch=0;
    zoom=1;
    view=null;
  }

  /**
   * @param {import('three').PerspectiveCamera} camera
   * @param {import('three').Vector3} target
   * @param {number} baseDistance
   * @param {number} defaultYaw
   */
  function apply(camera,target,baseDistance,defaultYaw){
    if(!enabled())return;
    if(camera.view?.enabled)camera.clearViewOffset();
    const bearing=defaultYaw+yaw,elevation=basePitch+pitch;
    const sy=Math.sin(bearing),cy=Math.cos(bearing);
    const sp=Math.sin(elevation),cp=Math.cos(elevation);
    const range=baseDistance/zoom;
    view={baseDistance,sy,cy,sp,cp,aspect:camera.aspect,
      tangent:Math.tan(.5*radians*camera.getEffectiveFOV())};
    pivot.copy(target);
    pivot.x+=panX;
    pivot.z+=panZ;
    camera.position.set(pivot.x+range*cp*sy,pivot.y+range*sp,pivot.z+range*cp*cy);
    camera.lookAt(pivot);
    camera.updateMatrixWorld();
  }

  function plane(x,y,rect,scale){
    const {sy,cy,sp,cp,aspect,tangent,baseDistance}=view;
    const across=(2*(x-rect.left)/rect.width-1)*tangent*aspect*horizontalSign();
    const up=(1-2*(y-rect.top)/rect.height)*tangent;
    // Keep near-horizon rays bounded. Visible foreground uses the exact
    // intersection of the camera ray with the horizontal target plane.
    const divisor=Math.max(.35*sp,sp-up*cp);
    const range=baseDistance/scale;
    const right=range*sp*across/divisor,radial=-range*up/divisor;
    return [right*cy+radial*sy,-right*sy+radial*cy];
  }

  function movePlane(x0,y0,x1,y1,ratio=1){
    const nextZoom=clamp(zoom*ratio,.30,5);
    if(view){
      const rect=canvas.getBoundingClientRect();
      if(rect.width>0&&rect.height>0){
        const before=plane(x0,y0,rect,zoom),after=plane(x1,y1,rect,nextZoom);
        panX+=before[0]-after[0];
        panZ+=before[1]-after[1];
      }
    }
    zoom=nextZoom;
  }

  canvas.addEventListener('pointerdown',e=>{
    if(!enabled()||pointers.has(e.pointerId)||pointers.size>=2)return;
    const touch=e.pointerType==='touch',right=e.pointerType==='mouse'&&e.button===2;
    if(e.button!==0&&!right)return;
    if(pointers.size&&(!touch||![...pointers.values()].every(p=>p.touch)))return;
    const id=e.pointerId,x=e.clientX,y=e.clientY;
    pointers.set(id,{x,y,right,touch});
    canvas.setPointerCapture(id);
    tap=pointers.size===1&&!right&&!e.shiftKey?{id,x,y,time:e.timeStamp,type:e.pointerType}:null;
    if(!tap)lastTap=null;
    e.preventDefault();
  });

  canvas.addEventListener('pointermove',e=>{
    if(!enabled()){
      if(pointers.size)cancel();
      return;
    }
    const old=pointers.get(e.pointerId);
    if(!old)return;
    const x=e.clientX,y=e.clientY,dx=x-old.x,dy=y-old.y;
    if(tap&&Math.hypot(x-tap.x,y-tap.y)>6)tap=lastTap=null;
    if(pointers.size===2){
      const [first,second]=pointers.values();
      const other=old===first?second:first;
      const previousSpan=Math.max(12,Math.hypot(old.x-other.x,old.y-other.y));
      const span=Math.max(12,Math.hypot(x-other.x,y-other.y));
      movePlane((old.x+other.x)/2,(old.y+other.y)/2,(x+other.x)/2,(y+other.y)/2,span/previousSpan);
    }else if(old.right||e.shiftKey){
      tap=lastTap=null;
      movePlane(old.x,old.y,x,y);
    }else{
      const rect=canvas.getBoundingClientRect();
      const unit=3/Math.max(1,Math.min(rect.width,rect.height));
      yaw=(yaw-dx*unit*horizontalSign())%fullTurn;
      pitch=clamp(pitch+dy*unit*.65,8*radians-basePitch,84*radians-basePitch);
    }
    old.x=x;
    old.y=y;
    e.preventDefault();
  });

  /** @param {PointerEvent} e */
  function finish(e){
    if(!pointers.delete(e.pointerId))return;
    const up=e.type==='pointerup';
    if(enabled()&&up&&tap?.id===e.pointerId&&e.timeStamp-tap.time<320&&
      Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=6){
      const elapsed=e.timeStamp-lastTap?.time;
      if(lastTap?.type===tap.type&&elapsed>=0&&elapsed<350&&
        Math.hypot(tap.x-lastTap.x,tap.y-lastTap.y)<28){
        if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
        reset();
        return;
      }
      lastTap={...tap,time:e.timeStamp};
    }else lastTap=null;
    tap=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  }

  const endingEvents=/** @type {const} */ (['pointerup','pointercancel','lostpointercapture']);
  for(const name of endingEvents)canvas.addEventListener(name,finish);

  canvas.addEventListener('wheel',e=>{
    if(!enabled())return;
    e.preventDefault();
    const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.getBoundingClientRect().height:1);
    const ratio=Math.exp(clamp(-pixels*(e.ctrlKey?.008:.002),-6,6));
    movePlane(e.clientX,e.clientY,e.clientX,e.clientY,ratio);
  },{passive:false});

  canvas.addEventListener('contextmenu',e=>{
    if(enabled())e.preventDefault();
  });

  return {apply,cancel,reset,state:()=>({panX,panZ,zoom,yaw,pitch,pointers:pointers.size})};
}
