import {islandCloth,prints} from './doug-prints.js';
import {footTarget} from './deck-space.js';
import {smoothstep} from './math.js';
import {icePaint,snowflakes} from './ice-art.js';
import {coronation,snowBadge,windswept,orangeDuck,cutJersey,islandKits,frenchPanels} from './rider-art.js';
import {lounger,vacation,margarita,lounge} from './poolside.js';
import {outline,railPower,boardFins,loungeHull} from './hull.js';
import {riderCenter} from './balance.js';
export function tropicalSite(site){
  return ['pipeline','teahupoo','jaws','hookipa'].includes(site?.id??site);
}

// Keep the Bay suit independent of selected weather and lighting.
export function baySuit(site){
  const id=site?.id??site;
  return id==='crissy'||id==='third';
}

// Doug and his gun. Lengths in metres, nose along +X, deck normal along +Y.
// Meshes are built in joint space once. Each moving part needs one draw call.
export function createDoug(THREE,variant=0,tropical=false,design=null,bay=false,poseOnly=false,print='hibiscus') {
  const T = THREE, V = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
  const X=V(1), Y=V(0,1), Z=V(0,0,1), {sin,cos,sqrt,PI} = Math;
  const group = new T.Group(), board = new T.Group(), body = new T.Group();
  const ryan=variant===0, veteran=variant===1, fabriel=variant===2, uncle=variant===3;
  const elsa=variant===4, swimmer=variant===5, bodyboard=variant===6, float=variant===7;
  group.name=['Florida Ryan','Old Fat Laird','Fabriel','Uncle Doug','Elsa','Brent','Eleanor','Savannah'][variant];
  const dyes=uncle&&!poseOnly&&prints[print];
  if(uncle)group.userData.print=print;
  group.userData.tropical=tropical;
  group.userData.baySuit=bay;
  // Keep the same interface for spray and rig inspection, but never put a
  // board, its underwater proxy or its leash in the swimmer's scene graph.
  if(!swimmer)group.add(board);
  group.add(body);
  // Goofy, riding a left. +X is down the line and -Z is the wave face.
  // Reflect the rig in its own longitudinal plane, including the ankle leash,
  // soles and contact shadows. The rider's right side leads and toes face -Z.
  group.scale.z=-1;
  body.name='Rider'; board.name='Board';
  if(bodyboard){
    body.scale.setScalar(.61);
    board.name='Foam bodyboard';
  }
  // Scale only the skeleton. The sole, straight leg, trunk to head
  // centre and crown specify nominal barefoot height, independent of pose.
  const stature=fabriel?(74*.0254)/(.078+.445+.430+.628+.128):1;
  if(fabriel)body.scale.setScalar(stature);
  const builds = new Map(), colors = new Map();
  const skin=ryan?0xd48958:veteran?0xc27545:elsa?0xffd6c2:fabriel?0xd59874:swimmer?0xed9c6b:0xe7935e;
  const tan=ryan?0xc5794c:veteran?0xaa5b33:elsa?0xf3bda5:fabriel?0xc0825e:swimmer?0xdb8353:0xd67c4a;
  const hair=float?0xa35320:ryan?0x2c1d16:veteran?0x596070:elsa?0xf7dfb7:fabriel?0x321c16:swimmer?0xd2d4cd:bodyboard?0x7f3e20:0x151923;
  const lock=float?0xe79538:ryan?0x563720:veteran?0xe5e7df:elsa?0xfff9e5:fabriel?0x633a28:swimmer?0xfcf8e9:bodyboard?0xb66b35:0x302731;
  const red=0xe61f10, bone=0xfff6db, gold=0xffbd23;
  const navy=0x0a1c32, ink=0x091527, sea=0x173952;
  const cobalt=0x0b4bcb, frost=0xb7f9ff, amethyst=0x841879, teal=0x00737a;
  const jersey=[0x10428d,0xf83b13,0x113865,0xff4014,0x008c94,bay?0x145a6a:skin,0xed1364,0x00a9af][variant];
  const [sleeveColor,trunks,piping,hem,shirtPrint]=islandKits[variant];
  const shorts=bay?ink:tropical?trunks:[0x10151e,0x006e80,ink,0x11305e,navy,0x046dac,0x1654cb,0x017a86][variant];
  const sunshine=0xffdf14,aqua=0x00cbca;
  function part(parent=body) {
    const j = new T.Group();
    parent.add(j);
    builds.set(j,{positions:[], indices:[], rgb:[]});
    return j;
  }
  function basis(up,right) {
    const y = up.clone().normalize();
    const z = V().crossVectors(right,y).normalize();
    return new T.Matrix4().makeBasis(V().crossVectors(y,z),y,z);
  }
  function vertex(mesh,p,c) {
    if(!colors.has(c)) colors.set(c,new T.Color(c));
    const rgb = colors.get(c);
    mesh.positions.push(p.x,p.y,p.z);
    mesh.rgb.push(rgb.r,rgb.g,rgb.b);
  }
  // A ring [distance along axis, width radius, depth radius, dx, dz].
  function loft(part,c,rings,n=16,origin=V(),up=Y,right=X,shape=1) {
    if(poseOnly)return;
    const m=builds.get(part), start=m.positions.length/3, rotation=basis(up,right);
    const signed=x=>Math.sign(x)*Math.abs(x)**shape;
    for(let i=0;i<rings.length;i++) {
      const [y,rx,rz,dx=0,dz=0]=rings[i];
      for(let k=0;k<n;k++){
        const a=k*PI*2/n;
        const p=V(dx+rx*signed(cos(a)),y,dz+rz*signed(sin(a))).applyMatrix4(rotation).add(origin);
        vertex(m,p,typeof c==='function'?c(i,a,p):c);
        const j=start+i*n+k, next=start+i*n+(k+1)%n;
        if(i) m.indices.push(j-n,j,next-n, next-n,j,next);
      }
    }
    const end=start+(rings.length-1)*n;
    for(let k=1;k<n-1;k++) m.indices.push(start,start+k,start+k+1, end,end+k+1,end+k);
  }
  function oval(part,c,p,rx,ry,rz,up=Y,right=X,n=12) {
    if(poseOnly)return;
    const rows=[];
    for(let i=0;i<=8;i++){
      const a=PI*(i/8-.5);
      rows.push([ry*sin(a),rx*cos(a),rz*cos(a)]);
    }
    loft(part,c,rows,n,p,up,right);
  }
  function stroke(part,c,points,radii,n=8) {
    if(poseOnly)return;
    const path = new T.CatmullRomCurve3(points), m=builds.get(part), start=m.positions.length/3;
    const count=(points.length-1)*4, f=path.computeFrenetFrames(count,false);
    for(let i=0;i<=count;i++){
      const t=i/count, p=path.getPointAt(t);
      const r=radii[0]+(radii[1]-radii[0])*t;
      for(let k=0;k<n;k++) {
        const a=k*2*PI/n;
        vertex(m,p.clone().addScaledVector(f.normals[i],r*cos(a)).addScaledVector(f.binormals[i],r*sin(a)),c);
        const j=start+i*n+k, next=start+i*n+(k+1)%n;
        if(i) m.indices.push(j-n,next-n,j,next-n,next,j);
      }
    }
  }

  // Use the same deck profile as the displacement solver.
  const deck=part(board),leash=part(board),contact=[];
  const tools={V,X,Y,Z,loft,oval,stroke,builds,vertex};
  const hull=veteran?7:elsa||swimmer?0:variant;
  const {half,sections}=float?{half:loungeHull.half}:outline(hull,design);
  const scaleX=design?.lengthScale??1,scaleZ=design?.beamScale??1;
  const profile=x=>{
    x=Math.max(-half,Math.min(half,x));
    const i=Math.max(1,sections.findIndex(row=>row[0]>=x)), a=sections[i-1], b=sections[i];
    return a.map((v,j)=>v+(b[j]-v)*(x-a[0])/(b[0]-a[0]));
  };
  const plug=bodyboard?-.91*half:-half+(veteran ? .18 : .12);
  const cuffRest=bodyboard?V(-.78,.04,.09):V(-.53,.181,-.05);
  if(float){
    board.name='Pool lounger';
    leash.visible=false;
    lounger(tools,deck);
  }else{
    const markings=bodyboard?[.264,.285,.30,.355,.405]:
      fabriel ? [-.879,-.82,-.761,-.702,half-.111] :
      uncle ? [-1.365,-1.24,-1.208,-1.14,-1.105,-1.053,1.045,1.10,1.13,1.205,1.24,1.36]
       : [-.855,-.81,-.784,-.714,.703,.728,.769,.867,half-.111];
    const feetSamples=bodyboard?Array.from({length:23},(_,i)=>-.41+.032*i):
      Array.from({length:15},(_,i)=>[-.524+.021*(i-7),.37+.027*(i-7)]).flat();
    const stations=[...new Set([...sections.map(s=>s[0]),...markings.flatMap(x=>[x-.001,x]),...feetSamples])].filter(x=>Math.abs(x)<=half).sort((a,b)=>a-b);
    loft(deck,(i,a)=>{
      const x=stations[i], rail=Math.abs(cos(a));
      if(bodyboard){
        if(rail<.3)return 0x22266f;
        if(rail<.52||x>=.405)return bone;
        if(x>=.30&&x<.355)return jersey;
        if(x>=.264&&x<.285)return sunshine;
        return cos(a)<0?0x1462c4:aqua;
      }
      if(uncle){
        if((x>=-1.365&&x< -1.24)||(x>=1.24&&x<1.36))return dyes?dyes[2]:teal;
        if((x>=-1.208&&x< -1.14)||(x>=1.13&&x<1.205))return dyes?dyes[1]:0xff5620;
        if((x>=-1.105&&x< -1.053)||(x>=1.045&&x<1.10))return dyes?dyes[3]:0xffb014;
        if(dyes)return rail<.21?dyes[0]:rail<.31?dyes[3]:0xfff3dc;
        if(rail<.21)return 0x075867;
        if(rail<.31)return 0xfaa127;
        return 0xfff3ca;
      }
      if(veteran){
        if(rail<.21||x<-.855||x>=half-.111)return navy;
        if((x>=-.81&&x<-.784)||(x>=.703&&x<.728))return bone;
        if((x>=-.784&&x<-.714)||(x>=.769&&x<.867))return aqua;
        return gold;
      }
      if(fabriel){
        if(rail<.26||x<-.879)return ink;
        if(x>=half-.111||x<-.82)return red;
        if(x<-.761)return bone;
        if(x<-.702||rail<.46)return cobalt;
        return 0xfff2cc;
      }
      if(elsa)return icePaint(x,a);
      if(x>=half-.111||Math.abs(sin(a))<.155)return red;
      if(x>=.769&&x<.867)return gold;
      if(x>=.703&&x<.728)return bone;
      return rail<.31?0x003673:0x091b3e;
    },stations.map(x=>{const [s,w,d,h]=profile(x); return [s,d,w,h];}),64,V(),X,Y,railPower);
    // Soft contact shading where the feet meet the waxed deck. Interpolate it
    // away on separation without needing a shadow-map pass over the ocean.
    const deckMesh=builds.get(deck);
    if(dyes){
      deckMesh.uv=[];
      for(let i=0;i<deckMesh.positions.length;i+=3){
        const x=deckMesh.positions[i]/scaleX,z=deckMesh.positions[i+2]/scaleZ;
        deckMesh.uv.push(.5+x*.33,1-(893+z*335)/1024);
      }
    }
    function footprint(x,z,heading){
      const length=(sin(heading)*x+cos(heading)*z)/.143;
      const width=(cos(heading)*x-sin(heading)*z)/.069;
      return Math.exp(-(length*length+width*width));
    }
    for(let i=0;i<deckMesh.positions.length;i+=3){
      const [x,y,z]=deckMesh.positions.slice(i,i+3);
      if(y<.017||x<-.75||x>.69) continue;
      const occlusion=bodyboard?.7*Math.exp(-((x+.17)**2/.061+z*z/.013)):
        .84*footprint(x-.368,z+.008,.82)+.79*footprint(x+.521,z-.029,.18);
      if(occlusion<.005) continue;
      for(let j=0;j<3;j++) {
        const clean=deckMesh.rgb[i+j];
        const shade=clean*(1-occlusion*(1-j*.08));
        deckMesh.rgb[i+j]=shade;
        contact.push([i+j,shade,clean-shade]);
      }
    }
    const top=x=>{const a=profile(x);return a[2]+a[3]+.0015;};
    const stringer=sections.map(([x])=>{
      x=Math.max(-half+.006,Math.min(half-.006,x));
      return V(x,top(x),0);
    });
    if(elsa||fabriel){
      // Lay out ink in the original planform. Sample the new height at each
      // printed point so the art stays attached as the rocker or rails change.
      const points=deckMesh.positions,first=points.length;
      (elsa?snowflakes:orangeDuck)(tools,deck,x=>{
        const p=profile(x*scaleX);
        p[1]/=scaleZ;
        return p;
      });
      for(let j=first;j<points.length;j+=3){points[j]*=scaleX;points[j+2]*=scaleZ}
    }else if(!bodyboard&&!dyes)stroke(deck,veteran?teal:ryan?red:0xa26337,stringer,[.004,.004]);
    const fins=boardFins(hull,design);
    for(const s of (bodyboard||!fins.count?[]:fins.count===1?[0]:[-1,0,1])){
      const x=-half+(s ? fins.side : .20),z=s*fins.offset;
      loft(deck,uncle?teal:fabriel?cobalt:elsa?0x5349c5:sea,fins.rows,10,V(x,0,z));
    }
    // An elastic ankle leash, trailing the tail.
    if(bodyboard){
      oval(deck,navy,V(plug,top(plug),0),.018,.0045,.018);
      stroke(leash,navy,[V(plug,top(plug),0),V(-.44,.056,.012),V(-.50,.068,.15),
        V(-.65,.021,.19),cuffRest],[.004,.003]);
    }else stroke(leash,ink,[V(plug,top(plug),.025), V(-half-.01,.10,.048), V(-half-.15,.031,.18),
      V(-half+.09,.036,.28),V(-half*.77,.11,.18),V(-.78,.174,.052),V(-.53,.181,-.05)],[.0055,.0045]);

  }
  const pelvis=part(), chest=part(), head=part();
  chest.name='Chest';
  loft(pelvis,shorts,[[-.115,.094,.079,0,-.012],[-.093,.156,.117,0,-.016],
    [-.046,.179,.134,0,-.017],[.004,.18,.131,0,-.017],[.087,.154,.114],[.123,.148,.113]],24);
  loft(pelvis,ink,[[.088,.156,.12],[.122,.15,.117]],24);
  // A fitted rashguard with shaped shoulders and a rolled collar.
  const shirt=[[.073,.142,.112],[.107,.159,.121],[.145,.158,.118],
    [.158,.163,.12],[.164,.157,.118],[.222,.156,.114],
    [.31,.182,.119,0,.004],[.383,.213,.133,0,.01],[.44,.231,.124,0,.004],
    [.475,.238,.105],[.503,.208,.088],[.538,.112,.079],[.552,.077,.07]];
  if(uncle){
    for(const row of shirt){
      if(row[0]>.3)continue;
      row[1]+=.034; row[2]+=.028;
    }
    shirt.unshift([.064,.185,.138]);
  }
  if(veteran){
    // Full belly below a broad chest and thick neck. Preserve shoulder
    // sockets and arm reach for the same paddle and grab poses.
    shirt.splice(0,shirt.length,
      [.066,.184,.142],[.10,.207,.167,0,.021],[.15,.225,.182,0,.036],
      [.211,.237,.194,0,.042],[.285,.239,.185,0,.036],[.345,.248,.18,0,.03],
      [.402,.261,.168,0,.017],[.447,.259,.153,0,.009],[.484,.25,.132],
      [.51,.215,.102],[.533,.154,.094],[.552,.09,.076]);
  }
  if(elsa||float)for(const row of shirt){
    const waist=Math.exp(-(((row[0]-.216)/.105)**2));
    row[1]*=1-.16*waist;
    row[2]*=1-.10*waist;
    if(row[0]>.3&&row[0]<.47)row[2]+=.014;
  }
  if(swimmer)for(const row of shirt){
    if(row[0]<.28){row[1]+=.009;row[2]+=.01}
  }
  const panels=(i,a)=>Math.abs(sin(a))<.48||i<2?navy:i>7?gold:jersey;
  const stripes=i=>i===4||i===6||i===8?bone:i===3||i===7?0x54dcd2:jersey;
  const suit=(i,a)=>i>8?amethyst:i<3?navy:Math.abs(sin(a))<.41?0x053852:jersey;
  // Use a second vertex at the side seam so the repeat wraps without
  // interpolating all the way across the texture on the last strip.
  function printShirt(node,rows,sleeve=false){
    const m=builds.get(node),n=sleeve?20:40,start=m.positions.length/3;
    const stride=n+1;
    m.uv=[];
    for(let i=0;i<start;i++)m.uv.push(.5,.255);
    const top=sleeve?512:0,h=sleeve?224:512;
    for(let i=0;i<rows.length;i++){
      const [y,w,d,,z=0]=rows[i];
      for(let k=0;k<=n;k++){
        const a=k*2*PI/n,j=start+i*stride+k;
        vertex(m,V(w*cos(a),y,z+d*sin(a)),0xffffff);
        const f=(rows.at(-1)[0]-y)/(rows.at(-1)[0]-rows[0][0]);
        m.uv.push(k/n,1-(top+2+(h-4)*(sleeve?1-f:f))/1024);
        if(k&&i)m.indices.push(j-stride-1,j-1,j-stride,j-stride,j-1,j);
      }
    }
    const end=start+(rows.length-1)*stride;
    for(let k=1;k<n-1;k++)m.indices.push(start,start+k,start+k+1,end,end+k+1,end+k);
    m.seam={start,stride,end};
  }
  if(dyes)printShirt(chest,shirt);
  else if(tropical||fabriel)cutJersey(tools,chest,shirt,tropical?shirtPrint:frenchPanels);
  else loft(chest,elsa?suit:float?stripes:ryan?(_,a)=>Math.abs(sin(a))<.47?bone:jersey:veteran?panels:jersey,shirt,40);
  if(!uncle&&!swimmer&&!veteran)loft(chest,elsa?gold:fabriel?ink:navy,[[.098,.161,.123],[.121,.162,.124]],24);
  // Tuck the neck inside the tall collar on the fitted jerseys.
  const neck=tropical||fabriel?[.53,.074,.063,0,.004]:[.53,.076,.073,0,.01];
  loft(chest,tan,[[.484,.099,.091],neck,[.601,.063,.062,0,.033],
    [.658,.069,.064,0,.04]],20);
  if(!swimmer||tropical||bay)loft(chest,dyes?dyes[0]:tropical?sleeveColor:uncle?0xd62d19:elsa?amethyst:fabriel?cobalt:veteran?navy:ink,[[.534,.117,.088,0,.002],[.548,.097,.083,0,.005],[.557,.089,.079,0,.01]],24);
  for(const s of [-1,1]){
    if(tropical||uncle||veteran||swimmer||ryan||fabriel||elsa)continue;
    for(const z of [-.02,.016]){
      stroke(chest,bone,[V(s*.094,.543,z), V(s*.148,.528,z), V(s*.207,.505,z),
        V(s*.231,.48,z)],[.009,.01]);
    }
  }
  // Follow the curve of the shirt with a sun and three whitecaps.
  function sun(s,size,cx,cy){
    const m=builds.get(chest);
    function point(u,v) {
      const x=cx+size*u*s, y=cy+size*v;
      const k=shirt.findIndex(row=>row[0]>=y);
      const a=shirt[k-1], b=shirt[k], t=(y-a[0])/(b[0]-a[0]);
      const mix=j=>(a[j]||0)*(1-t)+(b[j]||0)*t;
      vertex(m,V(x,y,mix(4)+s*(.0017+mix(2)*sqrt(1-(x/mix(1))**2))),bone);
    }
    for(let k=0;k<4;k++){
      const n=k?1:6;
      for(let i=0;i<=24;i++){
        const x=sin(PI*(i/24-.5)), ripple=.052*sin(x*PI);
        for(let j=0;j<=n;j++){
          const p=m.positions.length/3;
          if(k) point(x*(1.22-.13*k),ripple-.22*k+.11*j);
          else point(x,sqrt(1-x*x)*j/n);
          if(i&&j) m.indices.push(p-n-2,p-1,p,p,p-n-1,p-n-2);
        }
      }
    }
  }
  if(veteran||bodyboard||(swimmer&&tropical)){
    sun(-1,.083,0,.396);
    sun(1,.038,.099,.39);
  }
  if(ryan)sun(1,.023,.104,.421);
  if(elsa){
    snowBadge(tools,chest,shirt);
    if(!tropical)for(const s of [-1,1])for(const f of [-1,1]){
      stroke(chest,frost,[V(s*.198,.461,.07*f),V(s*.161,.399,.095*f),
        V(s*.133,.318,.087*f),V(s*.103,.211,.066*f)],[.012,.006]);
    }
  }

  // Draw the hibiscus motifs directly on the changing elliptical cross
  // section of the fabric, including the moving sleeves.
  function aloha(node,rows,sleeve=false) {
    const m=builds.get(node), radius=sleeve ? .077 : .175;
    function point(a,y,offset,c) {
      const k=Math.max(1,rows.findIndex(r=>r[0]>=y)), r=rows[k-1], b=rows[k];
      const t=Math.max(0,Math.min(1,(y-r[0])/(b[0]-r[0])));
      const mix=j=>(r[j]||0)*(1-t)+(b[j]||0)*t;
      vertex(m,V((mix(1)+offset)*cos(a),y,(mix(2)+offset)*sin(a)+mix(4)),c);
    }
    function ovalPrint(a,y,angle,length,width,c,depth=.0028) {
      const start=m.positions.length/3;
      point(a,y,depth,c);
      for(let i=0;i<12;i++){
        const u=length*cos(i*PI/6),v=width*sin(i*PI/6);
        point(a+(u*cos(angle)-v*sin(angle))/radius,y+u*sin(angle)+v*cos(angle),depth,c);
        m.indices.push(start,start+1+(i+1)%12,start+1+i);
      }
    }
    const count=sleeve?5:9;
    for(let j=0;j<(sleeve?2:4);j++)for(let i=0;i<count;i++){
      const seed=i*9+j*19.5;
      const a=(i+j*.48)*2*PI/count+.16+.05*sin(seed);
      const y=(sleeve ? .021+j*.097 : .124+j*.111)+.006*sin(7*seed);
      const size=(sleeve ? .79 : 1)*(.96+.13*cos(seed));
      for(const side of [-1,1]){
        const h=.34*side+.15*sin(seed);
        ovalPrint(a+.055*size/radius,y+.013*side,h,.031*size,.011*size,side>0?0x004641:0x009877);
      }
      for(let k=0;k<5;k++){
        const angle=k*2*PI/5+.76*seed;
        ovalPrint(a+.023*size*cos(angle)/radius,y+.023*size*sin(angle),
          angle,.0225*size,.0147*size,(i+2*j)%4?bone:0xffba14,.0038);
      }
      ovalPrint(a,y,0,.0105*size,.0105*size,0xfd6f07,.0054);
    }
  }
  function ukulele() {
    const wood=0xf9a13c, koa=0x9f4417, rose=0x421f1b, gold=0xffcf62, leather=0x452019;
    const m=builds.get(chest);
    // Shoulder strap, from the lower bout around the ribs and over the clavicle.
    const strap=[V(-.135,.092,-.193),V(-.19,.108,-.106),V(-.198,.144,.014),
      V(-.159,.187,.103),V(-.086,.249,.144),V(-.012,.33,.144),V(.058,.406,.146),
      V(.124,.489,.096),V(.143,.535,.009),V(.153,.497,-.088),V(.132,.442,-.181)];
    stroke(chest,leather,strap,[.02,.019],10);
    stroke(chest,0xb96531,strap.map(p=>p.clone().add(V(.007,0,.016))),[.004,.003]);
    oval(chest,gold,V(-.093,.25,.161),.018,.022,.005);
    // Make the instrument in its own axes with the soundboard facing -Z,
    // then bake it into the chest mesh so it moves with the torso.
    const from=m.positions.length, shape=[
      [.002,.012],[.006,.043],[.016,.073],[.034,.097],[.052,.111],
      [.078,.121],[.106,.12],[.13,.108],[.153,.088],[.177,.075],
      [.192,.074],[.211,.085],[.233,.095],[.256,.095],[.274,.088],
      [.291,.07],[.306,.046],[.31,.02]
    ];
    // Sides, binding and solid wood top. The hourglass outline is
    // triangulated in transverse strips to preserve its narrow waist.
    function plate(z,size,c) {
      const start=m.positions.length/3;
      for(const [y,w] of shape)for(const s of [-1,0,1])
        vertex(m,V(w*size*s,.156+(y-.156)*size,z),s===0&&c===wood?0xffbd56:c);
      for(let j=0;j<shape.length-1;j++)for(let k=0;k<2;k++){
        const i=start+j*3+k;
        const tri=[i,i+3,i+1,i+1,i+3,i+4];
        m.indices.push(...(z<0?tri:tri.reverse()));
      }
    }
    loft(chest,koa,shape.map(([y,w])=>[y,w,.041]),28,V(),Y,X,.26);
    plate(.0415,1,0x753110);plate(-.0415,1,bone);
    plate(-.042,.973,rose);plate(-.0425,.949,wood);
    // Rosette, soundhole, saddle and bridge.
    for(const [z,r,c] of [[-.043,.05,koa],[-.0434,.046,bone],[-.044,.043,rose],
      [-.0446,.04,gold],[-.045,.037,0x150f12]]){
      loft(chest,c,[[-.002,r,r],[0,r,r]],30,V(0,.174,z),Z,X);
    }
    loft(chest,rose,[[.065,.061,.007],[.081,.062,.007],[.09,.055,.006]],12,V(0,0,-.049),Y,X,.34);
    loft(chest,bone,[[.082,.037,.002],[.086,.037,.002]],10,V(0,0,-.057));
    // Rounded neck, peghead and ebony fingerboard.
    loft(chest,koa,[[.264,.034,.029],[.322,.032,.031],[.387,.026,.022],
      [.56,.023,.019],[.577,.04,.017],[.657,.046,.017],[.668,.039,.015]],16,V(0,0,-.019),Y,X,.54);
    loft(chest,rose,[[.242,.032,.005],[.563,.023,.005]],12,V(0,0,-.046),Y,X,.21);
    loft(chest,0x673024,[[.564,.026,.003],[.591,.036,.003],[.649,.042,.003],[.662,.034,.003]],
      12,V(0,0,-.038),Y,X,.3);
    for(let k=0;k<=17;k++){
      const y=.563-.489*(1-2**(-k/12)), width=.023+k*.00051;
      loft(chest,k?0xc5a976:bone,[[y-.001,width,.0016],[y+.001,width,.0016]],8,V(0,0,-.052));
      if([3,5,7,10,12,15].includes(k))oval(chest,bone,V(0,y+.007,-.053),.0033,.0033,.0015);
    }
    for(let k=0;k<4;k++){
      const s=k<2?-1:1,y=k===0||k===3 ? .591 : .636;
      const peg=V(s*.025,y,-.047);
      loft(chest,gold,[[-.019,.005,.005],[.038,.005,.005]],10,V(s*.026,y,-.02),V(s,0,0),Y);
      oval(chest,bone,V(s*.059,y,-.02),.009,.014,.007);
      oval(chest,gold,peg,.007,.007,.009);
      const a=V((k-1.5)*.014,.084,-.06), b=V((k-1.5)*.011,.563,-.055);
      const line=(p,q)=>loft(chest,0xffefc6,[[0,.00097,.00097],[p.distanceTo(q),.00097,.00097]],6,p,q.clone().sub(p));
      line(a,b);line(b,peg);
      oval(chest,ink,V(a.x,.075,-.057),.003,.003,.002);
    }
    const q=.65;
    for(let j=from;j<m.positions.length;j+=3){
      const x=m.positions[j],y=m.positions[j+1];
      m.positions[j]=-.135+x*cos(q)+y*sin(q);
      m.positions[j+1]=.094+y*cos(q)-x*sin(q);
      m.positions[j+2]-=.188;
    }
  }
  if(uncle){
    if(!dyes)aloha(chest,shirt);
    if(!tropical)for(let k=0;k<5;k++){
      const y=.124+.071*k;
      oval(chest,bone,V(0,y,[.151,.148,.136,.134,.139][k]),.008,.008,.005);
    }
    if(!tropical)for(const s of [-1,1]){
      stroke(chest,dyes?dyes[0]:0xc12411,[V(.046*s,.453,.129),V(.083*s,.497,.095),V(.102*s,.542,.014)],[.012,.023]);
    }
    ukulele();
  }

  // The head looks down the line independently of the shoulder turn.
  loft(head,skin,[[-.102,ryan?.039:.029,.037,0,.049],[-.091,ryan?.063:.05,.055,0,.035],
    [-.066,ryan?.077:.073,.071,0,.016],[-.026,.082,.084,0,.006],
    [.001,.085,.093],[.025,.086,.096],[.069,.083,.092,0,-.009],
    [.101,.052,.069,0,-.015],[.112,.022,.028]],22,V(),Y,X,.84);
  loft(head,skin,[[-.043,.015,.009,0,.09],[-.033,.017,.017,0,.098],[-.027,.014,.018,0,.1],
    [.005,.01,.011,0,.094],[.015,.013,.009,0,.09]],10);
  for(const s of [-1,1]){
    oval(head,tan,V(.083*s,-.018,-.005),.014,.027,.018);
    const across=V(1,.075*s,-.32*s);
    oval(head,0x744434,V(.035*s,-.005,.088),.018,.0066,.004,Y,across);
    oval(head,0xffe4c0,V(.035*s,-.006,.089),.015,.0046,.004,Y,across);
    oval(head,ink,V(.035*s,-.005,.092),.005,.005,.0025,Y,across);
    stroke(head,uncle?0x8c9295:veteran?hair:lock,[V(.014*s,.002,.095),V(.038*s,.011,.089),V(.062*s,.01,.078)],[uncle ? .008 : .0055,.003]);
  }
  stroke(head,0x8b412e,[V(-.022,-.06,.086),V(.001,-.063,.09),V(.022,-.06,.086)],[.0024,.0016]);
  if(!uncle)loft(head,hair,[[-.08,.043,.025,0,-.066],[-.045,.077,.049,0,-.059],
    [.001,.093,.089,0,-.024],[.025,.096,.106,0,-.019],[.052,.095,.114,0,-.016],
    [.084,.089,.115,0,-.012],[.117,.062,.082,0,-.021],[.128,.032,.052,0,-.022]],20);
  if(!uncle)for(const s of [-1,1]) {
    oval(head,hair,V(s*.08,.015,.025),.011,.044,.021);
    oval(head,lock,V(s*.081,.059,-.015),.017,.092,.025,V(s*.04,-.4,-1));
  }
  if(ryan){
    // Wet curls swept back from the brow, with sun-lightened tips.
    for(let k=-3;k<=3;k++){
      const x=.023*k,y=.156-.004*k*k+.008*sin(2*k);
      stroke(head,k%2?hair:lock,[V(x,.075,.063),V(x-.01,y,.016),
        V(x+.01,y-.028,-.037),V(x,.118-.004*k*k,-.101),V(x+.02,.03,-.125)],[.029,.02]);
      stroke(head,k%2?lock:0x946037,[V(x-.016,y+.021,.009),V(x-.014,y+.012,-.025),
        V(x+.009,y-.01,-.054),V(x+.016,y-.024,-.115)],[.006,.002]);
    }
    for(const s of [-1,1])for(let i=0;i<3;i++){
      const y=.074-.035*i;
      stroke(head,i%2?lock:hair,[V(.078*s,y,.012),V(.093*s,y+.01,-.074),
        V(.076*s,y-.045,-.102),V(.092*s,y-.065,-.084)],[.016,.006]);
    }
  }
  if(float)vacation(tools,head,hair,lock);
  if(elsa)coronation(tools,head);
  if(bodyboard){
    // Rounder face and two high bunches with contrasting aqua ties.
    head.scale.setScalar(1.32);
    for(const s of [-1,1]){
      oval(head,0xffa276,V(.051*s,-.035,.076),.023,.016,.009,Y,V(1,0,-.62*s));
      oval(head,0x341d20,V(.035*s,-.006,.093),.01,.011,.004);
      oval(head,bone,V(.033*s,-.002,.097),.003,.003,.002);
      oval(head,aqua,V(.085*s,.077,-.05),.032,.034,.033);
      oval(head,hair,V(.126*s,.09,-.066),.05,.055,.054);
      for(let k=-1;k<=1;k++){
        const x=s*(.137+.019*k);
        stroke(head,k?hair:lock,[V(x,.109,-.071),V(x+s*.023,.056,-.107),
          V(x+s*.007,.002,-.084),V(x+s*.034,-.024,-.097)],[.022,.006]);
      }
      stroke(head,lock,[V(s*.025,.079,.075),V(s*.069,.058,.07),V(s*.09,.025,.012)],[.011,.005]);
    }
    stroke(head,0x923a2e,[V(-.028,-.053,.086),V(0,-.066,.092),V(.028,-.053,.086)],[.004,.003]);
  }
  if(swimmer){
    // Windblown silver hair, broad whiskers and a salt-and-pepper beard.
    for(let k=-3;k<=3;k++){
      const x=.022*k,y=.126-.003*k*k;
      stroke(head,k%2?hair:lock,[V(x,.058,.068),V(x+.01,y,.02),V(x-.003,y-.012,-.083),
        V(x,.049,-.131),V(x,-.061,-.108)],[.032,.015]);
    }
    loft(head,0xc3c8c6,[[-.14,.021,.029,0,.054],[-.119,.051,.046,0,.058],
      [-.087,.069,.071,0,.033],[-.06,.081,.068,0,.022],[-.03,.072,.04,0,.004]],22);
    for(const s of [-1,1]){
      oval(head,hair,V(.075*s,-.044,.019),.017,.064,.04,V(.13*s,1,-.41));
      for(let k=0;k<4;k++){
        const x=.013*k;
        stroke(head,k%2?lock:hair,[V(s*(.032+x),-.059,.095-x*.7),
          V(s*(.021+x),-.098,.11-x*.55),V(s*(.007+x),-.146+x*.32,.078-x*.58)],[.012,.004]);
      }
      stroke(head,lock,[V(0,-.047,.105),V(s*.029,-.05,.107),
        V(s*.057,-.064,.094),V(s*.069,-.057,.081)],[.017,.007]);
      // Dark wraparound frames, reflected sky and a white stripe of zinc.
      const across=V(1,.03*s,-.35*s);
      oval(head,ink,V(s*.047,-.002,.095),.046,.03,.012,Y,across,18);
      oval(head,0x006379,V(s*.047,-.003,.1),.04,.024,.011,Y,across,18);
      stroke(head,0x97edf1,[V(s*.026,.006,.116),V(s*.048,.006,.11),V(s*.064,.007,.103)],[.0035,.001]);
      stroke(head,ink,[V(0,.009,.115),V(s*.051,.014,.102),V(s*.088,.01,.064),V(s*.095,.003,-.008)],[.007,.006]);
    }
    oval(head,0xffffff,V(0,-.024,.114),.018,.019,.007,V(0,1,-.29));
    stroke(head,bone,[V(-.021,-.031,.108),V(0,-.034,.12),V(.021,-.031,.108)],[.006,.005]);
  }
  if(uncle||veteran){
    const facial=uncle?0x9fa5ab:lock;
    for(const s of [-1,1]){
      const h=uncle ? .017 : .021;
      stroke(head,facial,[V(0,-.045,.104),V(s*.027,-.049,.096),
        V(s*.045,-.055,.082),V(s*.064,-.049,.078)],[h,.004]);
      stroke(head,uncle?0xcccfd0:bone,[V(s*.004,-.04,.117),V(s*.029,-.045,.108),
        V(s*.053,-.052,.087)],[.004,.001]);
    }
    if(veteran){
      // White forelock, grizzled jaw and a long tied headband.
      head.scale.setScalar(1.10);
      loft(head,hair,[[-.126,.036,.04,0,.052],[-.106,.069,.066,0,.041],
        [-.084,.083,.077,0,.029],[-.061,.083,.064,0,.018],[-.036,.075,.045,0,.012]],22,V(),Y,X,.73);
      for(const s of [-1,1]){
        oval(head,hair,V(.077*s,-.052,.019),.021,.06,.042,V(.13*s,1,-.32));
        stroke(head,lock,[V(.086*s,.01,.037),V(.09*s,-.033,.037),V(.086*s,-.066,.038),
          V(.063*s,-.11,.072),V(.016*s,-.124,.089)],[.014,.004]);
        stroke(head,bone,[V(.033*s,-.054,.097),V(.057*s,-.055,.09),V(.08*s,-.04,.084)],[.015,.003]);
        stroke(head,lock,[V(.015*s,.006,.096),V(.04*s,.018,.09),V(.074*s,.015,.079)],[.009,.004]);
        stroke(head,0x874024,[V(.057*s,-.012,.08),V(.068*s,-.014,.07),V(.079*s,-.018,.055)],[.002,.001]);
      }
      for(let k=-2;k<=2;k++){
        const x=.028*k,y=.175-.009*k*k;
        stroke(head,k%2?0xabb6be:lock,[V(x,.075,.074),V(x-.014,y,.021),
          V(x+.015,y-.033,-.062),V(x,.09,-.098)],[.031,.016]);
      }
      loft(head,navy,[[.027,.102,.123,0,-.012],[.036,.109,.128,0,-.012],
        [.074,.11,.13,0,-.012],[.082,.105,.128,0,-.012]],24);
      loft(head,aqua,[[.046,.111,.131,0,-.012],[.061,.112,.132,0,-.012]],24);
      oval(head,navy,V(.042,.047,-.13),.038,.044,.039);
      for(const s of [-1,1]){
        const axis=V(.52*s,-.53,-1);
        loft(head,s>0?aqua:navy,[[0,.022,.01],[.072,.03,.008],[.144,.018,.007],
          [.176,.006,.005]],10,V(.041,.047,-.134),axis,X);
      }
    }else{
      // A bare crown with a silvery horseshoe at the nape.
      oval(head,skin,V(0,.042,-.015),.086,.082,.101,Y,X,20);
      oval(head,0x83888d,V(0,-.021,-.074),.081,.049,.044);
      for(const s of [-1,1]){
        oval(head,0x898e93,V(s*.077,.009,-.042),.013,.025,.061,V(.12*s,1,-.26));
        oval(head,0xa7abb1,V(s*.083,-.014,.030),.008,.031,.008);
        for(let k=0;k<6;k++) {
          const y=.021+k*.003;
          stroke(head,[0x777f86,0x949ba2,0xb7bcc0][k%3],[V(.083*s,y-.012,.019),
            V(.087*s,y-.008,-.029),V(.068*s,y-.012,-.085),V(.039*s,y-.017,-.108)],[.0024,.0009]);
        }
        stroke(head,0x9c4729,[V(.005*s,-.069,.09),V(.026*s,-.066,.085),V(.044*s,-.055,.076)],[.004,.001]);
      }
    }
  }
  if(fabriel)windswept(tools,head);

  const limbs=[];
  const neoprene=bay||!tropical&&(fabriel||elsa||bodyboard);
  const leg=neoprene?shorts:tan;
  const armColor=bay?ink:tropical?skin:fabriel?ink:elsa?navy:ryan||bodyboard?jersey:skin;
  for(const s of [-1,1]){
    const thigh=part(),shin=part(),foot=part(),upper=part(),lower=part(),hand=part();
    const socket=V(),home=footTarget(s,undefined),ankle=V(home.x,s>0 ? .125 : .137,home.z);
    limbs.push({s,thigh,shin,foot,upper,lower,hand,socket,ankle,home:ankle.clone()});
    foot.name=s>0?'Right foot (front)':'Left foot (rear)';
    hand.name=s>0?'Right hand':'Left hand';
    // The leg axes run from hip to knee and knee to ankle.
    loft(thigh,leg,[[.193,.097,.094],[.284,.084,.089],[.338,.072,.081],
      [.392,.057,.065],[.43,.058,.063],[.464,.051,.055],[.487,.031,.038],[.497,.003,.004]]);
    if(tropical){
      // Boardshort hems follow the thigh in prone, standing and fall poses.
      const length=float?.15:elsa?.195:bodyboard?.245:.29;
      if(length<.195)loft(thigh,tan,[[.085,.106,.113],[.144,.101,.102],[.199,.098,.095]],20);
      const bands=[shorts,shorts,shorts,shorts,shorts,piping,piping,shorts,shorts,hem,hem];
      loft(thigh,i=>bands[i],[[-.093,.038,.05],[-.067,.09,.097],[-.012,.11,.123],
        [.046,.112,.125],[length-.066,.112,.12],[length-.065,.112,.12],[length-.054,.112,.12],
        [length-.053,.112,.12],[length-.026,.111,.117],[length-.025,.111,.117],[length,.111,.117]],24);
    }else if(float&&!bay){
      loft(thigh,tan,[[-.062,.073,.09],[.018,.105,.113],[.115,.104,.109],[.199,.098,.095]],20);
      loft(thigh,shorts,[[-.078,.068,.09],[-.025,.109,.119],[.065,.11,.118],[.089,.108,.115]],20);
      loft(thigh,jersey,[[.072,.111,.12],[.095,.109,.117]],20);
    }else{
      loft(thigh,shorts,[[-.093,.038,.05],[-.067,.09,.097],[-.012,.11,.123],
        [.055,.112,.125],[.141,.112,.119],...(neoprene?
        [[.235,.096,.096],[.304,.081,.085],[.363,.064,.076]] :
        [[.234,.103,.111],[.266,.102,.107],[.295,.104,.108],[.318,.103,.106]])],20);
      if(!neoprene){
        loft(thigh,veteran?navy:ryan?ink:sea,[[.292,.105,.109],[.319,.105,.107]],20);
        if(!ryan)loft(thigh,swimmer?gold:bone,[[.266,.104,.109],[.277,.104,.11]],20);
        if(swimmer)loft(thigh,0x21bed4,[[.198,.108,.111],[.25,.105,.111]],20);
        if(veteran)loft(thigh,gold,[[.216,.107,.114],[.258,.105,.111]],20);
      }
      stroke(thigh,fabriel?cobalt:veteran?aqua:uncle?0x388bb8:swimmer?gold:elsa?jersey:bodyboard?aqua:navy,[V(s*.097,-.05),V(s*.112,.067),V(s*.112,.137),
        V(s*(fabriel?.085:neoprene?.088:.103),.252),V(s*(fabriel?.069:neoprene?.079:.105),.313)],[.014,.014]);
    }
    const calf=[[-.046,.018,.019],[-.021,.05,.054],[.042,.053,.06],
      [.083,.052,.065,0,.01],[.136,.057,.069,0,.016],[.189,.056,.064,0,.014],
      [.27,.044,.05,0,.006],[.35,.031,.042],[.404,.031,.042],[.43,.037,.041],[.465,.022,.029]];
    // Bury the ankle stripe in the actual calf rings so it cannot clip.
    if(fabriel&&!tropical){
      calf.splice(7,0,[.283,.042,.049,0,.005],[.284,.042,.049,0,.005],
        [.314,.037,.046,0,.003],[.315,.037,.046,0,.003]);
      loft(shin,i=>i===8||i===9?cobalt:leg,calf);
    }else loft(shin,leg,calf);
    if(s<0&&!swimmer&&!float){
      loft(shin,ink,[[.343,.039,.051],[.349,.043,.052],[.399,.043,.051],[.406,.039,.049]]);
      loft(shin,sea,[[.353,.044,.053],[.365,.044,.053]]);
    }
    // +Z runs towards the toes. A fin is part of the foot mesh so it
    // remains attached to the same ankle during a tumble.
    if(swimmer||bodyboard){
      foot.name=s>0?'Right swim fin':'Left swim fin';
      if(bodyboard){
        loft(shin,aqua,[[.245,.05,.061],[.275,.046,.052]],16);
        foot.scale.z=.82;
      }
      loft(foot,ink,[[-.069,.022,.02,0,.04],[-.049,.044,.045,0,.034],
        [.016,.051,.06,0,.022],[.114,.066,.042,0,.041],[.175,.07,.029,0,.056],
        [.196,.066,.016,0,.061]],18,V(),Z,X,.77);
      loft(foot,(_i,_a,p)=>p.z>.27+.35*p.x*s?0xffcd21:bodyboard?jersey:0x055896,[
        [.114,.062,.02,0,.059],[.199,.084,.013,0,.064],[.247,.091,.01,0,.07],
        [.286,.096,.009,0,.073],[.337,.097,.007,0,.077],[.399,.095,.006,0,.085],
        [.415,.086,.005,0,.09]],22,V(),Z,X,.45);
      for(const side of [-1,1])stroke(foot,ink,[V(.048*side,-.04,.075),V(.077*side,-.058,.169),
        V(.095*side,-.073,.3),V(.091*side,-.087,.405)],[.014,.006]);
    }else{
      loft(foot,tan,[[-.067,.011,.014,0,.047],[-.058,.03,.031,0,.045],
        [-.027,.039,.054,0,.028],[.014,.039,.056,0,.02],[.049,.039,.042,0,.03],
        [.102,.046,.03,0,.044],[.141,.051,.027,0,.054],[.16,.045,.017,0,.061]],14,V(),Z,X);
      for(let i=0;i<5;i++) {
        oval(foot,tan,V(s*(.039-i*.019),-.066,.154+.006*i),.011,.012,.022+.002*i,Y,X,8);
      }
    }

    if(elsa&&!tropical){
      loft(shin,jersey,[[.185,.059,.068,0,.014],[.27,.046,.052,0,.006],[.316,.039,.048]],20);
      loft(shin,frost,[[.184,.06,.069,0,.013],[.201,.058,.068,0,.013]],20);
    }
    const arm=[[.024,.068,.074],[.09,.063,.067],[.155,.053,.06],[.202,.052,.063],
      [.239,.046,.052],[.293,.039,.041],[.319,.034,.041],[.346,.021,.022],[.352,.006,.006]];
    const sleeve=[[-.078,.011,.019],[-.061,.051,.059],[-.032,.075,.079],
      [.002,.083,.089],[.043,.081,.086],[.096,.073,.074],[.132,.067,.071],[.161,.066,.069]];
    if(!bay&&!tropical&&(swimmer||float))loft(upper,skin,[...sleeve.slice(0,5),...arm.slice(1)],20);
    else{
      loft(upper,armColor,arm);
      if(dyes)printShirt(upper,sleeve,true);
      else loft(upper,tropical?sleeveColor:elsa?amethyst:veteran?gold:fabriel?cobalt:jersey,sleeve,20);
      if(tropical&&!bodyboard&&!fabriel){
        loft(upper,uncle?gold:hem,[[.132,.069,.073],[.163,.067,.071]],20);
      }else if(veteran)loft(upper,navy,[[.108,.074,.076],[.165,.068,.072]],20);
    }
    if(uncle&&!dyes)aloha(upper,sleeve,true);
    if((elsa&&!tropical)||fabriel) {
      loft(upper,fabriel?bone:frost,[[.112,.073,.076],[.131,.07,.073]],20);
      loft(upper,fabriel?red:jersey,[[.154,.068,.072],[.163,.067,.071]],20);
    }
    loft(lower,!tropical&&fabriel?0x13162b:armColor,[[-.034,.017,.018],[-.009,.038,.039],[.039,.047,.047],[.085,.046,.048],
      [.13,.039,.042],[.21,.026,.033],[.245,.024,.032],[.27,.026,.031],[.28,.015,.022]]);
    if(fabriel&&!tropical)loft(lower,red,[[.216,.028,.035],[.249,.027,.034]],16);
    if(bay)loft(lower,swimmer?gold:ryan?cobalt:float?teal:uncle?sea:veteran?aqua:jersey,[[.217,.03,.036],[.23,.029,.035]],16);
    if(ryan&&!tropical)loft(lower,navy,[[.232,.027,.035],[.262,.026,.033]],16);
    if(bodyboard){
      // Two inflated chambers per arm. Build them in the upper arm
      // frame so flotation cuffs stay on through every pose.
      upper.name=s>0?'Right water wing':'Left water wing';
      for(const offset of [.06,.155]){
        loft(upper,sunshine,[[offset,.082,.082],[offset+.008,.111,.112],
          [offset+.026,.124,.126],[offset+.07,.124,.126],
          [offset+.085,.115,.115],[offset+.094,.084,.084]],20,V(),Y,X,.68);
      }
      loft(upper,0xff9228,[[.148,.123,.123],[.163,.123,.123]],20,V(),Y,X,.68);
      loft(lower,bone,[[.188,.035,.039],[.203,.032,.036]],16);
      loft(lower,aqua,[[.218,.028,.035],[.245,.026,.034]],16);
    }
    if(elsa&&!tropical){
      loft(lower,0x00e2c2,[[.128,.042,.045],[.154,.039,.043]],16);
      loft(lower,jersey,[[.173,.036,.039],[.247,.027,.035]],16);
    }
    if(veteran&&s<0){
      loft(lower,ink,[[.195,.035,.04],[.241,.033,.037]],16);
      oval(lower,gold,V(-.033,.219,0),.009,.028,.028);
      oval(lower,navy,V(-.04,.219,0),.006,.022,.022);
      stroke(lower,aqua,[V(-.046,.222,-.013),V(-.046,.219,0),V(-.046,.232,.005)],[.002,.002]);
    }
    // Palm in the +Y direction, fingers slightly parted.
    loft(hand,skin,[[-.023,.026,.019],[.017,.035,.022],[.057,.042,.022],[.092,.039,.016],[.1,.029,.013]]);
    if(float&&s<0){
      loft(lower,gold,[[.214,.03,.035],[.232,.028,.034]],16);
      margarita(tools,hand,skin);
      continue;
    }
    for(let f=0;f<4;f++){
      const x=(f-1.5)*.019, d=[.071,.086,.082,.065][f];
      stroke(hand,skin,[V(x,.09,0),V(1.15*x,.10+.42*d,.004),V(1.43*x,.091+d,.019)],[.010,.006]);
    }
    // Leave the thumb above the deck when the fingers wrap the rail.
    builds.get(hand).thumb=builds.get(hand).positions.length/3;
    stroke(hand,skin,[V(-s*.022,.03,.002),V(-s*.047,.054,.014),V(-s*.061,.087,.021)],[.017,.009]);
  }
  if(veteran){
    // Add girth in each joint's local cross section. Keep the lengths
    // and local transforms unchanged for inverse kinematics and falls.
    function widen(node,k){
      const p=builds.get(node).positions;
      for(let i=0;i<p.length;i+=3){p[i]*=k;p[i+2]*=k}
    }
    widen(pelvis,1.22);
    for(const l of limbs){
      widen(l.thigh,1.18);widen(l.shin,1.14);
      widen(l.upper,1.32);widen(l.lower,1.23);widen(l.hand,1.08);
    }
  }
  const fabric = poseOnly?null:new T.MeshStandardMaterial({vertexColors:true,roughness:.65,metalness:0});
  const cloth=dyes?islandCloth(T,print):null;
  const printed=cloth?fabric.clone():null;
  if(printed)printed.map=cloth;
  const gloss = poseOnly?null:new T.MeshStandardMaterial({vertexColors:true,roughness:ryan?.45:.28,metalness:0,map:cloth});
  // Slim the neoprene panels and limbs around their existing bone
  // axes, keeping joint lengths and the board geometry intact.
  if(fabriel){
    function tailor(joint,width,depth){
      const p=builds.get(joint).positions;
      for(let i=0;i<p.length;i+=3){p[i]*=width;p[i+2]*=depth}
    }
    tailor(chest,.842,.77);
    tailor(pelvis,.83,.78);
    for(const {upper,lower,thigh,shin} of limbs){
      tailor(upper,.78,.76);tailor(lower,.80,.82);
      tailor(thigh,.81,.78);tailor(shin,.84,.82);
    }
  }
  if(poseOnly){
    // Kinematic grip code still writes a finger morph slot. Keep the
    // joint and that CPU-only slot, without constructing any skin mesh.
    for(const {hand} of limbs){
      hand.add(Object.assign(new T.Group(),{morphTargetInfluences:[0]}));
    }
  }else{
    for(const [node,m] of builds){
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(m.positions,3));
      g.setAttribute('color',new T.Float32BufferAttribute(m.rgb,3));
      g.setIndex(m.indices); g.computeVertexNormals();
      if(m.uv){
        // Fixed white texel for buttons, skin, instrument and fin geometry.
        while(m.uv.length<m.positions.length/3*2)m.uv.push(.5,.255);
        g.setAttribute('uv',new T.Float32BufferAttribute(m.uv,2));
        if(m.seam){
          const {start,stride,end}=m.seam,n=g.attributes.normal;
          for(let j=start;j<=end;j+=stride){
            const k=j+stride-1;
            const v=V().fromBufferAttribute(n,j).add(V().fromBufferAttribute(n,k)).normalize();
            n.setXYZ(j,v.x,v.y,v.z);n.setXYZ(k,v.x,v.y,v.z);
          }
        }
      }
      if(m.thumb){
        // Bend the four fingers around the outside of the rail. The palm
        // faces along local Y and the nails turn toward local Z.
        const grip=g.clone(),attr=grip.attributes.position;
        for(let i=0;i<m.thumb;i++){
          const arc=attr.getY(i)-.074;
          if(arc<=0)continue;
          const angle=Math.min(2.35,arc/.036),rest=arc-.036*angle;
          const radius=.036-attr.getZ(i);
          attr.setY(i,.074+radius*sin(angle)+rest*cos(angle));
          attr.setZ(i,.036-radius*cos(angle)+rest*sin(angle));
        }
        grip.computeVertexNormals();
        g.morphAttributes.position=[attr];
        g.morphAttributes.normal=[grip.attributes.normal];
      }
      const mesh=new T.Mesh(g,node===deck?gloss:m.uv?printed:fabric);
      mesh.castShadow=true; mesh.receiveShadow=true;
      node.add(mesh);
    }
  }
  builds.clear();
  // Draw a tinted copy between the sea and the opaque hull. Bias only its
  // depth test so we see the shallow deck through water, without seeing
  // through a distant breaking lip. The real hull covers everything dry.
  const [,beam,radius,rocker]=float?[0,loungeHull.beam,loungeHull.radius,0]:profile(0),keel=radius-rocker;
  const submerged=poseOnly?new T.Group():new T.Mesh(deck.children[0].geometry,new T.ShaderMaterial({
    vertexColors:true,blending:T.CustomBlending,depthWrite:false,
    uniforms:{draft:{value:0},keel:{value:keel}},
    vertexShader:`
      uniform float draft,keel;
      varying vec4 tint;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*eye;
        vec4 nearWater=projectionMatrix*vec4(0.,0.,min(-.06,eye.z+.52),1.);
        gl_Position.z=nearWater.z/nearWater.w*gl_Position.w;
        float depth=max(0.,draft-keel-position.y);
        float alpha=.65*smoothstep(0.,.045,draft)*exp(-7.*depth);
        tint=vec4(sqrt(color)*vec3(.46,.91,.99),alpha);
      }`,
    fragmentShader:`
      varying vec4 tint;
      void main(){gl_FragColor=tint;}`
  }));
  submerged.renderOrder=-1;
  submerged.visible=false;
  deck.add(submerged);
  const leashAttr=leash.children[0]?.geometry.attributes.position;
  const rest=leashAttr?.array.slice(), cord=[];
  for(let i=0;i<(leashAttr?.count??0);i++){
    const x=leashAttr.getX(i);
    const attach=Math.max(0,Math.min(1,bodyboard?(plug-x)/(plug-cuffRest.x):(x+.79)/.26));
    const sway=bodyboard?.31*sin(PI*attach):Math.max(0,(plug-x)*3.5);
    if(attach+sway>0) cord.push([i,attach,sway]);
  }
  let contactFade=0;
  let footLift=0,slideX=0,slideZ=0;
  function updateCord(ankle,knee,t,w){
    if(poseOnly)return;
    const cuff=ankle.clone().lerp(knee,.13).multiplyScalar(body.scale.x).sub(cuffRest);
    cuff.x+=slideX;cuff.y+=footLift;cuff.z+=slideZ;
    const bounce=.021*sin(5*t), drift=.075*sin(3.1*t);
    for(const [i,attach,sway] of cord) {
      leashAttr.setXYZ(i,rest[3*i]+cuff.x*attach,
        rest[3*i+1]+cuff.y*attach+bounce*sway,rest[3*i+2]+cuff.z*attach+drift*sway);
    }
    leashAttr.needsUpdate=true;
    deckContact(Math.min(1,w*9+footLift*18));
  }
  function deckContact(fade){
    if(poseOnly)return;
    if(fade!==contactFade) {
      const attr=deck.children[0].geometry.attributes.color;
      for(const [i,v,d] of contact) attr.array[i]=v+fade*d;
      attr.needsUpdate=true;
      contactFade=fade;
    }
  }
  function boneBetween(j,a,b,right=X){
    j.position.copy(a);
    j.quaternion.setFromRotationMatrix(basis(b.clone().sub(a),right));
  }
  const upperArm=.308,forearm=.266;
  const atChest=(x,y,z)=>V(x,y,z).applyQuaternion(chest.quaternion).add(chest.position);
  // The wrist fixes reach. Project the pose's preferred bend onto the
  // elbow circle, keeping both segments the same length across poses.
  function elbowAt(shoulder,axis,d,bend){
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    const along=(d*d+upperArm**2-forearm**2)/(2*d);
    return shoulder.clone().addScaledVector(axis,along)
      .addScaledVector(bend,sqrt(Math.max(0,upperArm**2-along**2)));
  }
  function poseArm(upper,lower,shoulder,wrist,axis,d,bend){
    const elbow=elbowAt(shoulder,axis,d,bend);
    const hinge=axis.clone().cross(bend);
    boneBetween(upper,shoulder,elbow,hinge);
    boneBetween(lower,elbow,wrist,hinge);
  }
  function kneePosition(hip,ankle,pole,clearance=-Infinity){
    const d=ankle.clone().sub(hip), distance=d.length();
    d.normalize();
    const along=(.445**2-.43**2+distance**2)/(2*distance);
    const side=pole.addScaledVector(d,-pole.dot(d)).normalize();
    const center=hip.clone().addScaledVector(d,along);
    const radius=sqrt(Math.max(.001,.445**2-along**2));
    if(center.y+side.y*radius<clearance&&Math.abs(d.y)<.99999){
      // Swivel around the hip-ankle axis to clear the deck without
      // stretching either segment or moving the planted foot.
      const up=Y.clone().addScaledVector(d,-d.y);
      const rise=Math.min(1,(clearance-center.y)/(radius*up.length()));
      up.normalize();
      side.addScaledVector(up,-side.dot(up)).normalize()
        .multiplyScalar(sqrt(Math.max(0,1-rise*rise))).addScaledVector(up,rise);
    }
    return center.addScaledVector(side,radius);
  }
  // The shoulder and hip animations run in board coordinates, keeping the
  // rider in contact with the deck as the nose tips down on the drop.
  const smooth=(v,a,b)=>smoothstep(a,b,v);
  const rotation=(x,y,z)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'ZXY'));
  for(const limb of limbs){
    if(float)continue;
    // Wrist offset puts the knuckles at each board's actual half beam.
    const x=.203+.055*limb.s,[,width,thickness,height]=profile(x);
    limb.rail=V(x,height+thickness+.025,-limb.s*(width-.067)).divideScalar(stature);
    limb.palm=new T.Quaternion().setFromRotationMatrix(basis(V(0,-.07,-limb.s),V(-limb.s)));
  }
  function paddle(t,u,effort,strokeTime,grab) {
    // On the way down fold the body toward the board and extend the
    // legs back as the hands close. Hold that pose through touchdown.
    const tuck=grab*(1-smooth(u,.52,.94));
    const hands=Math.max(tuck,smooth(u,0,.20)), arch=smooth(u,.13,.39), leap=smooth(u,.27,.56);
    const balance=smooth(u,.48,1);
    const release=smooth(u,.36+.12*grab,.83+.17*grab), turn=smooth(u,.40,.85);
    const twist=(1-hands)*sin(strokeTime)*(.075+.095*effort);
    const hip=V(-.121-.049*leap,.18+.46*leap+.024*arch,0).lerp(pelvis.position,balance);
    hip.lerp(V(-.121+.044*leap,.178+.379*smooth(u,.15,.61),0),tuck);
    pelvis.position.copy(hip);
    const hips=rotation(.28*twist,PI/2,-1.61+.45*leap);
    pelvis.quaternion.copy(hips.slerp(pelvis.quaternion,turn));
    chest.position.copy(hip);
    const extension=.255+.047*effort+.021*sin(t*3.7)+.48*(arch-leap);
    const angle=extension+tuck*(.177+.052*leap-extension);
    const back=rotation(twist,PI/2+.27*twist,-PI/2+angle);
    chest.quaternion.copy(back.slerp(chest.quaternion,balance));
    head.position.copy(atChest(0,.596,.039)).add(V(.044,.032+.038*(1-balance),.002));
    head.quaternion.copy(rotation(0,PI/2+.055*sin(t*2.03),-.21-.48*sin(PI*u))
      .slerp(head.quaternion,balance));
    for(const {s,thigh,shin,foot,upper,lower,hand,rail,palm:grip,wingPole} of limbs){
      const f=wingPole?foot.position.x>0:s>0;
      const socket=V(.096*s,0,0).applyQuaternion(pelvis.quaternion).add(hip);
      const plant=f ? smooth(u,.409-.28*grab,.747+.115*grab)
        : smooth(u,.414-.28*grab,.671+.10*grab);
      const ankle=V(-.985+.043*leap,.208+.022*s*cos(strokeTime)*(1-hands)+.046*leap,
        -.104*s).lerp(foot.position,plant);
      ankle.y+=(.050+.026*grab)*sin(PI*plant);
      const planted=wingPole||(f?V(1,0,.55):V(.52,-.22,.97));
      const pole=V(.12,-1,-s*.14).lerp(planted,smooth(u,.38,.68));
      const retract=V(.35,-1,-s*.20).lerp(V(.43,-.38,-s*.68),smooth(u,.10,.38))
        .lerp(planted,smooth(u,.44,.91));
      const knee=kneePosition(socket,ankle,pole.lerp(retract,grab),grab ? .14*grab : -Infinity);
      if(!wingPole)knee.lerp(shin.position,smooth(u,.76,1));
      const across=V(0,0,-1).lerp(X,smooth(u,.40+.09*grab,.85+.08*grab));
      boneBetween(thigh,socket,knee,across);
      boneBetween(shin,knee,ankle,across);
      foot.position.copy(ankle);
      foot.quaternion.copy(rotation(0,PI/2,-2.76+1.01*leap)
        .slerp(foot.quaternion,plant));
      if(!f) updateCord(ankle,knee,t,(1-plant)*.12);

      // Opposing strokes. During recovery the elbow comes clear first,
      // then both palms plant on the rails for the push off the deck.
      const shoulder=atChest(s*.209,.44,.009);
      const reach=s*cos(strokeTime), pull=s*sin(strokeTime);
      const wrist=V((.422+.073*effort)*reach,-.228-(.221+.10*effort)*pull,
        -s*(.117+.132*Math.max(0,-pull))).add(shoulder)
        .lerp(V(.192,.075,-s*.166).lerp(rail,grab),hands).lerp(hand.position,release);
      wrist.z-=s*.14*sin(PI*release);
      wrist.y+=.025*sin(PI*grab)*(1-hands)*(1-release);
      const axis=wrist.clone().sub(shoulder);
      const d=Math.max(.082,Math.min(.572,axis.length()));
      axis.normalize();
      wrist.copy(shoulder).addScaledVector(axis,d);
      const bend=V(-.68,.67,-s*.69).lerp(V(-.93,.08,-s*(.35+.41*grab)),hands)
        .lerp(V(-.18,-.94,-s*.74),smooth(u,.40,.69))
        .lerp(lower.position.clone().sub(shoulder).multiplyScalar(3.2),smooth(u,.74,1));
      const elbow=elbowAt(shoulder,axis,d,bend);
      elbow.lerp(lower.position,smooth(u,.83,1));
      // Keep the forearm roll inherited from a heavily banked stance.
      const restore=smooth(u,.78,1);
      const upperRight=Z.clone().lerp(X.clone().applyQuaternion(upper.quaternion),restore);
      const lowerRight=Z.clone().lerp(X.clone().applyQuaternion(lower.quaternion),restore);
      boneBetween(upper,shoulder,elbow,upperRight);
      boneBetween(lower,elbow,wrist,lowerRight);
      hand.position.copy(wrist);
      const catchAngle=(.34+.92*Math.max(0,pull)-.29*reach)*(1-hands)+.04*hands;
      const palm=new T.Quaternion().setFromRotationMatrix(basis(V(cos(catchAngle),-sin(catchAngle),0),V(0,0,-1)));
      hand.quaternion.copy(palm.slerp(grip,grab).slerp(hand.quaternion,release));
      hand.children[0].morphTargetInfluences[0]=grab*(1-smooth(u,.43,.64));
    }
  }
  // Place the estimated centre of mass over the midpoint of the soles
  // along the loaded axis. Rotate the upper body, then solve both legs
  // against the original ankle contacts. No change to the board or feet.
  const supportPoint=V(-.075,.060,0).divideScalar(stature);
  const upperBody=[pelvis,chest,head,...limbs.flatMap(l=>[l.upper,l.lower,l.hand])];
  const rig={deckContact,body,pelvis,chest,head,limbs,group,board,deck,leash,supportPoint,submerged,swimmer,
    bodyboard,float,riderMass:float?67:bodyboard?21.5:veteran?110:undefined,
    // Opt in by rider, independent of climate, gear, and name aliases.
    breakawayLimbs:ryan||veteran||fabriel||uncle||swimmer,
    hull:{keel,half,beam,thickness:2*radius}};
  if(swimmer)board.visible=leash.visible=deck.visible=false;
  function clearWrist({upper,lower,hand}){
    // On a very steep bank, lift the low arm around its shoulder.
    if(hand.position.y>=.16)return;
    const reach=hand.position.clone().sub(upper.position);
    const rise=Math.min(.99,(.16-upper.position.y)/reach.length());
    const direction=reach.clone().setY(0).normalize().multiplyScalar(sqrt(1-rise*rise)).setY(rise);
    const lift=new T.Quaternion().setFromUnitVectors(reach.normalize(),direction);
    for(const joint of [lower,hand]){
      joint.position.sub(upper.position).applyQuaternion(lift).add(upper.position);
      joint.quaternion.premultiply(lift);
    }
    upper.quaternion.premultiply(lift);
  }
  function balancePose(target,c,lean,t,stand){
    const correction=new T.Quaternion();
    const bend=new T.Quaternion();
    for(let pass=0;pass<4;pass++){
      const axis=riderCenter(rig).sub(supportPoint).normalize();
      correction.setFromUnitVectors(axis,target);
      bend.premultiply(correction);
      for(const joint of upperBody){
        joint.position.sub(supportPoint).applyQuaternion(correction).add(supportPoint);
        joint.quaternion.premultiply(correction);
      }
      // Keep the pelvis inside the reach of both legs. Translate the
      // entire upper chain together so shoulders and hands stay connected.
      const shift=V();
      for(const {s,ankle,socket} of limbs){
        socket.set(s*.096,0,0).applyQuaternion(pelvis.quaternion).add(pelvis.position);
        const reach=socket.clone().add(shift).sub(ankle);
        if(reach.length()>.864)shift.addScaledVector(reach,.864/reach.length()-1);
      }
      for(const joint of upperBody)joint.position.add(shift);
      for(const limb of limbs)clearWrist(limb);
      const kneeBank=new T.Quaternion().slerp(bend,.48);
      for(const {s,socket,ankle,thigh,shin,wingPole} of limbs){
        socket.add(shift);
        const pole=wingPole?wingPole.clone():s>0?V(1,0,.54+.21*lean):V(.49+.25*c,-.2,.97);
        // A knee tracks the toes, with less bank than the torso.
        const knee=kneePosition(socket,ankle,pole.applyQuaternion(kneeBank),.19);
        boneBetween(thigh,socket,knee);
        boneBetween(shin,knee,ankle);
        if(s<0&&pass===3&&stand>=1)updateCord(ankle,knee,t,0);
      }
    }
  }
  // A bend at the knee and a lag at the ankle carry the kick through
  // each fin. Forward kinematics retain the ragdoll's leg lengths.
  function flutter({s,socket,ankle,thigh,shin,foot},t,phase,effort,coast){
    const beat=phase*3;
    // On the foam board the hips are higher relative to the water.
    const lift=(bodyboard?-.28-.105*effort:-.12-.08*effort)+
      s*(.032*sin(3.7*t)*coast+(bodyboard?.132:.214)*sin(beat)*effort);
    const shinAngle=bodyboard?lift+.074+effort*(.09-.072*s*cos(beat)):
      lift+.119+effort*(.21-.174*s*cos(beat));
    const direction=a=>V(-cos(a),sin(a),-.047*s).normalize();
    socket.set(s*.096,0,0).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const knee=socket.clone().addScaledVector(direction(lift),.445);
    ankle.copy(knee).addScaledVector(direction(shinAngle),.43);
    boneBetween(thigh,socket,knee,Z);
    boneBetween(shin,knee,ankle,Z);
    foot.position.copy(ankle);
    foot.quaternion.copy(rotation(0,PI/2,PI-shinAngle-.22*s*effort*cos(beat-.45)));
    if(bodyboard&&s<0)updateCord(ankle,knee,t,0);
  }
  function boogie(t,effort,phase,turn,grab){
    // The child's joints use the same local lengths. Rail positions
    // come from the real hull, transformed into that smaller rig.
    const scale=body.scale.x;
    const hip=pelvis.position.set(-.338/scale,.19,.029*turn);
    const bank=(.14*turn+.029*effort*sin(phase*3))*(1-.53*grab);
    pelvis.quaternion.copy(rotation(.45*bank,PI/2,-PI/2+.08));
    chest.position.copy(hip);
    chest.quaternion.copy(rotation(bank,PI/2,-PI/2+.292+.018*sin(t*2.5)-.035*effort-.163*grab));
    head.position.copy(atChest(0,.597,.042)).add(V(.05,.087-.02*grab,0));
    head.quaternion.copy(rotation(-.08*turn,PI/2+.23*turn+.045*cos(t*1.7),-.13-.10*effort-.19*grab));
    for(const limb of limbs){
      const {s,upper,lower,hand,palm}=limb;
      flutter(limb,t,phase,effort,1-effort);
      const shoulder=atChest(s*.209,.44,.009);
      const x=.17+.02*s*turn+.034*grab,[,width,depth,rocker]=profile(x);
      const wrist=V(x,rocker+depth+.014,-s*(width-.044)).divideScalar(scale);
      const axis=wrist.clone().sub(shoulder),d=axis.length();
      axis.normalize();
      const bend=V(-.62,.63-.317*grab,-s);
      poseArm(upper,lower,shoulder,wrist,axis,d,bend);
      hand.position.copy(wrist);
      hand.quaternion.copy(palm);
      hand.children[0].morphTargetInfluences[0]=.80+.20*grab;
    }
  }
  // Crawl and six-beat flutter kick. Motion is driven by the same stroke
  // phase and effort that produce thrust. No pose change at wave capture
  // while pulling. Easing off opens the leading arm into a planing hand.
  let lastSwim=-Infinity,pullWeight=0,planingPose=0;
  function swim(t,effort,phase,riding,turn){
    // A stroke can end with the leading hand all the way behind the hip.
    // Give it time to reach around again as the swimmer settles into trim.
    const dt=t-lastSwim;
    const follow=dt>=0&&dt<.6?-Math.expm1(-6*dt):1;
    lastSwim=t;
    pullWeight+=(smooth(effort,0,1)-pullWeight)*follow;
    planingPose+=(+riding-planingPose)*follow;
    const coast=1-pullWeight,glide=planingPose*coast;
    const bank=.27*sin(phase)*pullWeight+.25*turn;
    const hip=pelvis.position.set(-.057,.111+.009*sin(2.5*t),0);
    pelvis.quaternion.copy(rotation(.52*bank,PI/2,-PI/2+.08));
    chest.position.copy(hip);
    chest.quaternion.copy(rotation(bank,PI/2+.09*turn,-PI/2+.187+.102*glide+.017*sin(t*2.5)));
    head.position.copy(atChest(0,.596,.039)).add(V(.05,.069,0));
    head.quaternion.copy(rotation(.18*bank,PI/2+.28*turn+.11*pullWeight*cos(phase),-.25-.37*pullWeight));
    for(const limb of limbs){
      const {s,upper,lower,hand}=limb;
      flutter(limb,t,phase,effort,coast);
      const shoulder=atChest(s*.209,.44,.009);
      const reach=s*cos(phase),pull=s*sin(phase),lead=s>0;
      const sweep=.105+.138*Math.max(0,-pull);
      const target=V(lead?.554:-.544,lead?-.091:-.14,lead?.043:.06);
      target.lerp(V(.17,-.225,-s*.265),1-planingPose);
      target.lerp(V(.54*reach,-.114-.39*pull,-s*sweep),pullWeight);
      target.z-=s*.244*sin(PI*pullWeight);
      const d=Math.min(.573,target.length()),axis=target.normalize();
      const wrist=shoulder.clone().addScaledVector(axis,d);
      // Keep the pole in the sagittal plane. The palm sweeps outboard
      // during the recovery, so a lateral pole would flip the elbow as
      // the forearm moves through it.
      const bend=V(-.72,.57,-s*.32*Math.max(0,pull)*pullWeight);
      poseArm(upper,lower,shoulder,wrist,axis,d,bend);
      const pitch=(.32+.94*Math.max(0,pull)-.22*reach)*pullWeight+
        (lead?.05:PI-.05)*glide+.4*(coast-glide);
      const palm=V(cos(pitch),-sin(pitch),0);
      boneBetween(hand,wrist,palm.add(wrist),Z);
      hand.children[0].morphTargetInfluences[0]=0;
    }
  }
  function update({t=0,twist=0,armSweep=0,airTuck=0,separation=0,footX=0,footZ=0,crouch=.5,lean=0,balance=null,brace=0,trim=0,legExtension=0,wipe=0,roll=0,pitch=0,stand=1,effort=0,stroke=0,grab=0,riding=false,turnInput=0,stance=undefined,sip=0,brake=0,glass=undefined}={}){
    slideX=footX;slideZ=footZ;
    body.position.set(footX,separation,footZ);
    footLift=separation;
    if(float)return lounge({V,X,Y,Z,rotation,boneBetween,poseArm,atChest,smooth},rig,t,stroke,effort,turnInput,brake,sip,glass);
    if(swimmer)return swim(t,Math.max(0,Math.min(1,effort)),stroke,riding,turnInput);
    if(bodyboard)return boogie(t,Math.max(0,Math.min(1,effort)),stroke,turnInput,grab);
    const breathe=sin(t*2.36), flex=sin(t*3.83+.3);
    // Soften the knees and reach out as support fades. This precedes
    // balancePose so the loaded axis and both ankle contacts still hold.
    // Convert the simulated hip stroke from metres to joint space.
    // Deep flexion can use the full travel even when the torso has
    // reached its maximum crouch. Feet retain their unpumped contacts.
    const base=Math.max(0,Math.min(1,crouch+.28*brace+.27*airTuck)),w=wipe;
    const lift=legExtension/stature;
    const c=Math.max(0,Math.min(1,base-lift/.305));
    // Transfer the support point between the feet while keeping
    // the mass axis above it aligned with the measured reaction.
    supportPoint.x=(-.075+.13*trim)/stature;
    const loaded=balance&&!w;
    // Keep the chest open instead of adding the full forward crouch
    // on top of an already deep toe-side turn.
    const carve=loaded?smooth(balance.z,.28,.86):0;
    const r=loaded?0:Math.max(-.62,Math.min(.62,-roll));
    const p=loaded?0:Math.max(-.47,Math.min(.47,pitch));
    const hip=V(-.059-.05*lean+.29*p-.049*c,
      .876-.305*base+lift+.009*breathe-.04*Math.abs(p)-.08*Math.abs(r),
      -.049-.097*c-.24*r+.015*flex+.105*carve);
    pelvis.rotation.set(-.05-r*.4,.19-.07*lean,-.05-p*.36,'YXZ');
    // Wing only. Swing the pelvis through a forward-facing position.
    // Feet pass side by side on separate tracks. The second foot
    // lifts only after the first has landed. Keep the same leg solver,
    // load line and physical left/right joints on both tacks.
    if(stance)pelvis.rotateY((PI/2-.19)*(1-stance.feet));
    // Keep both soles planted. On a steep pitch the trailing leg limits
    // how far the rider can stand up while still keeping the knees soft.
    for(const limb of limbs) {
      const {s,socket,ankle,home}=limb;
      socket.set(s*.096,0,0).applyQuaternion(pelvis.quaternion);
      if(stance||limb.wingPole){
        const rightLeads=!stance||stance.feet>=0;
        limb.foot.name=s>0?(rightLeads?'Right foot (front)':'Right foot (rear)'):
          (rightLeads?'Left foot (rear)':'Left foot (front)');
      }
      if(stance){
        const lead=stance.feet,{front,lift,cross,x,z}=footTarget(s,lead);
        ankle.set(x,.136+lift+.012*(1-front),z);
        limb.toe=PI/2-lead*(1.21-.45*front);
        limb.wingPole=V(.58+.34*front,-.15*(1-front),(.94-.36*front)*lead-s*.39*cross);
      }else{
        ankle.copy(home);
        if(s<0)ankle.y=.137+.028*base;
        limb.wingPole=null;
      }
      if(fabriel){
        // Anchor the soles in deck metres before solving both knees.
        ankle.y-=.078;
        ankle.divideScalar(stature);
        ankle.y+=.078;
      }
      const dx=socket.x+hip.x-ankle.x, dz=socket.z+hip.z-ankle.z;
      hip.y=Math.min(hip.y,ankle.y-socket.y+sqrt(Math.max(0,.864**2-dx*dx-dz*dz)));
    }
    pelvis.position.copy(hip);
    chest.position.copy(hip);
    chest.rotation.set(.11+.29*c-r*.72-.39*carve+.014*flex,.53+.2*lean+.036*breathe,
      -.185-.38*c+.17*lean-p*.65+.12*carve+.022*flex-.28*airTuck,'ZXY');
    head.position.copy(atChest(0,.596,.039)).add(V(.044,.032,.002));
    head.rotation.set(.076+.11*c-r*.72-.49*carve+.024*flex,1.276+.11*lean+.04*sin(t*1.57),-.06-.77*p,'ZXY');
    if(stance)head.rotateY(.29*(1-stance.tack));
    for(const {s,thigh,shin,foot,upper,lower,hand,socket,ankle,wingPole,toe} of limbs) {
      const f=s>0;
      socket.add(hip);
      const knee=kneePosition(socket,ankle,wingPole?wingPole.clone():f?V(1,0,.54+.21*lean):V(.49+.25*c,-.2,.97));
      if(!loaded&&!f&&(stand>=1||w)) updateCord(ankle,knee,t,w);
      boneBetween(thigh,socket,knee);
      boneBetween(shin,knee,ankle);
      foot.position.copy(ankle);
      if(stance)foot.rotation.set(.021,toe,0,'YXZ');
      else foot.rotation.set(f ? .016 : .088+.193*base,f ? .82 : .18,0,'YXZ');
      const shoulder=atChest(s*.209,.44,.009);
      const a=f ? .74+.20*c-.42*lean+.11*flex : .30-.26*c+.34*lean+.105*breathe;
      const b=f ? -.12+.19*c-.32*lean+.084*breathe : .14+.41*c+.23*lean+.095*flex;
      const armPitch=a+s*p*.7-w*1.21-brace*(f?.89:.37);
      const elbowPitch=b+s*p*.8-w*1.59-.54*brace;
      const elbow=shoulder.clone().addScaledVector(
        V(s*cos(armPitch),-sin(armPitch),f ? .1-.28*c : -.15+.18*lean).normalize(),upperArm);
      // Bring the leading hand down near the forward thigh. Draw
      // the trailing elbow back and keep a bend in both arms.
      if(airTuck){
        const target=f?knee.clone().sub(shoulder).add(V(.075,0,-.12)):V(-.62,-.96,.15);
        elbow.sub(shoulder).normalize().lerp(target.normalize(),airTuck)
          .setLength(upperArm).add(shoulder);
      }
      const wrist=elbow.clone().addScaledVector(
        V(s*cos(elbowPitch),-sin(elbowPitch),f ? .29 : .49+.15*flex).normalize(),forearm);
      if(airTuck){
        const target=f?knee.clone().sub(elbow).add(V(.21,-.08,.01)):V(.38,-.69,.29);
        wrist.sub(elbow).normalize().lerp(target.normalize(),airTuck)
          .setLength(forearm).add(elbow);
      }
      boneBetween(upper,shoulder,elbow,Z);
      boneBetween(lower,elbow,wrist,Z);
      const tip=wrist.clone().addScaledVector(
        V(s*cos(elbowPitch+.26),-sin(elbowPitch+.26),f ? .19 : .25),.17);
      if(airTuck)tip.sub(wrist).normalize().lerp(wrist.clone().sub(elbow).normalize(),airTuck)
        .setLength(.17).add(wrist);
      boneBetween(hand,wrist,tip,V(0,0,-s));
      // Sweep about each shoulder before applying the common chest yaw.
      // Turn the palms too, avoiding a wrist flip near the reference axis.
      if(armSweep){
        const yaw=new T.Quaternion().setFromAxisAngle(Y,armSweep);
        upper.quaternion.premultiply(yaw);
        for(const joint of [lower,hand]){
          joint.position.sub(shoulder).applyQuaternion(yaw).add(shoulder);
          joint.quaternion.premultiply(yaw);
        }
      }
    }
    if(twist){
      // Counter-rotate chest, head and both arms as a unit above the
      // hips. Keep both feet in the regular deck/leg solver.
      const yaw=new T.Quaternion().setFromAxisAngle(Y,twist);
      for(const joint of upperBody){
        if(joint===pelvis)continue;
        joint.position.sub(hip).applyQuaternion(yaw).add(hip);
        joint.quaternion.premultiply(yaw);
      }
    }
    if(loaded)balancePose(balance,c,lean,t,stand);
    if(stand<1&&!w) paddle(t,Math.max(0,stand),Math.max(0,Math.min(1,effort)),stroke,grab);
    else for(const {hand} of limbs)hand.children[0].morphTargetInfluences[0]=0;
    // Rotate around the centre of mass as the board is thrown forward.
    const a=2.31*w;
    body.rotation.set(-.61*w,.33*w,-a);
    body.position.set(footX+1.26*w-.7*sin(a),separation+.7*(1-cos(a))+.28*sin(PI*w)-1.61*w*w,footZ+.32*w);
    board.rotation.set(-.67*w,-.57*w,-.54*w);
    board.position.set(.19*w,-.32*w*w,0);
    leash.visible=w<.17;
  }
  update();
  // Dispose only the resources built here. The foil gear can be reparented
  // under this board while a different shape is being selected.
  function dispose(){
    for(const node of [body,board])node.traverse(child=>{
      if(child.material===gloss||child.material===fabric||child.material===printed)child.geometry.dispose();
    });
    gloss?.dispose();fabric?.dispose();printed?.dispose();cloth?.dispose();
    if(submerged instanceof T.Mesh)submerged.material.dispose();
  }
  return {group,update,rig,dispose};
}
