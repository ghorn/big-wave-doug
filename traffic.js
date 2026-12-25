import {seededRandom as random} from './random.js';
// A cosmetic lineup. Positions are in metres in the fixed beach frame,
// independent of board controls, seeded once each time a set comes in.
import * as T from './vendor/three.module.min.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {runAt,section} from './shape.js';
import {swell} from './swell.js';
import {craftWakes,patrolPath,profiles,wakeRoom} from './craft-wake.js';
import {towCourse} from './equipment.js';
import {solar} from './daylight.js';
const {abs,max,min,cos,sin,sqrt,PI}=Math;
const V=(...a)=>new T.Vector3(...a);
const black=0x111d29,ink=0x22354a,white=0xfff6df,amber=0xffb416,red=0xf44423;
const bright=[red,amber,0x2cbfcd,0xf27d8c,0xcff63f,white,0x3764d4];
const boards=[white,0xffc543,0xe04032,0xe7f6f3,0x64e3d5,0xfaf8e8,0xfdf7ed];
const suit=new T.MeshLambertMaterial({vertexColors:true});

// Crowd densities and traffic odds are art direction, not survey data.
// Min/max waiting, chance of skis, max skis, chance of aircraft.
const sites={
  blacks:[6,13,.10,1,.045],swamis:[9,17,.04,1,.025],
  nazare:[0,0,.92,4,.66],jaws:[0,2,.97,4,.68],mavericks:[3,7,.93,3,.53],
  wedge:[2,6,.13,1,.08],pipeline:[8,16,.40,2,.17],teahupoo:[6,11,.82,3,.31]
};
export function lineup(id,seed,tow=false){
  const r=random(seed),[lo,hi,skis,count,flight]=sites[id]??sites.blacks;
  const n=lo+Math.floor((hi-lo+1)*r()),m=r()<skis?1+Math.floor(count*r()):0;
  const people=[];
  const jets=id==='jaws'&&m?Math.max(2,m):m;
  // Form two loose, offset ranks straddling Doug. Leave an open channel
  // for the drop. Nobody in this group paddles for the incoming swell.
  for(let i=0;i<n;i++){
    const flank=i%2?1:-1,row=i%4>1;
    const x=flank*(3.71+(i<2?1.2:1.39)*r()+Number(row)*1.63+Math.floor(i/4)*4.46);
    const z=(row?-5.65:.96)+(row||i>1?3.3:2.21)*(r()-.5);
    // +X is the model nose. World forward is (cos a, 0, -sin a).
    // Line up for the shoreward drop (+Z), fanning toward the shoulders.
    const facing=-PI/2+.18*flank+.78*(2*r()-1);
    people.push({kind:'surfer',x,z,angle:facing,phase:r()*6.28,
      seated:i===0||r()<.61,scale:.94+.14*r(),seed:r()*4294967296});
  }
  // Leave the outermost board room for its length, the ski and its
  // stern spray. These are artistic patrol lanes in metres. The tow
  // arrives from -X and heads diagonally shoreward (+Z), so send the
  // two sides of the patrol past opposite sides of its approach.
  const lane=people.reduce((width,p)=>max(width,abs(p.x)+10),24);
  for(let i=0;i<jets;i++){
    const side=i%2?1:-1,far=id==='nazare'||id==='jaws',channel=(i>>1);
    const x=side*((far?37:lane)+5*r()+channel*13);
    const z=tow?-side*((side<0?32:11)+5*r()+channel*10):
      side*((far?11:4)+4.1*r()+channel*10);
    const angle=(side>0?0:PI)+(tow?1:side)*(.04+.12*r());
    people.push({kind:'ski',x,z,angle,
      speed:2.3+channel*2+1.7*r(),phase:r()*6.28,seed:r()*4294967296});
  }
  if(r()<flight){
    const far=id==='nazare'||id==='jaws';
    people.push({kind:'helicopter',x:far?46:-44,z:far?-12:-49,
      height:far?44+r()*3:(id==='mavericks'?24:19)+r()*2.5,angle:far?PI:-.31+.18*r(),
      speed:far?12:9,phase:r()*6.28,seed:r()*4294967296});
  }
  return people;
}

