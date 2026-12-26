import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from '../vendor/three.module.min.js';
import {watchOrbit} from '../watch-orbit.js';

const rect={left:35,top:20,width:800,height:600};
class Canvas{
  listeners=new Map();
  captured=new Set();
  style={transform:''};
  addEventListener(name,listener){this.listeners.set(name,listener)}
  getBoundingClientRect(){return rect}
  setPointerCapture(id){this.captured.add(id)}
  hasPointerCapture(id){return this.captured.has(id)}
  releasePointerCapture(id){this.captured.delete(id)}
  send(type,fields={}){
    const event={type,pointerId:1,pointerType:'mouse',button:0,clientX:435,clientY:320,
      shiftKey:false,timeStamp:0,deltaMode:0,deltaY:0,defaultPrevented:false,
      preventDefault(){this.defaultPrevented=true},...fields};
    this.listeners.get(type)(event);
    return event;
  }
}
const degrees=Math.PI/180;
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} ≠ ${b}`);
const camera=new PerspectiveCamera(56,rect.width/rect.height,.1,200);
const target=new Vector3(3,4,5);
const canvas=new Canvas();
let enabled=true;
const orbit=watchOrbit(canvas,()=>enabled);
const draw=(yaw=0,distance=20,focus=target)=>orbit.apply(camera,focus,distance,yaw);
const initial={panX:0,panZ:0,zoom:1,yaw:0,pitch:0,pointers:0};
const touch=(id,x,y,timeStamp=0)=>({pointerId:id,pointerType:'touch',clientX:x,clientY:y,timeStamp});
draw();
close(camera.position.y-target.y,20*Math.sin(24*degrees));
close(camera.position.z-target.z,20*Math.cos(24*degrees));
draw(Math.PI/2);
close(camera.position.x-target.x,20*Math.cos(24*degrees));
close(camera.position.z-target.z,0);
assert.deepEqual(target.toArray(),[3,4,5]);

// A view offset from the title layout does not leak into the watch lens.
camera.setViewOffset(800,600,80,0,800,600);
draw();
assert.equal(camera.view.enabled,false);
// Single-finger yaw and pitch, with pole and horizon clamping.
canvas.send('pointerdown',touch(1,435,320));
canvas.send('pointermove',touch(1,485,380));
assert(orbit.state().yaw<0&&orbit.state().pitch>0);
canvas.send('pointermove',touch(1,485,2080));
draw();
close(Math.asin((camera.position.y-target.y)/20),84*degrees);
canvas.send('pointermove',touch(1,485,-2080));
draw();
close(Math.asin((camera.position.y-target.y)/20),8*degrees);
orbit.reset();
assert.deepEqual(orbit.state(),initial);

function project(p){
  const v=p.clone().project(camera);
  const mirror=canvas.style.transform==='scaleX(-1)'?-1:1;
  return [rect.left+(1+mirror*v.x)*rect.width/2,rect.top+(1-v.y)*rect.height/2];
}

for(const mirrored of [false,true]){
  canvas.style.transform=mirrored?'scaleX(-1)':'';
  draw();
  const anchor=target.clone().add(new Vector3(2,0,3));
  const [x,y]=project(anchor);
  const first=touch(1,x-30,y),second=touch(2,x+30,y);
  canvas.send('pointerdown',first);
  canvas.send('pointerdown',second);
  canvas.send('pointerdown',touch(3,x,y));
  assert.equal(orbit.state().pointers,2);
  canvas.send('pointermove',touch(1,x-40+22,y+18));
  canvas.send('pointermove',touch(2,x+40+22,y+18));
  draw();
  const at=project(anchor);
  close(at[0],x+22);
  close(at[1],y+18);
  close(orbit.state().zoom,80/60);
  assert.equal(orbit.state().pitch,0);
  const before=orbit.state();
  canvas.send('pointerup',touch(2,x+40+22,y+18));
  assert.deepEqual(orbit.state(),{...before,pointers:1});
  canvas.send('pointermove',touch(1,x-40+32,y+18));
  assert.equal(Math.sign(orbit.state().yaw),mirrored?1:-1);
  orbit.cancel();
  assert.equal(canvas.captured.size,0);
  assert.equal(orbit.state().pointers,0);
  assert.equal(orbit.state().panX,before.panX);
  orbit.reset();
}

canvas.style.transform='';
draw(Math.PI/2);
canvas.send('pointerdown',{button:2});
canvas.send('pointermove',{clientX:485});
canvas.send('pointerup',{clientX:485});
close(orbit.state().yaw,0);
assert(orbit.state().panZ>0);
const base=orbit.state(),offset=new Vector3(base.panX,0,base.panZ);
const moved=target.clone().add(new Vector3(31,2,-11));
draw(.6,26,moved);
assert.deepEqual(orbit.state(),base);
close(camera.position.distanceTo(moved.clone().add(offset)),26);

// Wheel zoom preserves the point under the cursor, including CSS mirror.
for(const mirrored of [false,true]){
  orbit.reset();
  canvas.style.transform=mirrored?'scaleX(-1)':'';
  draw(.6,26);
  const anchor=target.clone().add(new Vector3(1,0,2));
  const [x,y]=project(anchor);
  assert(canvas.send('wheel',{clientX:x,clientY:y,deltaY:-90}).defaultPrevented);
  draw(.6,26);
  assert(orbit.state().zoom>1);
  const at=project(anchor);
  close(at[0],x);
  close(at[1],y);
}

canvas.send('pointerdown',touch(1,435,320,50));
canvas.send('pointerup',touch(1,435,320,80));
canvas.send('pointerdown',touch(1,438,322,220));
canvas.send('pointerup',touch(1,438,322,250));
assert.deepEqual(orbit.state(),initial);

draw();
canvas.send('pointerdown',{shiftKey:true});
canvas.send('pointermove',{shiftKey:true,clientX:455,clientY:342});
assert(orbit.state().panZ<0&&orbit.state().yaw===0);
canvas.send('pointercancel',{pointerId:1});
assert.equal(canvas.captured.size,0);
canvas.send('pointerdown',{shiftKey:true});
const hidden=orbit.state();
enabled=false;
canvas.send('pointermove',{shiftKey:true,clientX:475,clientY:362});
assert.deepEqual(orbit.state(),{...hidden,pointers:0});
assert(!canvas.send('wheel',{deltaY:112}).defaultPrevented);
assert(!canvas.send('contextmenu').defaultPrevented);
assert(!canvas.send('pointerdown').defaultPrevented);
assert.equal(canvas.captured.size,0);
enabled=true;
assert(canvas.send('contextmenu').defaultPrevented);
console.log('Watch orbit, target-plane gestures, mirrored input and mode isolation pass.');
