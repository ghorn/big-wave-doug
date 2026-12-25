// Experimental board-only pressure on already committed detached material.
import {plunge,HZ,dx} from './plunge.js';
import {bendSection} from './lip.js';
import {jetLabelStretch} from './shape.js';
import {density} from './draft.js';
import {appendStrike,strikeHistory} from './strike-history.js';
const {PI,abs,hypot,min,max,round,floor}=Math;
const query=new URLSearchParams(globalThis.location?.search);
export const enableStrike=query.has('bulk')&&query.has('carryJet')&&query.has('detachedStrike');
export function inAttached(s,y,z){
  if(!s)return false;
  y-=s.y0;z-=s.z0;
  const {strip,r,edge}=s;
  let best=Infinity,near=0,t=0;
  for(let j=0;j<strip.length-8;j+=8){
    const dy=strip[j+8]-strip[j],dz=strip[j+9]-strip[j+1],norm=dy*dy+dz*dz;
    if(!norm)continue;
    const py=y-strip[j],pz=z-strip[j+1];
    const u=min(1,max(0,(py*dy+pz*dz)/norm));
    const q=(py-u*dy)**2+(pz-u*dz)**2;
    if(q<best){best=q;near=j;t=u;}
  }
  if(!Number.isFinite(best))return false;
  const read=i=>strip[near+i]+t*(strip[near+8+i]-strip[near+i]);
  const scale=hypot(read(6),read(7));
  const c=(edge-PI)*(near/8+t)/(strip.length/8-1);
  const bend=c<.65?bendSection(r,c,{stretch:jetLabelStretch(r,c)},read(6)/scale,read(7)/scale):
    {ny:read(6)/scale,nz:read(7)/scale,stretch:1};
  const dy=y-read(0),dz=z-read(1);
  let n=dy*bend.ny+dz*bend.nz;
  const a=dz*bend.ny-dy*bend.nz,w=read(5)/bend.stretch;
  if(near===0&&t===0&&a<0)return false;
  if(near===strip.length-16&&t===1&&a>0)n=.5*w+hypot(n-.5*w,a);
  return n>=0&&n<=w&&read(4)>0;
}

export function extent(p,y,z,compact){
  const ay=y-p.y,az=z-p.z,along=az*p.ny-ay*p.nz;
  if(abs(along)>p.span)return null;
  const cross=ay*p.ny+az*p.nz;
  if(cross<0||cross>(compact?p.liquid:p.width))return null;
  return {unit:along/p.span,fill:compact?1:p.liquid/p.width};
}

export function insideSphere(n){
  const nodes=[];
  for(let i=0;i<n;i++){
    const x=(2*i+1)/n-1,points=[];
    for(let j=0;j<n;j++)for(let k=0;k<n;k++){
      const y=(2*j+1)/n-1,z=(2*k+1)/n-1;
      if(x*x+y*y+z*z<=1)points.push([y,z,k]);
    }
    nodes.push({x,points});
  }
  return {nodes,count:nodes.reduce((s,p)=>s+p.points.length,0)};
}

export const defaults={x:.10,t:.012};

