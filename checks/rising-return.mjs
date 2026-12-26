// Look for rising spray overtaken by a moving face. Reconstruct each
// free-flight endpoint from the last published fan, independently of the
// receiver's candidate selection and internal pressure substeps.
// node checks/rising-return.mjs [bulk]
import assert from 'node:assert/strict';
globalThis.location={search:'?surge=1'+(process.argv[2]==='bulk'?'&bulk':'')};
const root='..';
const {setBreak,breaks}=await import(root+'/breaks.js');
const {makePlunge,dx,dz,HZ,baseAngle}=await import(root+'/plunge.js');
const {swell}=await import(root+'/swell.js');
const {section,flatWater}=await import(root+'/shape.js');
const dt=1/HZ, g=9.81;
const base=(z,r)=>z>=0?flatWater(z,r):r.h*(1-Math.cos(baseAngle(z,r)));
const grid=(r,i,z)=>{
 const q=(z+12.5)/dz,k=Math.floor(q);
 if(i<0||i+1>=r.fans.length||k<0||k>=48)return 0;
 const at=(i*49+k)*4;
 return r.grid[at]+(q-k)*(r.grid[at+4]-r.grid[at]);
}
for(const b of breaks){
 if(b.open||b.shoreward)continue;
 setBreak(b.index);
 const solver=makePlunge();
 let prev,peakVolume=0,peakMomentum=0,accepted=0,missed=0;
 const stats={};
 function add(name,vol,d){
  const a=stats[name]??={n:0,V:0,d:0};
  a.n++;a.V+=vol;a.d=Math.max(a.d,d);
 }
 for(let k=0;k<=28*HZ;k++){
   const a=solver.at(k/HZ+.0001).frame;
   if(prev){
    // Account for primary generation, open boundaries, secondary
    // deposition, and unresolved flight at the same clock.
    const mass=prev.aloft+a.incoming-a.landing-a.returned-a.out-a.aloft;
    const along=prev.airZ+a.inputZ-a.gridZ-a.outZ-a.airZ;
    peakVolume=Math.max(peakVolume,Math.abs(dx*dt*mass));
    peakMomentum=Math.max(peakMomentum,Math.abs(dx*dt*along));
    const s=swell(prev.time,0),t=swell(a.time,0);
    for(let i=1;i<prev.fans.length-1;i++){
     const f=prev.fans[i],j=i+prev.left-a.left;
     if(!f||j<=0||j>=a.fans.length-1)continue;
     const x=(i+prev.left)*dx,next=a.fans[j]||[];
     let c,r;
     for(let n=0;n<f.length;n+=5){
       const z=f[n],y=f[n+1],dv=dx*f[n+2],v=f[n+3],w=f[n+4];
       if(v<g*dt)continue;
       const z1=z+w*dt,y1=y+dt*(v-.5*g*dt);
       c??=section(x-s.travel,s,true,false);
       const top=y-base(z,c)-grid(prev,i,z);
       if(top<=1e-10)continue;
       r??=section(x-t.travel,t,true,false);
       const after=base(z1,r)-y1;
       const pred=after+grid(prev,i,z1),commit=after+grid(a,j,z1);
       const hit=pred>=0||commit>1e-10;
       if(!hit)continue;
       const id=pred>=0?(commit>=0?'both':'prior'):'finished';
       let stayed=false;
       for(let m=0;m<next.length;m+=5)
        if(Math.abs(next[m+1]-y1)<1e-10&&Math.abs(next[m]-z1)<1e-10&&Math.abs(next[m+3]-(v-g*dt))<1e-10&&next[m+4]===w&&next[m+2]===f[n+2]){stayed=true;break}
       if(commit>1e-10){
         if(stayed)missed++;
         else accepted++;
       }
       add(id+(stayed?'_kept':'_absorbed'),dv,Math.max(pred,commit));
     }
    }
   }
   prev=a;
 }
 console.log(JSON.stringify({site:b.id,hz:HZ,accepted,missed,peakVolume,peakMomentum,stats}));
 assert(peakVolume<1e-8&&peakMomentum<1e-8,b.id+' transfer ledger');
 if(['mavericks','teahupoo'].includes(b.id))assert(accepted+missed>0,b.id+' needs live crossings');
 assert.equal(missed,0,b.id+' retained a rising packet through a dry-to-wet crossing');
}
