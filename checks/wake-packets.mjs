// One plane release in the rear chart, no current or imposed shear.
// Compare native slope pixels with a propagating gravity wave packet.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {SIZE,RANGE,projectWake} from '../wake.js';
const pixels=new Uint8Array(wasm.memory.buffer,wasm.wake_pixels(),SIZE*SIZE*4);
const releases=new Float64Array(wasm.memory.buffer,wasm.wake_releases(),22);
const p={x:0,a:0,turn:0,f:8,l:0,w:0,edge:0,force:0,contact:true,depth:.03,stand:1,
 radius:8,line:1,skew:0,u:0,v:0,stream:0,rear:true};
const scale=SIZE/(RANGE*2),length=2.2,beam=.24;
const straight=projectWake(p,length,beam),side=projectWake({...p,f:0,l:8},length,beam);
assert(side.span>straight.span&&side.strength>straight.strength);
let error=0,points=0;
for(const age of [.2,.5,1,1.5]){
  projectWake(p,length,beam);
  releases[0]=age;
  wasm.wake_paint(0,1,length,beam,0,0,0);
  const lambda=4*beam,k=2*Math.PI/lambda,c=Math.sqrt(9.81/k);
  const xc=(SIZE-1)*.5+scale*(-.22*length+.065*p.f*(1-Math.exp(-age*2)));
  const col=Math.round(xc),q=(col-xc)/scale/(.24+.013*p.f+.09*age);
  const fade=age/3;
  const power=straight.strength*(1-fade**2*(3-2*fade))*Math.exp(-.34*age)*(1-q*q);
  for(let j=SIZE/2;j<SIZE;j++){
    const v=(j-(SIZE-1)*.5)/scale;
    const env=Math.max(0,1-.25*((v-beam-.5*c*age)/(.4*lambda+.1*c*age))**2);
    const expected=82*power*env*env*Math.sin(k*(v-beam-c*age));
    if(Math.abs(expected)<1)continue;
    const sample=pixels[4*(SIZE*j+col)+3]-128;
    error=Math.max(error,Math.abs(sample-expected));points++;
  }
}
assert(error<1&&points>25);
console.log({error,points,straight:straight.span,broadside:side.span});