export function makeSampler({n,HZ,dx,compact=false,bins=defaults}){
 const cubature=insideSphere(n);
 function overlap(scene,p){
    const {x,y,z,radius}=p,candidates=new Map();
    for(let j=round((x-radius)/dx);j<=round((x+radius)/dx);j++){
      const viable=(scene.active.get(j)??[]).filter(l=>
        l.loY<=y+radius&&l.hiY>=y-radius&&l.loZ<=z+radius&&l.hiZ>=z-radius);
      if(viable.length)candidates.set(j,viable);
    }
    if(!candidates.size)return null;
    const tags=new Map(),labels=new Map(),delta=1/cubature.count;
    for(const d of cubature.nodes){
      const sx=x+d.x*radius;
      const viable=(candidates.get(round(sx/dx))??[]).filter(l=>sx>=l.left&&sx<l.right);
      if(!viable.length)continue;
      let chart,queried=false;
      const clear=y-radius>scene.receiverUpper(sx,z-radius,z+radius);
      const height=clear?null:new Array(n),rows=new Array(n),tiles=new Map();
      for(const [oy,oz,k] of d.points){
        const sy=y+oy*radius,sz=z+oz*radius;
        let row=rows[k];
        if(!row)rows[k]=row=viable.filter(l=>sz>=l.loZ&&sz<=l.hiZ);
        let owner,pick,ambiguous=false;
        for(const l of row){
          if(sy<l.loY||sy>l.hiY)continue;
          const sample=extent(l,sy,sz,compact);
          if(!sample)continue;
          if(pick){ambiguous=true;break;}
          owner=l;pick=sample;
        }
        if(!pick||ambiguous)continue;
        if(height){
          height[k]??=scene.receiverHeight(sx,sz);
          if(sy<=height[k])continue;
        }
        if(!queried){chart=scene.attachedStrip(sx);queried=true;}
        if(inAttached(chart,sy,sz))continue;
        const label=owner.label-.5*owner.length*pick.unit,b=floor(label/bins.t);
        // Empty and rejected samples never need a material address.
        let tile=tiles.get(owner);
        if(!tile){
          const material=sx-owner.left+owner.x0,a=floor(material/bins.x);
          const map=labels.get(owner)??new Map();
          tile=map.get(a);
          if(!tile){
            tile={x0:max(a*bins.x,owner.x0),x1:min((a+1)*bins.x,owner.x1),rates:new Map()};
            map.set(a,tile);labels.set(owner,map);
          }
          tiles.set(owner,tile);
        }
        const {x0,x1,rates}=tile,l=owner.strike;
        let cell=rates.get(b);
        if(!cell){
          const first=max(b*bins.t,owner.label-.5*owner.length);
          const last=min((b+1)*bins.t,owner.label+.5*owner.length);
          const id=JSON.stringify([l.owner,x0,x1,first,last]);
          const mass=density*(x1-x0)*(last-first)*l.rate/(HZ*l.length);
          if(!(mass>0))continue;
          cell={key:id,owner:l.owner,x0,x1,first,last,mass,frac:0,v:[0,0,0]};
          rates.set(b,cell);tags.set(id,cell);
        }
        const weight=pick.fill*delta;
        cell.frac+=weight;
        cell.v[0]+=weight*(owner.vx??0);
        cell.v[1]+=weight*(owner.v+owner.dv*pick.unit);
        cell.v[2]+=weight*(owner.speed+owner.w+owner.dw*pick.unit);
      }
    }
    for(const c of tags.values())c.v=c.v.map(v=>v/c.frac);
    return {tags:[...tags.values()]};
  }
  return {overlap,points:cubature.count};
}

let sampler;
const add=(a,b,factor=1)=>{for(let i=0;i<3;i++)a[i]+=factor*b[i];};

export function beginStrike(s,wave,x,y,z){
  const reach=.405*(s.board.length||2.3)+.115;
  const scene=plunge(wave,true)?.strikeScene?.([x-reach,x+reach,y-reach,y+reach,z-reach,z+reach]);
  if(!scene?.active.size)return null;
  sampler??=makeSampler({n:9,HZ,dx});
  return {probe:p=>sampler.overlap(scene,p)};
}

export function commitStrike(s,load){
  const old=s.detachedState?.series===s.series?s.detachedState:undefined;
  const rider=[0,0,0],water=[0,0,0],impulses=[];
  let yaw=0,work=0;
  for(const tap of load.taps){
    const j=tap.relative.map(v=>v*tap.rate*load.gain);
    add(rider,j);add(load.cells.get(tap.key).p,j,-1);
    yaw+=j.reduce((q,v,i)=>q+v*tap.lever[i],0);
    work-=j.reduce((q,v,i)=>q+v*tap.relative[i],0);
  }
  for(const {cell,p} of load.cells.values()){
    const {owner,x0,x1,first,last,mass}=cell;
    if(p.some(v=>v!==0))impulses.push({owner,x0,x1,first,last,dv:p.map(u=>u/mass),impulse:p});
    add(water,p);
  }
  const total=old?.total.slice()??[0,0,0];
  add(total,water);
  const before=strikeHistory(s);
  const journal=impulses.length?appendStrike(before,load.t,impulses):before;
  s.detachedState={journal,series:s.series,total,steps:(old?.steps??0)+1,
    work:(old?.work??0)+work,first:old?.first??load.t,last:load.t,
    yaw:(old?.yaw??0)+yaw,
    closure:max(old?.closure??0,hypot(...water.map((v,i)=>v+rider[i])))};
  return rider;
}
