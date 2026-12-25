import assert from 'node:assert/strict';
import {capHistory,capSpan} from '../cap-history.js';

const n=129,grid=new Float32Array(n*n*3),slope=new Float32Array(n*n*3);
for(let i=0;i<n;++i)grid[3*i]=i-64;
const history=capHistory(n,grid,slope),size=history.size,step=capSpan/size;
function point(x=0,z=0){
  const i=Math.round((x-history.x)/step-.5),j=Math.round((z-history.z)/step-.5);
  const offset=2*(i+j*size);
  return [history.pixels[offset],history.pixels[offset+1]];
}
// Unit input has a closed form response. Check the actual bytes supplied
// to WebGL, including rejection of duplicate frames and stale history.
slope.fill(1);
for(const hz of [30,60,120]){
  const ride={};
  history.update(ride,0,0,0,0);
  assert.deepEqual(point(),[0,0]);
  for(let i=1;i<=hz;++i)history.update(ride,i/hz,0,0,0);
  const b=Math.exp(-2),f=Math.exp(-.625);
  assert.deepEqual(point(),[1-b,1-f-.625*(f-b)/(2-.625)].map(x=>Math.round(255*x)));
  assert.equal(history.update(ride,1,0,0,0),false);
  history.update(ride,2,0,0,0);
  assert.deepEqual(point(),[0,0]);
  history.update(ride,2.1,0,0,0);
  assert.ok(point()[0]>0);
  history.update(ride,2,0,0,0);
  assert.deepEqual(point(),[0,0]);
}
// Same material point under different rider paths in a translating
// linear spill field. Catch swapped axes, grid scrolling or current sign.
for(const [vx,vz,current] of [[0,0,0],[4.3,-3.8,2.5],[-2.6,5.5,-2]]){
  const ride={};
  for(let i=0;i<=60;++i){
    const t=i/30,x=vx*t,z=vz*t;
    for(let j=0;j<n;++j)for(let k=0;k<n;++k)
      slope[3*(k+j*n)+2]=.5+.003*(k-64+x-current*t)+.002*(j-64+z);
    history.update(ride,t,x,z,current);
  }
  for(const [u,v] of [[0,0],[10,-4],[-7,8]]){
    const source=.5+.003*u+.002*v,b=Math.exp(-4),f=Math.exp(-1.25);
    assert.deepEqual(point(u,v),[1-b,1-f-.625*(f-b)/(2-.625)].map(x=>Math.round(255*x*source)));
  }
}
const ride={},samples=[];
for(let i=0;i<=180;i++){
  slope.fill(i<9?1:0);
  history.update(ride,i/30,0,0,0);
  if([9,30,60,120,180].includes(i))samples.push(point());
}
assert.ok(samples[0][0]>samples[1][0]&&samples[0][1]<samples[1][1]);
assert.ok(samples[1][1]>samples[2][1]&&samples[2][1]>samples[3][1]&&samples[3][1]>samples[4][1]);
console.log('PASS cap history at 30/60/120 Hz, resets, current and translation. Gas / foam bytes at 0.3, 1, 2, 4, 6 seconds',samples);