// Join elliptic rings into one indexed, vertex-coloured mesh per craft.
// Length runs along +X. End faces are tapered down to a small point.
function model(){
  const v=[],c=[],ix=[],rgb=new T.Color(),vert=V(),q=new T.Quaternion();
  function skin(color,rows,n=10,a,b){
    const offset=v.length/3;
    if(a)q.setFromUnitVectors(V(1,0,0),b.clone().sub(a).normalize());
    for(let j=0;j<rows.length;j++){
      const [x,y,z,ry,rz,paint=color]=rows[j];
      rgb.set(paint);
      for(let k=0;k<n;k++){
        const w=2*PI*k/n;
        vert.set(x,y+ry*cos(w),z+rz*sin(w));
        if(a)vert.applyQuaternion(q).add(a);
        v.push(vert.x,vert.y,vert.z);c.push(rgb.r,rgb.g,rgb.b);
        if(!j)continue;
        const l=offset+(j-1)*n+k,r=offset+(j-1)*n+(k+1)%n;
        ix.push(l,r,l+n,l+n,r,r+n);
      }
    }
  }
  function oval(color,x,y,z,w,h,d){
    skin(color,[-1,-.82,-.4,0,.4,.82,1].map(u=>{
      const b=sqrt(1-u*u);
      return [x+w*u,y,z,h*b,d*b];
    }));
  }
  function rod(color,a,b,r,e=r){
    const p=V(...a),z=V(...b),l=p.distanceTo(z);
    skin(color,[[-r*.41,0,0,0,0],[0,0,0,r,r],[l,0,0,e,e],[l+e*.41,0,0,0,0]],7,p,z);
  }
  function mesh(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(v,3));
    g.setAttribute('color',new T.Float32BufferAttribute(c,3));
    g.setIndex(ix);g.computeVertexNormals();
    return new T.Mesh(g,suit);
  }
  return {skin,oval,rod,mesh};
}
export function rider(a,id){
  const {skin,oval,rod,mesh}=model(),r=random(a.seed),pick=list=>list[Math.floor(r()*list.length)];
  const cold=id==='blacks'||id==='swamis'||id==='mavericks';
  const motor=a.kind==='ski',sit=a.seated||motor;
  const tone=pick([0xab6143,0xe89968,0xf1b281,0x884832,0xc47c57,0x8c523d]);
  const hair=pick([0x2c1614,0x392821,0x281921,0x91532a,0xe0b05b]);
  const paint=pick(bright),shirt=motor?pick([red,amber]):cold?pick([ink,black,0x223842,black]):r()<.53?tone:paint;
  const shorts=cold||motor?black:pick(bright),hat=motor||r()<.28;
  const deck=motor?pick([red,white,amber]):pick(boards);
  if(motor){
    skin(black,[[-1.52,.12,0,0,0],[-1.46,.12,0,.16,.53],[-.5,.12,0,.31,.59],
      [.76,.18,0,.36,.55],[1.48,.42,0,.19,.28],[1.7,.54,0,0,0]],12);
    skin(deck,[[-1.49,.26,0,0,0],[-1.44,.27,0,.1,.5],[-.4,.33,0,.15,.56],
      [.6,.41,0,.26,.57],[1.36,.5,0,.18,.35],[1.72,.56,0,0,0]],12);
    oval(ink,-.43,.52,0,.89,.16,.27);oval(black,.72,.7,0,.43,.31,.31);
    oval(deck,.97,.63,0,.43,.17,.36);oval(white,.82,.78,0,.3,.09,.33);
    rod(black,[.51,.95,-.42],[.51,.95,.42],.039);
    rod(black,[.48,.96,0],[.83,.63,0],.065);
    for(const side of [-1,1]){
      rod(white,[-1.34,.26,.5*side],[.73,.34,.57*side],.039);
      rod(black,[-1.43,.35,side*.32],[-1.06,.44,side*.32],.04);
    }
  }else{
    const long=id==='swamis'||id==='mavericks';
    const l=long?1.33:1.03;
    skin(deck,[[-l,.04,0,0,0],[-l*.94,.03,0,.03,.12],[-l*.72,.01,0,.044,.215],
      [-l*.32,0,0,.052,.261],[l*.22,.005,0,.05,.266],[l*.7,.048,0,.043,.198],
      [l*.92,.11,0,.027,long?.128:.08],[l,.144,0,0,0]],12);
    rod(paint,[l*.69,.092,-.193],[l*.69,.092,.193],.026);
    rod(black,[l*.59,.079,-.212],[l*.59,.079,.212],.009);
    rod(ink,[-l*.86,.06,-.165],[-l*.86,.06,.165],.028);
  }
  const h=motor?.62:.02;
  const hip=sit?[-.13,h+.12,0]:[-.1,.145,0];
  const shoulder=sit?[motor?.066:-.04,h+.621,0]:[.391,.322,0];
  const x=shoulder[0],y=shoulder[1];
  oval(shorts,...hip,.173,.114,.158);
  rod(shirt,hip,shoulder,.122,.153);
  oval(shirt,x-.018,y-.072,0,.143,.171,.222);
  if(motor)for(const dy of [.18,.26])oval(black,x-.09,y-dy,0,.16,.025,.17);
  const hx=x+(sit?.062:.177),hy=y+(sit?.174:.109);
  rod(motor?black:tone,shoulder,[hx,hy,0],.072,.069);
  oval(tone,hx,hy,0,.108,.141,.099);oval(tone,hx+.104,hy-.009,0,.022,.022,.025);
  oval(hat?white:hair,hx-.017,hy+.063,0,.124,.104,.113);
  if(hat&&!motor)oval(white,hx+.115,hy+.054,0,.091,.015,.105);
  if(!hat&&r()<.3)oval(hair,hx-.124,hy+.022,.037,.073,.091,.078);
  const panel=cold&&!motor&&r()<.59;
  const panelColor=pick([0x696974,0xd38547,0x2eb3c4,0x607bad,0xa7625a]);
  if(panel)rod(panelColor,[x-.115,y-.084,-.142],[x-.115,y-.084,.142],.039);
  for(const side of [-1,1]){
    oval(tone,hx-.009,hy,side*.096,.027,.035,.011);
    oval(black,hx+.094,hy+.012,side*.041,.011,.008,.014);
    if(panel)rod(panelColor,[x,y-.028,side*.174],[x-.014,y-.104,side*.2],.072,.065);
  }
  for(const side of [-1,1]){
    const knee=motor?[.26,.66,side*.327]:sit?[.18,.01,side*.326]:[-.54,.14,side*.104];
    const foot=motor?[.08,.341,side*.365]:sit?[.06,-.358,side*.343]:[-.944,.139+r()*.09,side*.163];
    const thigh=[hip[0]*.24+knee[0]*.76,hip[1]*.24+knee[1]*.76,knee[2]*.8];
    rod(shorts,[hip[0],hip[1],side*.074],thigh,.093,.086);
    const leg=cold||motor?black:tone;
    rod(leg,thigh,knee,.075,.061);rod(leg,knee,foot,.061,.036);
    oval(motor?black:tone,foot[0]+(sit?.056:-.056),foot[1],foot[2],.105,.047,.045);
    const elbow=motor?[.26,1,side*.298]:sit?[.085,.396,side*.235]:[.152,.245,side*.315];
    const hand=motor?[.497,.956,side*.339]:sit?[.234,.115,side*.222]:[.37,.071,side*.229];
    rod(motor?black:shirt,[x,y-.03,side*.174],elbow,.069,.051);
    rod(cold||motor?ink:tone,elbow,hand,.055,.038);
    oval(motor?black:tone,...hand,.074,.036,.046);
  }
  return mesh();
}

