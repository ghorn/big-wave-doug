import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as T from '../vendor/three.module.min.js';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section} from '../shape.js';
import {geometry,sheetVelocity,sampleWater} from '../dynamics.js';
import {rearPoint,rearScale} from '../rear.js';
import {rearRows} from '../crest.js';
import {velocityField} from '../velocity-field.js';
import {wasm} from '../native.js';
import {extraRows} from '../crest.js';
import {makeFoam} from '../foam.js';
import {sprayState} from '../spray-state.js';
const width=wasm.sea_width(),last=122+extraRows;
function capture(t,x0){
  const state=swell(t,x0),{region}=makeFoam();
  sprayState(state);
  wasm.sea_build(state.t,state.developed,false,region.meshPtr,region.offset,0,0,0,0,0,0);
  const attrib=(ptr,n)=>new Float32Array(wasm.memory.buffer,ptr,n*(last+1)*width).slice();
  return {x0,pos:attrib(wasm.sea_xyz(),3),field:attrib(wasm.sea_field(),4),jet:attrib(wasm.sea_jet(),2)};
}
function bracketX(mesh,x){
  const target=x-mesh.x0,position=mesh.pos;
  if(target<position[0]||target>position[3*(width-1)])return null;
  let l=0,r=width-1;
  while(r-l>1){
    const m=(l+r)>>1;
    if(position[m*3]<target)l=m;else r=m;
  }
  const u=(target-position[3*l])/(position[3*r]-position[3*l]);
  return {l,r,u};
}


function draw(mesh,s,camera,focus,lines,mutateRearLabel){
  const attributes={
    position:new T.BufferAttribute(mesh.pos,3),
    field:new T.BufferAttribute(mesh.field,4),
    jet:new T.BufferAttribute(mesh.jet.slice(),2)
  };
  if(mutateRearLabel){
    for(let k=(last-rearRows+1)*width;k<attributes.jet.count;k++){
      attributes.jet.setY(k,attributes.jet.getY(k)+5);
    }
  }
  const scene=new T.Scene();
  const overlay=velocityField(scene,{geometry:{parameters:{widthSegments:width-1},attributes}});
  overlay.update(s,camera,focus,{lines});
  const [arrows]=scene.children;
  return {matrices:arrows.instanceMatrix.array.slice(0,16*arrows.count),
    colors:arrows.instanceColor.array.slice(0,3*arrows.count),
    appearance:arrows.geometry.attributes.appearance.array.slice(0,3*arrows.count)};
}

function frontSnapshot(){
  const site=breaks.find(b=>b.id==='nazare');
  setBreak(site.index);
  const t=5.85,x0=-swell(t,0).pocket,mesh=capture(t,x0);
  const s={...swell(t,x0),board:{length:2.3,kg:88},shoreward:true};
  const focus=new T.Vector3(0,7,2);
  const camera=new T.PerspectiveCamera(65,1.25,.1,150);
  camera.position.set(2,21,24);
  camera.lookAt(focus);
  const output=draw(mesh,s,camera,focus,true,false);
  assert(output.matrices.length>32);
  const hash=createHash('sha256');
  for(const a of Object.values(output))hash.update(new Uint8Array(a.buffer));
  console.log(output.matrices.length/16,hash.digest('hex'));
}

if(process.argv.includes('--front-snapshot'))frontSnapshot();
else for(const id of ['blacks','jaws']){
  const site=breaks.find(b=>b.id===id);
  setBreak(site.index);
  const t=5.85,x0=-swell(t,0).pocket,mesh=capture(t,x0);
  const s={...swell(t,x0),board:{length:2.3,kg:88},shoreward:false};
  const r=section(0,s,false,true);
  const firstRear=(last-rearRows+1)*width;
  const left=firstRear+Math.floor(width/2);
  const z=mesh.pos[3*left+2]-10,y=mesh.pos[3*left+1]-3;
  const focus=new T.Vector3(0,y,z);
  const camera=new T.PerspectiveCamera(65,1.25,.1,150);
  camera.position.set(2,y+13,z-20);
  camera.lookAt(focus);
  for(const lines of [false,true]){
    const a=draw(mesh,s,camera,focus,lines,false),b=draw(mesh,s,camera,focus,lines,true);
    let rearGlyphs=0,rearSegments=0,maxDirectionError=0;
    for(let i=0;i<a.matrices.length/16;i++){
      const k=16*i,at=new T.Vector3().fromArray(a.matrices,k+12);
      // Beyond every attached row in the submitted geometry, so these
      // draws definitely use the rear chart.
      const {l,u}=bracketX(mesh,at.x+s.travel);
      const seam=mesh.pos[3*(firstRear+l)+2]*(1-u)+mesh.pos[3*(firstRear+l+1)+2]*u;
      if(at.z>=seam-2)continue;
      if(a.appearance[3*i+2]){rearSegments++;continue;}
      rearGlyphs++;
      if(lines)continue;
      const axis=new T.Vector3().fromArray(a.matrices,k);
      const n=new T.Vector3().fromArray(a.matrices,k+8);
      at.addScaledVector(n,-(.063+.5*Math.abs(axis.dot(n))));
      const q={x:at.x+s.travel,a:Math.PI+(r.rz+r.shift-at.z)/rearScale,t};
      const f=geometry(q,rearPoint);
      f.T=sheetVelocity(q,rearPoint);
      const {water}=sampleWater({...s,backside:true},q,f);
      maxDirectionError=Math.max(maxDirectionError,axis.normalize().distanceTo(water.normalize()));
    }
    console.log({id,lines,rearGlyphs,rearSegments,maxDirectionError});
    assert(rearGlyphs>8);
    if(lines)assert(rearSegments>12);
    else assert(maxDirectionError<1e-5);
    // A shading label change must affect neither the independently
    // positioned arrows nor either half of their attached streamlines.
    assert.deepEqual(b,a);
  }
}
