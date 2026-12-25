// Fin planform and mounting stations match the rendered thruster. This
// resolves wet area and its centroid, with no extra fin coefficient.
import {boardFins,outline} from './hull.js';

const keel=-.043;
const layouts=new WeakMap();

function clip(poly,signed){
  const output=[];
  let a=poly.at(-1),s=signed(a);
  for(const b of poly){
    const t=signed(b);
    if((s>=0)!==(t>=0)){
      const u=s/(s-t);
      output.push([a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])]);
    }
    if(t>=0)output.push(b);
    a=b;s=t;
  }
  return output;
}

function measure(points){
  let area=0,moment=0;
  if(!points.length)return [0,0];
  let [x,y]=points.at(-1);
  for(const [u,v] of points){
    const wedge=x*v-u*y;
    area+=wedge;
    moment+=(x+u)*wedge;
    x=u;y=v;
  }
  return [.5*area,moment/6];
}

export function thrusterLayout(board){
  if(layouts.has(board))return layouts.get(board);
  const hull=board.hull??2,plan=board.fins??boardFins(hull,null);
  if(plan.count!==3)return null;
  const {half}=outline(hull,board.design??null);
  const left=plan.rows.map(([y,rx,,rake=0])=>[rake-rx,y]);
  const right=plan.rows.map(([y,rx,,rake=0])=>[rake+rx,y]);
  const poly=clip(right.concat(left.reverse()),([,y])=>keel-y);
  const [area,moment]=measure(poly);
  const minX=Math.min(...poly.map(p=>p[0])),maxX=Math.max(...poly.map(p=>p[0]));
  const side=plan.side-half,center=.20-half;
  const model={poly,area,centroid:moment/area,minX,maxX,side,center,offset:plan.offset,
    extent:Math.max(Math.abs(center+minX),Math.abs(side+maxX))};
  layouts.set(board,model);
  return model;
}

export function finArrayWet(model,head,project){
  const panel=(x,z)=>{
    const a=head(x+model.minX,z),b=head(x+model.maxX,z);
    if(a>=0&&b>=0)return [1,0];
    // Linear water plane between the leading and trailing chord probes.
    // The polygon is already clipped at the keel, excluding mounting tabs.
    const slope=(b-a)/(model.maxX-model.minX);
    const wet=clip(model.poly,([u,y])=>a+slope*(u-model.minX)+(keel-y)*project);
    const [area,moment]=measure(wet);
    if(area<=0)return [0,0];
    const center=Math.max(model.minX,Math.min(model.maxX,moment/area));
    return [Math.min(1,area/model.area),center-model.centroid];
  };
  const [port,portShift]=panel(model.side,model.offset);
  const [center,centerShift]=panel(model.center,0);
  const [starboard,starboardShift]=panel(model.side,-model.offset);
  return {port,center,starboard,advance:model.side-model.center,offset:model.offset,
    portShift,centerShift,starboardShift};
}
