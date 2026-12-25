// Changing tack must not swing the swell camera across the wave.
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from '../vendor/three.module.min.js';
import {ridingCamera} from '../camera.js';
import {presets,primarySwell,seaHeight} from '../conditions.js';
import {breaks,setBreak} from '../breaks.js';
let frames=0,minGap=Infinity,minDot=Infinity;
for(const b of breaks.filter(b=>b.open)){
  setBreak(b.index);
  for(const {weather} of presets(b))for(const wing of [false,true])for(const aspect of [.56,2.16]){
    const cam=new PerspectiveCamera(50,aspect),follow=ridingCamera(cam,()=>0);
    const s={open:true,wing,weather,elapsed:0,position:new Vector3(),turn:0,wingSide:1,stage:'ride'};
    const p=new Vector3();
    for(let i=0;i<360;i++){
      const t=i/60,x=10*t-30,z=3*t,y=seaHeight(x,z,t,weather);
      s.elapsed=t;
      s.position.set(x,y,z);
      s.turn=t*2;
      s.wingSide=i<180?1:-1;
      p.set(0,y,0);
      follow(s,wing?4:3,1/60,p);
      const wave=primarySwell(weather,x,z),eye=cam.position;
      const dot=(eye.x*wave.x+eye.z*wave.z)/Math.hypot(eye.x,eye.z);
      const gap=eye.y-seaHeight(x+eye.x,z+eye.z,t,weather);
      assert(dot>.8&&gap>=.34-1e-8,b.id+' '+i+' '+dot+' '+gap);
      minDot=Math.min(minDot,dot);
      minGap=Math.min(minGap,gap);
      frames++;
    }
  }
}
console.log({frames,minDot,minGap});
