// Local tangent plane at a water start off Crissy East Beach. X east,
// Z south, metres. Coastlines are reduced to polylines, not chart data.
export const origin=[37.80845,-122.45065];
export function project(lat,lon){return [(lon-origin[1])*88056,(origin[0]-lat)*110995]}
const [sx,sz]=project(37.81433,-122.47774);
const sin=.126,cos=Math.sqrt(1-sin*sin);
export function span(u,v=0){
  return [sx-(u+640)*sin+v*cos,sz-(u+640)*cos-v*sin];
}
export const southPier=span(-640),northPier=span(640),gate=span(0);
// Mid-channel, slightly south of centre, on the bay side of the deck.
export const crissyLaunch=span(-155,58);
export const rock=project(37.8267,-122.423);
export const island=Array.from({length:48},(_,i)=>{
  const a=i*Math.PI/24,x=247*Math.cos(a),z=99*Math.sin(a)*(1+.11*Math.cos(3*a));
  return [rock[0]+.745*x-.667*z,rock[1]+.667*x+.745*z];
});
// Fort Point, the Presidio waterfront, Marina, Aquatic Park, piers.
export const city=[[-8500,5190],[-6620,2960],[-5770,2540],[-4970,2240],[-3920,2000],[-3260,1210],[-2820,410],[-2520,11],[-2320,-224],[-2210,-188],[-1990,13],[-1660,-2],[-1500,84],[-780,225],[-425,302],[50,365],[361,408],[505,300],[805,285],[836,205],[1810,146],[1890,290],[1990,94],[2170,73],[2310,340],[2560,363],[2810,151],[2870,2],[3000,15],[3230,77],[3360,-56],[3900,4],[4080,235],[4300,595],[4520,1270],[5210,2080],[5850,3600]];
// Point Bonita, Kirby Cove, Lime Point and Horseshoe Bay into Sausalito.
export const marin=[[-7970,-945],[-7150,-1140],[-6360,-1550],[-5350,-1230],[-4350,-1630],[-3770,-1560],[-3450,-1880],[-3050,-2070],[-2730,-1885],[-2600,-1900],[-2490,-2110],[-2150,-2420],[-1700,-2520],[-1665,-2750],[-1410,-2980],[-1340,-3610],[-1590,-4000],[-2120,-4260],[-2290,-5510]];
export const angel=[[-420,-5740],[390,-4720],[1360,-4390],[2100,-4410],[2590,-4200],[3280,-3870],[3610,-4150],[3890,-4480],[4850,-4880],[5010,-5360],[3800,-6070],[1320,-6400]];
// Closed polygons shared by the north-up chart and shore contact.
export const shores=[[...city,[5800,6200],[-8500,6200]],[...marin,[-9700,-6500]],island,angel];
const names=['San Francisco','Marin Headlands','Alcatraz','Angel Island'];
const bounds=shores.map(path=>{
  const x=path.map(p=>p[0]),z=path.map(p=>p[1]);
  return [Math.min(...x),Math.max(...x),Math.min(...z),Math.max(...z)];
});
function atPier(x,z,p){return ((x-p[0])/20)**2+((z-p[1])/39)**2<=1}
export function landAt(x,z){
  if(atPier(x,z,southPier))return 'South Tower';
  if(atPier(x,z,northPier))return 'North Tower';
  for(let n=0;n<shores.length;n++){
    const b=bounds[n];
    if(x<b[0]||x>b[1]||z<b[2]||z>b[3])continue;
    const path=shores[n];
    let inside=false,prior=path[path.length-1];
    for(let i=0;i<path.length;i++){
      const p=path[i];
      if((p[1]>z)!==(prior[1]>z)&&x<p[0]+(prior[0]-p[0])*(z-p[1])/(prior[1]-p[1]))inside=!inside;
      prior=p;
    }
    if(inside)return names[n];
  }
  return '';
}
