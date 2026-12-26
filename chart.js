// A single north-up rotation for routes, headings, current, wind and land.
// The map is a game-world guide. No navigation or depth soundings.
import {bayMaps} from './bay-maps.js';
import {hookipaMap} from './hookipa-map.js';
import {thirdBayOverview} from './bay-overview.js';
const maps={...bayMaps,shore:{
  ...bayMaps.third,boundsIds:['upper-launch','lower-launch','windsurf-point']
},hookipa:hookipaMap,regional:thirdBayOverview};

const {min,max,atan2}=Math;
const charts=new Map();
export function areaChart(id){
  if(charts.has(id))return charts.get(id);
  const data=maps[id];
  if(!data)return null;
  const [nx,nz]=data.north,rotation=atan2(-nx,-nz);
  const project=(x,z)=>({x:-nz*x+nx*z,y:-nx*x-nz*z});
  const path=points=>points.map(([x,z])=>project(x,z));
  const land=data.land.map(path);
  const bridges=data.bridges.map(b=>({...b,points:path(b.path)}));
  const landmarks=data.landmarks.map(p=>({...p,...project(p.x,p.z)}));
  const selected=landmarks.filter(p=>data.boundsIds.includes(p.id)||id==='third'&&p.id==='channel-8'||p.id==='start');
  const extent=points=>{
    const ax=points.map(p=>p.x),ay=points.map(p=>p.y);
    return {west:min(...ax),east:max(...ax),north:min(...ay),south:max(...ay)};
  };
  if(id==='regional')for(const b of bridges)selected.push(...b.points);
  if(id==='crissy')selected.push(...bridges[0].points);
  const bounds=extent(selected);
  const chart={id,project,rotation,land,bridges,landmarks,bounds};
  charts.set(id,chart);
  return chart;
}

export function areaView(bounds,w,plot,here){
  const minX=min(bounds.west,here.x),maxX=max(bounds.east,here.x);
  const minY=min(bounds.north,here.y),maxY=max(bounds.south,here.y);
  const dx=maxX-minX,dy=maxY-minY;
  // Give the shore enough space below its high-water line. A far sail
  // grows the extent in that direction without forcing a symmetric crop.
  const scale=min(max(1,w-18)/(dx*1.12+120),max(1,plot-13)/(dy*1.21+180));
  return {scale,cx:(minX+maxX)/2,cy:(minY+maxY)/2+.035*dy};
}