function helicopter(a){
  const {rod,oval,skin,mesh}=model(),glass=0x143047,trim=a.seed%2<1?red:0x094d68;
  skin(white,[[-3,.45,0,0,0],[-2,.29,0,.69,.62],[-.89,.1,0,.95,.944],
    [1,.06,0,.948,.98],[1.85,.01,0,.76,.85],[2.49,-.18,0,.47,.53],[2.76,-.26,0,0,0]],16);
  oval(glass,1.54,.284,0,1.144,.73,.93);
  oval(0x5690a2,1.48,.673,0,.83,.212,.85);
  oval(trim,-.58,1.013,0,1.39,.42,.66);
  oval(trim,.14,-.381,0,2.56,.36,1.009);
  oval(black,1.69,-.926,0,.27,.244,.229);
  rod(white,[-1.26,.13,0],[-7.99,1.04,0],.51,.097);
  rod(trim,[-6.3,.828,0],[-7.93,1.04,0],.211,.126);
  rod(trim,[-7.34,.525,0],[-8.3,2.42,0],.26,.143);
  oval(red,-8.29,2.48,0,.121,.093,.124);
  rod(black,[-7.92,1.3,0],[-7.92,1.3,.29],.11);
  rod(black,[0,1.22,0],[0,1.845,0],.132);
  for(const i of [-1,1]){
    const z=.9*i;
    oval(glass,-.211,.326,z,.668,.423,.1);
    rod(white,[.51,-.106,z],[.392,.817,.707*i],.051);
    rod(ink,[-.848,1.153,.38*i],[-2.08,1.085,.36*i],.177,.142);
    rod(ink,[-1.87,-1.354,z],[1.68,-1.354,z],.057);
    rod(ink,[1.68,-1.354,z],[1.982,-1.174,z],.057,.049);
    for(const j of [-1,1])rod(ink,[.877*j,-.553,.465*i],[1.032*j,-1.34,z],.051);
  }
  const body=mesh();
  for(const tail of [false,true]){
    const rot=model(),length=tail?.99:5.72;
    for(let i=0;i<3;i++){
      const p=i*(PI*2/3);
      const xyz=f=>[length*f*cos(p),0,length*f*sin(p)];
      rot.rod(black,xyz(0),xyz(.9),length*.015,length*.021);
      rot.rod(amber,xyz(.9),xyz(1),length*.021);
    }
    const blade=rot.mesh();
    if(tail)blade.position.set(-7.92,1.3,.325);
    else blade.position.set(0,1.855,0);
    blade.rotation.order='ZXY';
    if(tail)blade.rotation.x=PI/2;
    body.add(blade);
  }
  return body;
}

