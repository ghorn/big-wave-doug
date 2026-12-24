import {sceneryRandom} from './random.js';
// Meter-scale landmarks in the same floating origin as the rider.
// One indexed draw with a vertex colour palette. Geometry is built
// once on first visiting the Gate. Land and bridge never follow yaw.
import * as T from './vendor/three.module.min.js';
import {daylight} from './daylight.js';
import {span,city,marin,angel,rock,island,project} from './strait.js';
const {PI,sin,cos,sqrt,max,min}=Math;
function landscape(){
  const positions=[],paints=[],indices=[],palette=new Map();
  const random=sceneryRandom(732);
  function paint(hex,f,count){
    if(!palette.has(hex))palette.set(hex,[hex>>16,(hex>>8)&255,hex&255]);
    const p=palette.get(hex);
    for(let i=0;i<count;i++)paints.push(p[0]*f/255,p[1]*f/255,p[2]*f/255);
  }
  function tri(a,b,c,hex,f=1){
    const i=positions.length/3;
    positions.push(...a,...b,...c);paint(hex,f,3);
    indices.push(i,i+1,i+2);
  }
  function quad(a,b,c,d,hex,f=1){
    const i=positions.length/3;
    positions.push(...a,...b,...c,...d);paint(hex,f,4);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  /** @param {number[]} point Horizontal [x,z] coordinates in the launch frame. */
  const at=(point,y)=>[point[0],y,point[1]];
  const axis=(x,z)=>[x,z];
  function block(x,z,y,w,d,h,color,frame=axis,roof=color){
    const corner=(a,b)=>frame(x+w*a/2,z+d*b/2);
    const p=[corner(-1,-1),corner(1,-1),corner(1,1),corner(-1,1)];
    const low=p.map(v=>at(v,y)),high=p.map(v=>at(v,y+h));
    for(let j=0;j<4;j++){
      const k=(j+1)%4;
      quad(low[j],low[k],high[k],high[j],color,[.90,.8,.74,1][j]);
    }
    quad(...high,roof,1.12);
    quad(...low,color,.53);
  }
  const iron=0xd64c29,rust=0x9d321b,steel=0x672923;
  function beam(x,y,u,v,z,w,color){
    const a=(t,h)=>at(span(t,z),h),r=w/2;
    const length=Math.hypot(u-x,v-y);
    const dx=-(v-y)*r/length,dy=(u-x)*r/length;
    quad(a(x+dx,y+dy),a(x-dx,y-dy),a(u-dx,v-dy),a(u+dx,v+dy),color);
    // Second face visible along the span and from below.
    quad(at(span(x,z-r),y),at(span(x,z+r),y),at(span(u,z+r),v),at(span(u,z-r),v),color,.82);
  }
  // Continue the deck into the Presidio. Keep the road nearly level on
  // the approach past the anchorage at Fort Point.
  const road=u=>76-9*(min(Math.abs(u),1050)/1050)**2;
  // Low-sided irregular volumes share the same vertex-colour batch.
  function mound(x,y,z,rx,h,rz,color,n=5){
    // Share the irregular ring vertices. Darken the foot and the
    // leeward face so small crowns read as clusters from far away.
    const k=positions.length/3;
    positions.push(x+rx*(random()-.5),y+h,z+rz*(random()-.5),x,y-.71*h,z);
    paint(color,1.19,1);paint(color,.52,1);
    const a=random()*PI;
    for(let i=0;i<n;i++){
      const t=a+2*PI*i/n,r=.82+.35*random();
      positions.push(x+r*rx*cos(t),y+h*(.22+.18*cos(3*t)),z+r*rz*sin(t));
      paint(color,.83+.16*sin(t-.25)+.12*random(),1);
      const p=k+2+i,q=k+2+(i+1)%n;
      indices.push(p,q,k,q,p,k+1);
    }
  }
  function grove(x,z,y,r,count,scale){
    for(let i=0;i<count;i++){
      const dx=(random()-.5)*r,dz=(random()-.5)*r*.58;
      const h=scale*(.55+.58*random());
      mound(x+dx,y-h*.35,z+dz,h*(.73+.55*random()),h,h*.83,random()>.5?0x3d5746:0x526749,5);
    }
  }
  for(const sign of [-1,1]){
    const u=640*sign;
    block(u,0,-6,75,39,15,0x514e46,span);
    block(u,0,9,59,29,6,0xb2aaa1,span);
    if(sign>0)block(983,0,-6,57,44,69,0x978173,span);
    for(let side of [-1,1]){
      for(let k=0;k<5;k++){
        const y=15+k*42.4,w=13-k;
        block(u,side*(22-k*1.38),y,w,11.2-k*.72,42.7,iron,span);
        for(let v of [-1,1]){
          block(u+v*(w*.5),side*(22-k*1.38),y,1,6.4,42.8,rust,span);
          block(u+v*(w*.5),side*(22-k*1.38)+3,y,1.35,.74,42.8,iron,span);
        }
      }
      block(u,side*16.5,226,9,8,3,0xf77437,span);
    }
    for(const y of [25,52,80,115,150,184,217]){
      const width=48-y*.061;
      block(u,0,y,8,width,8.6,rust,span);
      block(u,0,y+7.8,9,width,.96,iron,span);
      block(u,0,y-.53,9,width,1.1,iron,span);
    }
    for(let j=0;j<(sign<0?13:5);j++){
      const t=sign*(1060+j*58);
      if(sign<0&&j<4)continue; // clear the fort and its seawall
      for(const side of [-1,1]){
        block(t,side*10,0,4,3,63,rust,span);
        for(let k=0;k<3;k++){
          const a=at(span(t,side*10),k*20),b=at(span(t,-side*10),20+k*20);
          quad(a,b,[b[0],b[1]+1,b[2]],[a[0],a[1]+1,a[2]],iron);
        }
      }
      block(t,0,58,6,25,4,iron,span);
    }
  }
  function cable(u){
    const a=Math.abs(u);
    if(u<-640){
      // Cables pass over the two concrete pylons astride the fort,
      // then drop to the anchorage under the approach.
      const t=(a-640)/(1127.5-640);
      return t<1?226-149*t-66*t*(1-t):77-.089*(a-1127.5)-.49*max(0,a-1224.5);
    }
    const t=(a-640)/343;
    return a<=640?83+143*(a/640)**2:226-176*t-85*t*(1-t);
  }
  for(let i=-122;i<86;i++){
    const x=15.24*i,u=x+15.24,y=road(x),v=road(u);
    block((x+u)/2,0,y-3,15.26,27.5,3,steel,span,0x59535a);
    for(const side of [-1,1]){
      const z=side*13.72;
      beam(x,y,u,v,z,1.5,iron);beam(x,y-8,u,v-8,z,1.1,rust);
      beam(x,y-7,u,v,z,.56,iron);beam(x,y,u,v-7,z,.56,rust);
      if(i%3===0&&side>0){
        beam(x,y,x,y+6.5,z,.48,steel);
        block(x,z,y+6.36,1.4,1.9,.55,0xf3c683,span);
      }
      if((x+u)/2<=983&&(x+u)/2>=-1275){
        beam(x,cable(x),u,cable(u),z,1.35,iron);
        if(cable(x)>y)beam(x,y,x,cable(x),z,.46,rust);
      }
    }
  }
  // The anchorage housing sits behind Fort Point on land. The S1
  // and S2 piers shoulder the deck to either side of the brick fort.
  block(-1291,0,0,111,36,41,0xb9a892,span);
  for(const a of [-1127.5,-1224.5]){
    block(a,0,1,15,38,61,0xb7ab94,span);
    for(const side of [-1,1]){
      block(a,side*16,2,16,7,cable(a)-1,0xb3a28b,span);
      block(a,side*16,cable(a),14,6,3,0x9e907a,span);
      for(const t of [-1,1])block(a+t*6,side*19.5,2,1.7,1,cable(a)-2,0xd4c2a8,span);
    }
  }
  // The 97 m steel arch rises directly over the old brick fort.
  for(const side of [-1,1]){
    const arch=i=>7+42*(1-(i/10)**2);
    for(let i=-10;i<10;i++){
      const a=-1176+4.85*i,b=a+4.85,z=side*11.1;
      const h=arch(i),k=arch(i+1);
      beam(a,h,b,k,z,1.5,iron);beam(a,h+5,b,k+5,z,1.3,iron);
      beam(a,h,b,k+5,z,.86,rust);
      if(i%2===0){
        beam(a,h,a,59,z,1.04,iron);
        beam(a,h+5,a+9.7,59,z,.8,iron);
      }
    }
  }
  // Shore-to-ridge strips are layered to retain depth from both sides.
  function hills(path,side,H,color,rough){
    let prev;
    for(let i=1;i<path.length;i++){
      const [x0,z0]=path[i-1],[x1,z1]=path[i];
      const count=Math.max(2,Math.ceil(Math.hypot(x1-x0,z1-z0)/48));
      for(let k=0;k<=count;k++){
        const t=k/count,x=x0+(x1-x0)*t,z=z0+(z1-z0)*t;
        const bluff=path===city;
        const height=bluff?14+87*max(0,min(1,(-x-825)/1130)):H;
        const high=height*(.78+.17*sin(.0034*x)+.14*sin(.0013*x)+.055*sin(.014*x)+.068*random());
        const p=[-6,0,9,85,251,550,825,1670].map((v,j)=>{
          const reach=Math.max(0,v)*side;
          const fort=bluff&&Math.abs(x+2318)<78;
          let y=[-9,1.65,4,fort?5:max(5,high*.19),high*.57,high*.9,high,high*.38][j];
          if(path===marin){
            // Roadcut into the north anchorage behind Lime Point.
            const d=Math.abs(x+2557+.127*(reach-32));
            const cut=max(0,min(1,(195-d)/119));
            const bench=[-9,2,5,18,42,72,185,230][j];
            y-=cut*max(0,y-bench);
          }
          return [x+(random()-.5)*rough*j,y+random()*rough*.26,z+reach];
        });
        if(prev)for(let j=1;j<p.length;j++){
          const rocky=path===marin||path===angel||bluff&&x<-2150;
          const c=j===1?0x56585b:j===2?(rocky?0x796953:0xdfbf8d):j===3?(bluff?0x797f62:0x776f50):color;
          const f=.88+.085*sin(x*.014+j*.16)+.075*random();
          tri(prev[j-1],prev[j],p[j],c,f);
          tri(prev[j-1],p[j-1],p[j],c,f+.025);
        }
        if(path===marin&&x>-4860||bluff&&x<-1660&&x>-3260){
          mound(x,-3,z,17+random()*20,5+random()*8,7+random()*6,0x65604f,4);
          const [tx,ty,tz]=p[random()>.46?4:3];
          if(random()<.4)grove(tx,tz,ty-3,36,5,10);
        }
        prev=p;
      }
    }
  }
  hills(city,1,93,0x687660,3);
  hills(marin,-1,290,0x817e5c,11);
  hills(angel,-1,231,0x647559,8);
  hills([[-4900,-6120],[-1900,-7130],[400,-6400],[2600,-6780],[4300,-7010],[9400,-8700]],-1,550,0x446078,14);
  hills([[8150,-11200],[11200,-5200],[13400,0],[14400,9100]],-1,392,0x5b6775,11);
  // Mainland silhouettes behind the Presidio and Telegraph Hill.
  for(const [x,z,h,r] of [[-670,2800,245,1750],[-1300,4900,304,2400],[2950,1220,78,660],[3940,655,86,327]]){
    for(let i=0;i<34;i++){
      const p=t=>[x+r*t,10+h*(1-t*t)*(.95+.048*sin(13*t)),z+180*t];
      const a=p(i/17-1),b=p((i+1)/17-1);
      quad(a,b,[b[0],0,b[2]],[a[0],0,a[2]],0x586957,.85+.1*random());
    }
  }
  // Fort Point with alternating gun embrasures and pale granite trim.
  block(-1156,1,1,68,65,19,0xa45938,span,0x563d32);
  for(const h of [5,11,16]){
    for(let i=0;i<13;i++){
      const u=-1186+i*5;
      for(const side of [-1,1]){
        const z=1+side*32.6;
        quad(at(span(u-.7,z),h),at(span(u+.7,z),h),at(span(u+.7,z),h+2.3),at(span(u-.7,z),h+2.3),0x352e2c);
      }
    }
    for(let k=0;k<8;k++)block(-1121.9,-28+k*8,h,.32,2,1.2,0x372b2a,span);
  }
  block(-1156,1,18.4,69.3,66,1.4,0xe5c08a,span);
  for(let k=0;k<4;k++)block(-1156+33.5*(k>1?1:-1),1+32*(k%2?1:-1),1,1.6,1.8,19,0xdab790,span);
  // The low airfield hangars and the red-roofed Presidio.
  for(let i=0;i<9;i++){
    const x=-1810+98*i,z=181+46*i;
    block(x,z,1,69,56,14,0xd4c8ac,axis,0x993f32);
    block(x,z-28,3,52,1,9,0x696965);
    grove(x+40,z-36,6,48,6,17);
  }
  for(let i=0;i<20;i++)grove(-1400+109*i,290+15*i,7,140,8,17);
  for(let i=0;i<19;i++)grove(650+83*i,368,7,95,7,13);
  // Pale roofs over the marina, in front of the taller downtown core.
  for(let i=0;i<11;i++){
    const x=623+i*52,z=408+20*random();
    block(x,z,2,41,46,10,0xd5c4b2,axis,0xa45d46);
    block(x,z-23,6,31,1,3,0x6f7473);
  }
  // Breakwater, low yacht clubhouse and a forest of slender masts.
  block(1390,146,0,810,6,3,0x756c63);
  for(const x of [869,1790]){
    block(x,176,1,60,37,10,0xf4eddb,axis,0x864a38);
    block(x,156,6,53,4,3,0x4b6673);
    block(x,176,11,34,28,4,0xece9d7,axis,0x986550);
  }
  for(let i=0;i<45;i++){
    const x=978+random()*744,z=163+86*random(),h=17+16*random();
    tri([x-.6,2,z],[x+.6,2,z],[x,h,z],0x6a7172);
    if(i%3===0)tri([x,h,z],[x,h-1.5,z],[x-4,h-1,z],i%2?0xe36632:0xfffbf4);
  }
  for(let i=0;i<270;i++){
    const x=610+3000*random(),z=630+random()*1850;
    const rise=56*Math.exp(-(((x-2940)/590)**2+((z-1180)/510)**2));
    const h=13+random()*24+rise,w=31+32*random();
    block(x,z,0,w,53,h,random()<.35?0xbba69a:0xd3c8b5,axis,0x96715b);
    if(i%3===0)for(let k=0;k<3;k++){
      const a=h-k*4-4;
      quad([x-w*.4,a,z-27],[x+w*.4,a,z-27],[x+w*.4,a+1.8,z-27],[x-w*.4,a+1.8,z-27],0x73808c);
    }
  }
  for(let i=0;i<125;i++){
    const x=3380+1360*random(),z=1910+random()*1320;
    const h=57+random()*125,w=44+38*random(),glass=random()<.58;
    const color=glass?0x63839d:0xb1b3ad;
    block(x,z,0,w,60,h,color);
    if(random()<.38)block(x,z,h,w*.65,43,9,color);
    if(glass)quad([x-w*.5-1,24,z-10],[x-w*.5-1,h,z-10],[x-w*.5-1,h,z-4],[x-w*.5-1,24,z-4],0xdbe7ea);
  }
  // The pyramid, Salesforce, Coit Tower, and the Palace of Fine Arts.
  function tower(lat,lon,b,h,w,color,layers,shape){
    const [x,z]=project(lat,lon);
    for(let i=0;i<layers;i++){
      const width=w*shape(i/layers);
      block(x,z,b+i*h/layers,width,width,h/layers+.1,color);
    }
  }
  tower(37.7952,-122.4028,7,260,56,0xe6dfcc,24,t=>1-.95*t);
  tower(37.78974,-122.39694,4,326,71,0x99b4cb,15,t=>1-.48*t*t);
  tower(37.8024,-122.4058,84,64,17,0xf4e4cc,6,t=>t>.79?1.15:.85);
  const [px,pz]=project(37.8029,-122.4484);
  for(let i=0;i<10;i++){
    const a=PI*i/5;
    block(px+19*sin(a),pz+19*cos(a),4,6,6,33,0xcfa876);
  }
  block(px,pz,31,45,45,6,0xd8aa74);
  tower(37.8029,-122.4484,37,17,44,0xa56446,7,t=>sqrt(1-t*t));
  // Alcatraz, its cellhouse roof, lighthouse and waterfront.
  const frame=(x,z)=>[rock[0]+.745*x-.667*z,rock[1]+.667*x+.745*z];
  // Use shared rings so irregularities on the cliffs never open cracks.
  const cliff=island.map(([x,z])=>{
    const point=(f,h)=>[rock[0]+f*(x-rock[0]),h,rock[1]+f*(z-rock[1])];
    return [point(1,-6),point(1,1.8),point(.96,5+random()*5),
      point(.91,10+random()*8),point(.77,21+random()*7),
      point(.64,33+random()*4),point(.43,39),point(0,40)];
  });
  const strata=[0x615849,0x897966,0xb9ab91,0x877753,0x8d9064,0x737e55,0x738153];
  for(let i=0;i<cliff.length;i++){
    const a=cliff[i],b=cliff[(i+1)%cliff.length];
    for(let j=0;j<strata.length;j++){
      const f=.8+.23*random();
      tri(a[j],b[j],a[j+1],strata[j],f);
      tri(a[j+1],b[j],b[j+1],strata[j],f+.045);
    }
    for(let k=0;k<4;k++){
      const [x,,z]=a[1].map((v,l)=>v+(b[1][l]-v)*k*.25);
      mound(x,-1,z,3+4*random(),2+4.5*random(),3+4*random(),random()<.4?0x655948:0x8c8173,4);
    }
    if(i%3!==0){
      const [x,y,z]=a[3];
      grove(x,z,y,14,5,6);
    }
    if(i>=8&&i<=25||i>=39){
      const [x,y,z]=a[4];
      grove(x,z,y,21,5,10+7*sin(i*.5));
    }
  }
  block(-27,1,34,146,45,21,0xe7daca,frame,0x837567);
  for(const side of [-1,1]){
    // Window bands are only two faces per aperture.
    const q=(x,h)=>at(frame(x,1+side*22.6),h);
    for(let i=-91;i<38;i+=4)for(const h of [43,47,51]){
      quad(q(i,h),q(i+2,h),q(i+2,h+2),q(i,h+2),0x41484a);
    }
    for(let k=0;k<4;k++)block(-83+k*35,1+side*22,38,2,2,17.4,0xe1d8c6,frame);
    block(-27,1+side*22,54,147,2,1.4,0xe7decd,frame);
  }
  for(let i=0;i<11;i++)block(-91+i*12,0,55,4,8,1.2,0xb7ac9b,frame);
  block(-99,4,32,26,50,14,0xc4b7a5,frame);
  block(-163,6,16,54,43,16,0xbeb5a2,frame,0x71665a);
  block(-177,-12,9,49,23,13,0xc8b39b,frame);
  block(-130,53,10,73,14,13,0xcdbea8,frame);
  block(-40,62,21,111,5,6,0xbda685,frame);
  block(-29,61,30,98,8,3,0xbdb19d,frame);
  block(-98,54,25,52,9,9,0xb7a999,frame);
  for(let k=0;k<8;k++){
    block(-81+k*13,55,28,3,5,7,0xab9e87,frame);
  }
  block(-133,44,28,34,11,8,0xe4d5bf,frame,0x7a635b);
  for(let i=0;i<8;i++)block(-147+i*4,50,32,1.5,1,2,0x494338,frame);
  block(133,-10,18,57,48,17,0xb59e81,frame);
  for(let i=0;i<6;i++)block(85+i*7,17,36,3,4,4+random()*4,0xb07654,frame);
  // The wharf on the sheltered side.
  block(33,-83,6,119,15,9,0xc5aa8c,frame);
  block(93,-74,2,33,26,14,0xb6825f,frame);
  block(136,-66,1,93,7,3,0x776359,frame);
  for(let i=0;i<17;i++)block(94+i*5,-67,-3,1,6,7,0x4c4338,frame);
  // Water tank on four cross-braced legs above the old exercise yard.
  const [tx,tz]=frame(-119,-32);
  for(const side of [-1,1]){
    for(const dir of [-1,1]){
      block(tx+dir*4,tz+side*4,30,.65,.65,20,0x908e89);
      const x=tx+dir*4,z=tz+side*4,u=tx-dir*4;
      quad([x,33,z],[u,49,z],[u,50,z],[x,34,z],0x9b968b);
    }
  }
  for(let k=0;k<12;k++){
    const p=(i,h,r)=>[tx+r*cos(i*PI/6),h,tz+r*sin(i*PI/6)];
    quad(p(k,50,6),p(k+1,50,6),p(k+1,59,6),p(k,59,6),0xd8d7ce,.82+.17*sin(k*.52));
    tri(p(k,50,6),p(k+1,50,6),p(k,46,0),0x7b7772);
    tri(p(k,59,6),p(k+1,59,6),p(k,60,0),0xbebcaf);
  }
  tower(37.82625,-122.42217,35,28,6,0xf9f0dc,7,t=>1.14-.44*t);
  tower(37.82625,-122.42217,63,4,6,0x252931,1,()=>1);
  tower(37.82625,-122.42217,66,1,8,0x936b55,1,()=>1);
  const g=new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('paint',new T.Float32BufferAttribute(paints,3));
  return g;
}
export function gateScene(scene,uniforms){
  const mesh=new T.Mesh(landscape(),new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:daylight+`
      attribute vec3 paint;
      varying vec3 colour;
      uniform vec3 sun;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        vec3 eye=p.xyz-cameraPosition;
        float d=length(eye);
        vec3 ray=eye/d;
        float haze=1.-exp(-d*.000104);
        colour=mix(landLight(paint,ray,sun),airLight(ray,sun),haze*.83);
        vec4 q=viewMatrix*p;
        // Preserve each landmark's angular size outside the short
        // surf camera frustum. Only compress depth beyond the water grid.
        gl_Position=projectionMatrix*q;
        if(-q.z>500.)gl_Position.z=gl_Position.w*(1.-.00011*500./(-q.z));
      }`,
    fragmentShader:`varying vec3 colour;
      void main(){gl_FragColor=vec4(colour,1.);}`
  }));
  mesh.frustumCulled=false;
  mesh.renderOrder=-2;
  scene.add(mesh);
  return mesh;
}
