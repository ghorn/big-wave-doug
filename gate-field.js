// Experimental forward diffraction of the 11.65 s ocean swell at Crissy.
// One stationary field per tide. Local wind sea and the three bound pairs
// keep their original spectrum. No solve is tied to the player's position.
import {transects,shoals,presidioDepth} from './open-depth.js';
import {wavenumber,stride} from './shoaling.js';
import {city,marin} from './strait.js';
import {smooth} from './math.js';
const {min,max,sqrt,tanh,sinh,sin,cos,hypot,round,floor}=Math;
export const gateGrid={nx:321,nz:241,step:15,x:-5220,z:-3000};
const fieldWidth=6;
export const gateSize=fieldWidth*gateGrid.nx*gateGrid.nz;

// At fixed absolute frequency K(q) is the along-strait wavenumber for
// squared transverse wavenumber q. Fit k − Dq / (1 − BDq) through q².
// The denominator at zero current reduces to 1 − q/(4k²).
function axial(w,h,U){
 let k=wavenumber(w,h);
 for(let i=0;i<16;i++){
   const t=tanh(k*h),sigma=sqrt(9.81*k*t),cg=.5*sigma/k*(1+2*k*h/sinh(2*k*h)),group=cg+U;
   if(!(group>0))return null;
   const err=sigma+U*k-w;
   if(Math.abs(err)<1e-11){
     const D=cg/(2*k*group);
     const curvature=(9.81*h*(1-t*t)-9.81*h*k*h*t*(1-t*t)-cg*cg)/sigma;
     const E=(cg*(D/(2*k*k)-1/(8*k**3))+.5*curvature*(.5/k-D)**2)/group;
     return {k,D,B:E/(D*D),gain:sqrt(sigma/group),limit:min(.39*h,.446*t/k),
       bound:k*(3-t*t)/(4*t*t*t)};
   }
   k-=err/group;
   if(!(k>0))return null;
 }
 return null;
}
function transect(c,x){
 const {start,step}=transects.crissy;
 const u=(x-start)/step,j=floor(u),v=u-j,q=1-v;
 const t=c.table,p=j*stride;
 const at=i=>(q**3*t[p+i-stride]+(4-6*v*v+3*v**3)*t[p+i]+
   (4-6*q*q+3*q**3)*t[p+i+stride]+v**3*t[p+i+stride*2])/6;
 return {phase:at(0),a:at(1),b:at(2),h:at(3)};
}
// A smooth absorbing region behind the two mapped shores. No specular
// wall or reflected field. Small piers fall below the coarse grid.
function shoreline(line,x){
 for(let i=1;i<line.length;i++){
   const [a,b]=line[i-1],[d,e]=line[i];
   if(a<=x&&x<=d)return b+(e-b)*(x-a)/(d-a);
 }
 if(line===marin)return -Infinity; // Open north of the point.
 throw Error('Gate solve outside strait');
}
function strip(n){
 const array=()=>new Float64Array(n);
 return {n,X:array(),Y:array(),D:array(),B:array(),cn:array(),sn:array(),
   a:array(),b:array(),u:array(),v:array()};
}
// Symmetric shared-face L = div(D grad), acting on complex action flux.
// Cayley step for H = (I+LB)^−1 L, with half carrier rotations either side.
function advance({X,Y,D,B,cn,sn,u,v,a,b},dx,dy,first,n){
 const q=.5/(dy*dy),h=dx/2;
 let l=0;
 for(let i=first;i<n;i++){
   const j=i>first?i-1:i,m=i<n-1?i+1:i,r=m===i?0:q*(D[i]+D[m]);
   const dl=l*B[j],el=-l*h,du=r*B[m],eu=-r*h;
   const px=1-(r+l)*B[i]-(i>first?dl*a[j]-el*b[j]:0);
   const py=(r+l)*h-(i>first?el*a[j]+dl*b[j]:0);
   const fx=-dx*(l*(Y[j]-Y[i])+r*(Y[m]-Y[i]))-(i>first?dl*u[j]-el*v[j]:0);
   const fy= dx*(l*(X[j]-X[i])+r*(X[m]-X[i]))-(i>first?dl*v[j]+el*u[j]:0);
   const inv=1/(px*px+py*py);
   a[i]=(du*px+eu*py)*inv;b[i]=(eu*px-du*py)*inv;
   u[i]=(fx*px+fy*py)*inv;v[i]=(fy*px-fx*py)*inv;
   l=r;
 }
 for(let i=n-1;i>=first;i--){
   u[i]-=i+1<n?a[i]*u[i+1]-b[i]*v[i+1]:0;
   v[i]-=i+1<n?a[i]*v[i+1]+b[i]*u[i+1]:0;
   const x=X[i]+u[i],y=Y[i]+v[i];
   X[i]=x*cn[i]-y*sn[i];Y[i]=x*sn[i]+y*cn[i];
 }
}
// Convert regularly sampled residuals to interpolating cubic B-spline
// controls. Four exterior rows remain zero for a C² match to the old train.
function fit(data,n,m,ds,dt){
 const p=new Float64Array(n);
 for(let i=0;i<n;i++)p[i]=1/(4-(i?p[i-1]:0));
 for(let j=0;j<m;j++)for(let k=0;k<fieldWidth;k++){
   const start=dt*j+k;
   for(let i=0,f=start;i<n;i++,f+=ds)data[f]=(6*data[f]-(i?data[f-ds]:0))*p[i];
   for(let i=n-2,f=start+(n-2)*ds;i>=0;i--,f-=ds)data[f]-=p[i]*data[f+ds];
   for(let i=0;i<4;i++)data[start+i*ds]=data[start+(n-1-i)*ds]=0;
 }
}
// Shared lookup indexed by decimetres. Keep continuous interpolation so
// small changes in depth do not become phase bands in the field.
export function gateSolve(c,U,out,{sub=3,loss=95,extra=2550,buffer=8*loss}={}){
 const {nx,nz,step,x:x0,z:z0}=gateGrid;
 const d=step/sub,w=c.w,ky=c.kz;
 const map=['k','D','B','gain','bound','limit'].map(()=>new Float64Array(1281));
 const [k,D,B,gain,bound,limit]=map;
 for(let i=32;i<=1280;i++){
   const e=axial(w,.1*i,U);
   if(!e)return false;
   k[i]=e.k;D[i]=e.D;B[i]=e.B;gain[i]=e.gain;bound[i]=e.bound;limit[i]=e.limit;
 }
 const inlet=x0-555,entry=transect(c,inlet),incident=axial(w,entry.h,U);
 const scale=entry.a/incident.gain;
 const margin=round(extra/d),n=(nz-1)*sub+2*margin+1,start=z0-margin*d;
 const s=strip(n),{X,Y}=s;
 const outside=shoreline(marin,inlet),inside=shoreline(city,inlet);
 // Each shelf Gaussian separates into longitudinal and transverse factors.
 const banks=shoals.map(([cx,cz,rx,rz,dh])=>{
   const rows=new Float64Array(n);
   for(let j=0;j<n;j++)rows[j]=10*dh*Math.exp(-(((start+j*d-cz)/rz)**2));
   return {cx,rx,rows};
 });
 const bed=(x,out,lo,hi)=>{
   out.fill(130,lo,hi);
   for(const {cx,rx,rows} of banks){
     const wx=Math.exp(-(((x-cx)/rx)**2));
     for(let j=lo;j<hi;j++)out[j]+=wx*rows[j];
   }
   for(let j=lo;j<hi;j++)out[j]+=10*presidioDepth(x,start+j*d);
 };
 const levels=new Float64Array(n);
 for(let j=0;j<n;j++){
   const z=start+j*d,weight=smooth(min(j,n-1-j)*d/510)*smooth(min(z-outside,inside-z)/loss);
   X[j]=weight*cos(ky*z);Y[j]=weight*sin(ky*z);
 }
 const sample=(a,i,r)=>a[i]+(a[i+1]-a[i])*r;
 let diff=entry.phase,enter=0,exit=0,absorbed=0,broken=0,peak=0;
 for(let j=0;j<n;j++)enter+=X[j]**2+Y[j]**2;
 let prevLo=0,prevHi=n,tailLoss=0;
 out.fill(0);
 const last=(nx-1)*sub+round((x0-inlet)/d);
 for(let m=1;m<=last;m++){
   const x=inlet+m*d,mid=x-d*.5;
   const north=shoreline(marin,mid),south=shoreline(city,mid);
   const ref=transect(c,x).phase;
   const carrier=(ref-diff)/d;
   diff=ref;
   // Stop far inside the absorbing strip. Keep its entire resolved
   // residual in the budget, distinct from physical breaking losses.
   const lo=max(0,floor((north-buffer-start)/d)),hi=min(n,1+round((south+buffer-start)/d));
   for(let j=prevLo;j<lo;j++){
      tailLoss+=X[j]**2+Y[j]**2;
      X[j]=Y[j]=0;
   }
   for(let j=hi;j<prevHi;j++){
      tailLoss+=X[j]**2+Y[j]**2;
      X[j]=Y[j]=0;
   }
   prevLo=lo;prevHi=hi;
   bed(mid,levels,lo,hi);
   for(let j=lo;j<hi;j++){
     const z=start+j*d,level=levels[j],i=floor(level),r=level-i;
     if(i<32||i>=1280)return false;
     s.D[j]=sample(D,i,r);s.B[j]=sample(B,i,r);
     const phase=(sample(k,i,r)-carrier)*d*.5;
     const dry=smooth(max(north-z,z-south)/loss);
     const atten=dry>0?Math.exp(-dry*d/(loss*.6)):1;
     const a=s.cn[j]=cos(phase)*atten,b=s.sn[j]=sin(phase)*atten;
     const xr=X[j],xi=Y[j];
     X[j]=a*xr-b*xi;Y[j]=b*xr+a*xi;
     if(dry>0)absorbed+=(xr*xr+xi*xi)*(1-atten*atten);
   }
   advance(s,d,d,lo,hi);
   bed(x,levels,lo,hi);
   const save=(m-last)%sub===0&&x>=x0;
   const row=save?transect(c,x):null,center=save?axial(w,row.h,U).k:0;
   const tx=save?smooth((min(x-x0,x0+(nx-1)*step-x)-105)/525):0;
   for(let j=lo;j<hi;j++){
     const z=start+j*d,level=levels[j],i=floor(level),r=level-i;
     if(i<32||i>=1280)return false;
     const norm=X[j]**2+Y[j]**2;
     if(z<north||z>south){
       const a=s.cn[j],b=s.sn[j],wet=a*a+b*b;
       absorbed+=norm*(1-wet)/wet;
     }
     const mult=scale*sample(gain,i,r),cap=sample(limit,i,r);
     if(norm*mult*mult>cap*cap){
       broken+=norm-(cap/mult)**2;
       const f=cap/(sqrt(norm)*mult);X[j]*=f;Y[j]*=f;
     }
     if(!save||j<margin||j>=n-margin||(j-margin)%sub)continue;
     const a=cos(ky*z),b=sin(ky*z);
     const ar=mult*(X[j]*a+Y[j]*b),ai=mult*(Y[j]*a-X[j]*b);
     const mag=hypot(ar,ai),q=min(sample(bound,i,r),.25/max(mag,1e-9));
     const f=tx*smooth((min(z-z0,z0+(nz-1)*step-z)-105)/480);
     peak=max(peak,mag);
     const p=(round((x-x0)/step)*nz+(j-margin)/sub)*fieldWidth;
     out[p]=f*(ar-row.a);out[p+1]=f*ai;
     out[p+2]=f*((ar*ar-ai*ai)*q-row.b);out[p+3]=f*2*ar*ai*q;
     out[p+4]=f*(level/10-row.h);
     out[p+5]=f*(sample(k,i,r)-center);
   }
 }
 for(let j=0;j<n;j++)exit+=X[j]**2+Y[j]**2;
 fit(out,nz,nx,fieldWidth,nz*fieldWidth);
 fit(out,nx,nz,nz*fieldWidth,fieldWidth);
 return {enter:enter*d,exit:exit*d,absorbed:absorbed*d,broken:broken*d,peak,
   tailLoss:tailLoss*d,error:(enter-exit-absorbed-broken-tailLoss)/enter};
}