// Sample the uppermost wet sheet of the rendered mesh, including the
// back of the swell. Waiting surfers have fixed beach coordinates with
// slight drift and bob. Nobody sticks to a travelling curl coordinate.
export function surfaceProbe(mesh,strict=false){
  const g=mesh.geometry,p=g.attributes.position,{widthSegments:nx,heightSegments:ny}=g.parameters;
  const stride=nx+1;
  return (x,z)=>{
    if(strict&&(x<p.getX(0)||x>p.getX(nx)))return NaN;
    let lo=0,hi=nx;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(p.getX(mid)<x)lo=mid;else hi=mid;
    }
    const w=max(0,min(1,(x-p.getX(lo))/(p.getX(hi)-p.getX(lo))));
    let y=-Infinity;
    // Test each triangle of the actual strip, including its diagonal.
    let za=p.getZ(lo),zb=p.getZ(hi),ya=p.getY(lo),yb=p.getY(hi);
    let z0=za+w*(zb-za),y0=ya+w*(yb-ya);
    for(let j=1,i=lo+stride;j<=ny;j++,i+=stride){
      za=p.getZ(i);ya=p.getY(i);
      const zm=za+w*(zb-za),ym=ya+w*(yb-ya);
      zb=p.getZ(i+1);yb=p.getY(i+1);
      const z1=za+w*(zb-za),y1=ya+w*(yb-ya);
      if((z0-z)*(zm-z)<=0&&z0!==zm)y=max(y,y0+(ym-y0)*(z-z0)/(zm-z0));
      if((zm-z)*(z1-z)<=0&&zm!==z1)y=max(y,ym+(y1-ym)*(z-zm)/(z1-zm));
      z0=z1;y0=y1;
    }
    return y;
  };
}