const labels={
  'hookipa-beach':['Ho‘okipa','Ho‘okipa'],'kuau-cove':['Kūʻau Cove','Kūʻau'],
  'hookipa-lookout':['Lookout'],'h-poko':['H-Poko'],'maliko-bay':['Māliko'],'paia-bay':['Pāʻia'],
  'bay-bridge':['Bay Bridge','Bay Br.'],'san-francisco':['San Francisco','SF'],
  'sfo':['SFO','SFO'],'candlestick':['Candlestick'],
  'golden-gate':['Golden Gate','Gate'],'alcatraz':['Alcatraz','Alcatraz'],
  'east-beach':['Crissy Field','Crissy'],'upper-launch':['3rd Ave','3rd'],'lower-launch':['Lower ramp','Ramp'],'channel-8a':['Marker 8A','8A'],
  'channel-8':['Light 8','8'],'coyote-point':['Coyote Pt','Coyote'],
  'san-mateo-hayward':['San Mateo Br.','SR 92'],
  'seal-point':['Seal Point'],'windsurf-point':['Baywinds'],'marina':['Marina Green'],
  'fort-mason':['Fort Mason'],'fort-baker':['Fort Baker'],'pier-39':['Pier 39']
};
const order=Object.keys(labels).filter(id=>!['bay-bridge','san-francisco','sfo','candlestick'].includes(id));
const shoreOrder=['upper-launch','windsurf-point','lower-launch'];
const wideOrder=['bay-bridge','upper-launch','san-mateo-hayward','sfo','san-francisco','candlestick'];
function mapLabels(ctx,chart,w,top,bottom,X,Y,player,small){
  const r=small?7:11;
  const taken=[[player.x-r,player.y-r,player.x+r,player.y+r]];
  for(const p of chart.landmarks){
    if(p.kind!=='marker'||chart.id!=='third')continue;
    const u=X(p.x),v=Y(p.y);
    taken.push([u-4,v-5,u+4,v+4]);
  }
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
  const font=small?9:w<224?10:w>=270?12:11;
  ctx.font='bold '+font+'px "Avenir Next", system-ui';
  ctx.lineWidth=2.5;ctx.strokeStyle='#032235df';
  for(const id of chart.id==='regional'?wideOrder:chart.id==='shore'?shoreOrder:order){
    const p=chart.landmarks.find(a=>a.id===id);
    if(!p||id==='lower-launch'&&chart.id!=='shore')continue;
    const x=X(p.x),y=Y(p.y);
    if(x<0||x>w||y<top||y>bottom)continue;
    const beacon=p.kind==='marker',bridge=p.kind==='bridge';
    const row=labels[id],name=chart.id==='shore'&&id==='windsurf-point'?'Baywinds':small?row[1]:row[0];
    if(!name||small&&id==="lower-launch"||(!row[1]&&w<215&&chart.id!=='shore'))continue;
    ctx.fillStyle=beacon?'#ffe177':bridge?'#ffbf8a':'#efffff';
    const half=ctx.measureText(name).width/2+2,h=font/2+1;
    const sign=p.kind==='shore'?1:-1;
    // Place important labels first. Test the halo as well as the type,
    // and leave a clear radius around the player's current heading.
    for(const [dx,dy] of [[0,sign*(h+5)],[half+5,0],[-half-5,0],[0,-sign*(h+6)],[half+4,sign*(h+5)],[-half-4,sign*(h+5)],[0,sign*(h+10)]]){
      const a=max(half+2,min(w-half-2,x+dx)),b=y+dy;
      if(b-h<top+1||b+h>bottom-1||Math.abs(a-x)<half&&Math.abs(b-y)<h+2)continue;
      if(taken.some(([l,t,u,d])=>a+half>l&&a-half<u&&b+h>t&&b-h<d))continue;
      ctx.strokeText(name,a,b+.5);ctx.fillText(name,a,b+.5);
      taken.push([a-half,b-h,a+half,b+h]);
      break;
    }
  }
  ctx.restore();
}

export function drawArea(ctx,chart,w,top,bottom,X,Y,x,y,overview){
  ctx.save();
  const poly=points=>{
    ctx.beginPath();
    for(const p of points)ctx.lineTo(X(p.x),Y(p.y));
  };
  for(const points of chart.land){
    poly(points);ctx.closePath();
    ctx.lineWidth=10;ctx.strokeStyle='#34ccca21';ctx.stroke();
    ctx.lineWidth=4;ctx.strokeStyle='#49dfd455';ctx.stroke();
    ctx.fillStyle='#366657';ctx.fill();
    ctx.lineWidth=1.25;ctx.strokeStyle='#96d7ad';ctx.stroke();
  }
  for(const bridge of chart.bridges){
    poly(bridge.points);
    ctx.lineWidth=3.5;ctx.strokeStyle='#10283c';ctx.stroke();
    ctx.lineWidth=1.9;ctx.strokeStyle='#ff9061';ctx.stroke();
    ctx.fillStyle='#ffcd85';
    for(let i=1;i<bridge.points.length-1;i++){
      const p=bridge.points[i];
      ctx.fillRect(X(p.x)-2,Y(p.y)-2,4,4);
    }
  }
  const small=w<175||bottom-top<85;
  if(overview)mapLabels(ctx,chart,w,top,bottom,X,Y,{x,y},small);
  for(const p of chart.landmarks){
    if(p.kind!=='marker'||chart.id==='regional')continue;
    const u=X(p.x),v=Y(p.y);
    ctx.beginPath();ctx.moveTo(u,v-4);ctx.lineTo(u-3,v+2);ctx.lineTo(u+3,v+2);ctx.closePath();
    ctx.lineWidth=2;ctx.strokeStyle='#061c27';ctx.stroke();
    ctx.fillStyle='#ffcf4c';ctx.fill();
  }
  ctx.restore();
}