// Short-lived airborne stern spray. Surface wash and the older wave
// pattern are drawn from the fixed-world craft tracks.
export function spray(scene,height,capacity=4,count=138){
  const geometry=new T.BufferGeometry();
  const xyz=new T.BufferAttribute(new Float32Array(3*count*capacity),3);
  const size=new T.BufferAttribute(new Float32Array(2*count*capacity),2);
  const r=random(3729);
  const grains=Array.from({length:count},()=>[r(),r(),r(),r()]);
  geometry.setAttribute('position',xyz);geometry.setAttribute('grain',size);
  const material=new T.ShaderMaterial({
    uniforms:{pixels:{value:1}},transparent:true,depthWrite:false,
    vertexShader:`attribute vec2 grain;uniform float pixels;varying float alpha;
      void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=max(1.,pixels*projectionMatrix[1][1]*grain.x/max(1.,gl_Position.w));
        alpha=grain.y;}`,
    fragmentShader:`varying float alpha;void main(){
      vec2 d=gl_PointCoord-.5;
      gl_FragColor=vec4(.89,.98,.99,alpha*(1.-smoothstep(.013,.24,dot(d,d))));}`
  });
  const cloud=new T.Points(geometry,material);
  cloud.frustumCulled=false;scene.add(cloud);
  let k=0;
  return {
    add(x,z,a,t){
      const c=cos(a.angle),s=sin(a.angle);
      for(let i=0;i<count;i++){
        const [u,v,h,b]=grains[i],phase=(u+2.45*t)-Math.floor(u+2.45*t);
        const age=phase*.38;
        const d=1.36+a.speed*age,w=(i%2?1:-1)*(.11+.33*v+age*(.48+b));
        const X=x-c*d+s*w,Z=z+s*d+c*w;
        const y=height(X,Z);
        if(!Number.isFinite(y))continue;
        const arc=max(0,age*(.38-age))*a.speed*h*1.82;
        xyz.setXYZ(k,X,y+.037+arc,Z);
        size.setXY(k++,.055+.18*b,.68*(1-phase)*min(1,max(0,(a.speed-1.4)/6)));
      }
    },
    draw(pixels){
      geometry.setDrawRange(0,k);cloud.visible=k>0;
      if(k)xyz.needsUpdate=size.needsUpdate=true;
      material.uniforms.pixels.value=pixels;k=0;
    }
  };
}

export function traffic(scene,mesh){
  const height=surfaceProbe(mesh),heightForWake=surfaceProbe(mesh,true),foam=spray(scene,height,4,15);
  const wakes=craftWakes(scene,4,'Patrol ski wakes');
  const ahead=V(),up=V(),right=V(),basis=new T.Matrix4();
  const eye=V(),axis=V(),sun=V();
  let fleet=[],key,z0;
  function reset(s){
    for(const a of fleet){
      a.body.traverse(o=>o.geometry.dispose());
      scene.remove(a.body);
    }
    key=s.lineupSeed??s.wake;
    const site=activeBreak();
    fleet=s.title||s.stage==='preview'?[]:lineup(site.id,s.lineupSeed??Math.random()*4294967296,s.tow);
    const r=section(0,swell(0,0),true);
    // Anchor the waiting group to the launch, not the first drawn
    // frame. Tow starts offshore of the normal waiting position.
    z0=r.rz+(s.lead&&!s.tow?s.launchZ:-runAt(site.entry??2.26,r));
    for(const a of fleet){
      a.body=a.kind==='helicopter'?helicopter(a):rider(a,site.id);
      a.body.name=a.kind;
      if(a.scale)a.body.scale.setScalar(a.scale);
      scene.add(a.body);
    }
  }
  return (s,p,camera,pixels)=>{
    // A wipeout keeps the existing wake object. Pausing and changing
    // view must not roll another crowd or advance any of its clocks.
    if(key!==(s.lineupSeed??s.wake))reset(s);
    // Swell phase starts negative on a long paddle-in. Only the water
    // translation uses that clock. Backdating an outward-bound ski by
    // six seconds would put it (and its wake) across the launch point.
    // The wave clock also advances during a wipeout, unlike s.elapsed.
    const waveTime=s.t-1,t=waveTime+(s.lead||0);
    const origin={x:s.travel,z:waveSpeed()*waveTime};
    const driver=s.driver??s.towExit?.wakeDriver;
    const corridor=driver?[0,2,4,6,8].map(time=>towCourse(s,time,driver)):
      [{x:0,z:z0-12},{x:0,z:z0+21}];
    const room=(x,z)=>wakeRoom(x,z,corridor,s.tow?7:6);
    for(const a of fleet){
      const {body,kind,phase}=a,air=kind==='helicopter',ski=kind==='ski';
      const angle=a.angle+(a.speed?0:.109*sin(t*.84+phase));
      const c=cos(angle),d=sin(angle),dist=a.speed?t*a.speed:.256*sin(t*.67+phase);
      const x=a.x-s.travel+dist*c,z=z0+a.z-waveSpeed()*waveTime-dist*d;
      body.visible=abs(x)<200&&abs(z)<255;
      // A past wake remains visible if the ski leaves the lens or is
      // hidden for rider readability. The path is monotone out of the lineup.
      if(ski&&abs(x)<255&&abs(z)<275)
        wakes.add(at=>patrolPath(a,z0,at),t,heightForWake,origin,profiles.ski,{room});
      if(!body.visible)continue;
      if(air){
        body.position.set(x,a.height+1.15*sin(t*.6+phase),z);
        body.rotation.set(.086*sin(t*.65),angle,-.05,'YXZ');
        body.children[0].rotation.y=t*29;
        body.children[1].rotation.y=-t*71;
        continue;
      }
      // Follow pitch and roll averaged over an area around the hull.
      const y=height(x,z);
      const dx=(height(x+.53,z)-height(x-.53,z))/1.06;
      const dz=(height(x,z+.53)-height(x,z-.53))/1.06;
      if(!Number.isFinite(y+dx+dz)){body.visible=false;continue}
      up.set(-dx,1,-dz).normalize();
      ahead.set(c,c*dx-d*dz,-d).normalize();
      right.crossVectors(ahead,up);
      body.position.set(x,y+(ski?.014:.021)+.009*sin(t*2+phase),z);
      body.quaternion.setFromRotationMatrix(basis.makeBasis(ahead,up,right));
      body.rotateX(.047*sin(t*1.83+phase));
      // Hide a foreground extra only if directly between the lens and
      // Doug. Keep the view clear in the chase and close cameras too.
      axis.subVectors(camera.position,p);
      const f=eye.subVectors(body.position,p).dot(axis)/axis.lengthSq();
      body.visible=eye.lengthSq()>4.5&&!(f>0&&f<1.2&&eye.addScaledVector(axis,-f).lengthSq()<2.25);
      if(ski&&body.visible&&room(x,z)>.45)foam.add(x,z,a,t);
    }
    foam.draw(pixels);
    wakes.draw(solar(s,sun));
  };
}
