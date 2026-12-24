// The inflatable uses the same tube and opening as its displacement model.
// All detail lives in the existing joint meshes, including the drink.
import {loungeHull,loungeHalfLength} from './hull.js';

const {PI,sin,cos,sqrt}=Math;
const pink=0xff3784,peach=0xff89ae,berry=0xd10d58,ivory=0xfffbec,ink=0x14112a;
export function lounger({V,X,Y,loft,stroke},deck){
  const {half,beam,radius,channels}=loungeHull;
  const tube=beam/channels;
  const mango=0xff8120,melon=0xff5968;
  // Five long, welded air chambers. Round the ends of the outer two.
  const paint=[pink,mango,ivory,mango,pink];
  for(let i=0;i<channels;i++){
    const z=tube*(2*i+1-channels);
    const end=loungeHalfLength(z);
    const rows=[];
    for(const side of [-1,1])for(let j=0;j<=6;j++){
      const a=(side<0?6-j:j)*PI/12,k=Math.max(.035,cos(a));
      rows.push([side*(end-.083+.083*sin(a)),radius*k,tube*k]);
    }
    loft(deck,paint[i],rows,24,V(0,0,z),X,Y,.86);
    if(i<channels-1)loft(deck,melon,[[-end+.052,.01,.024],[end-.052,.01,.024]],10,V(0,0,z+tube),X,Y);
  }
  // Low backrest and striped bolster at the head of the raft.
  const back=[[-.061,.34,.29],[-.025,.385,.315],[.089,.395,.319],
    [.19,.393,.255,0,.06],[.237,.375,.18,0,.136],[.255,.333,.095,0,.179]];
  loft(deck,(i)=>i<=2?pink:peach,back,32,V(-.46,.092,0),Y,V(0,0,1),.55);
  for(const s of [-1,1]){
    stroke(deck,ivory,[V(-.766,.194,s*.265),V(-.644,.194,s*.38),V(-.47,.194,s*.395),
      V(-.24,.194,s*.36),V(-.151,.194,s*.23)],[.009,.009]);
  }
  const ends=[[-.36,.009,.04],[-.352,.075,.126],[-.32,.108,.153],[-.283,.12,.155]];
  const stripe=[...ends,[-.242,.121,.156],[-.237,.121,.156],[-.08,.121,.156],[-.075,.121,.156]];
  loft(deck,(i)=>i===4||i===7||i===8||i===11?ivory:i<4||i>11?pink:mango,
    [...stripe,...stripe.slice().reverse().map(([z,a,b])=>[-z,a,b])],28,V(-.68,.385,0),V(0,0,1),Y,.73);
}

export function vacation({V,X,Y,Z,loft,oval,stroke},head,hair,lock){
  // Messy topknot, coral scrunchie, a loose lock and gold hoops.
  oval(head,pink,V(0,.119,-.057),.069,.038,.059);
  oval(head,hair,V(.003,.168,-.064),.084,.064,.081);
  for(let i=-2;i<=2;i++){
    const x=i*.026;
    stroke(head,i%2?lock:0xffd280,[V(x,.146,-.015),V(x-.02,.189,-.01),V(x,.221,-.069),
      V(x+.024,.195,-.123),V(x,.129,-.096)],[.012,.007]);
  }
  stroke(head,lock,[V(.038,.11,-.019),V(-.007,.107,.069),V(-.088,.054,.048),
    V(-.101,.001,.024),V(-.097,-.067,.031)],[.017,.005]);
  for(const s of [-1,1]){
    const across=V(1,s*.134,-s*.35),center=V(.052*s,-.005,.096);
    oval(head,ivory,center,.054,.044,.016,Y,across,20);
    oval(head,(i)=>i>4?0x110c26:0x253957,V(.056*s,-.005,.106),.046,.035,.011,Y,across,20);
    stroke(head,0xb8fcfb,[V(.045*s,.014,.121),V(.058*s,.017,.117),V(.072*s,.019,.111)],[.0037,.0016]);
    stroke(head,ivory,[V(.068*s,.025,.09),V(.106*s,.03,.071),V(.093*s,.017,-.025)],[.013,.006]);
    stroke(head,0xffbe28,Array.from({length:11},(_,j)=>V(.094*s+.02*sin(j*PI/5),-.065+.026*cos(j*PI/5),.002)),[.004,.004]);
  }
  stroke(head,ivory,[V(-.015,.005,.107),V(0,.013,.11),V(.015,.005,.107)],[.007,.007]);
  stroke(head,berry,[V(-.023,-.057,.087),V(0,-.063,.091),V(.023,-.057,.087)],[.003,.004]);
}

// The hand points along local +Y. Curl the fingers around the stem.
// The straw endpoint is also the reach target, in this same wrist frame.
const tip=[.196,-.079,.157];
export function margarita({V,X,Y,Z,loft,oval,stroke},hand,skin){
  hand.name='Left hand · margarita';
  hand.userData.straw=V(...tip);
  for(let j=0;j<4;j++){
    const x=.029-.019*j;
    stroke(hand,skin,[V(x,.081,0),V(x,.107,.019),V(x,.104,.05),V(x,.071,.059)],[.011,.008]);
  }
  stroke(hand,skin,[V(.025,.03,.001),V(.042,.047,.026),V(.022,.062,.058)],[.017,.009]);
  const center=V(0,.075,.036),glass=0x9adfe8;
  loft(hand,glass,[[-.063,.047,.047],[-.057,.048,.048],[-.052,.011,.011],
    [.056,.009,.009],[.062,.024,.024],[.109,.093,.093]],28,center,X,Y);
  loft(hand,0xcbea32,[[.063,.02,.02],[.093,.073,.073],[.112,.09,.09]],32,center,X,Y);
  loft(hand,ivory,[[.106,.094,.094],[.114,.096,.096],[.117,.093,.093],[.117,.087,.087]],32,center,X,Y);
  oval(hand,0xe4fc6c,V(.113,.075,.036),.087,.005,.087,X,Y);
  // Lime wheel and pith, set on the outer edge of the salt rim.
  const lime=V(.129,.117,-.041),normal=V(0,.46,-1).normalize();
  for(const [r,z,c] of [[.044,0,0x249a22],[.038,.007,ivory],[.034,.009,0xb9ec19]])
    oval(hand,c,lime.clone().addScaledVector(normal,z),r,.007,r,normal,X,20);
  for(let j=0;j<7;j++){
    const a=2*PI*j/7,p=lime.clone().addScaledVector(normal,.016);
    stroke(hand,ivory,[p,p.clone().add(V(.034*cos(a),.031*sin(a),.014*sin(a)))],[.0019,.0009],5);
  }
  const bend=V(.18,.02,.088);
  stroke(hand,berry,[V(.108,.049,.057),bend,V(...tip)],[.006,.006]);
  for(const h of [.15,.5,.83]){
    const start=V(.126,.045,.06);
    stroke(hand,ivory,[start.clone().lerp(bend,h),start.clone().lerp(bend,h+.11)],[.0066,.0066]);
  }
}

export function lounge({V,X,Y,Z,rotation,boneBetween,smooth},rig,t,stroke,effort,turn,brake,sip,glass){
  const {pelvis,chest,head,limbs,board}=rig;
  board.position.set(0,0,0);
  board.quaternion.identity();
  const drink=smooth(sip,0,1);
  const hip=pelvis.position.set(.042,.193,-.02*turn);
  pelvis.quaternion.copy(rotation(0,PI/2,.38));
  chest.position.copy(hip);
  chest.quaternion.copy(rotation(-.115*turn,PI/2-.087*drink,1.043-.165*drink-.054*effort+.019*cos(2.6*t)));
  const atChest=(x,y,z)=>V(x,y,z).applyQuaternion(chest.quaternion).add(hip);
  head.position.copy(atChest(0,.66,.053));
  head.quaternion.copy(rotation(-.085*turn,PI/2-.37+.14*sin(t)+.2*turn,.36-.31*drink));
  const lips=V(0,-.063,.092).applyQuaternion(head.quaternion).add(head.position);
  for(const {s,thigh,shin,foot,ankle,upper,lower,hand} of limbs){
    const socket=V(.004,0,-s*.103).add(hip);
    const beat=s*effort*sin(stroke),rise=.117+.08*beat+.014*brake;
    const reach=V(1,0,-s*(.075+.075*turn*s)).normalize();
    const knee=socket.clone().addScaledVector(reach,.445*cos(rise));
    knee.y+=.445*sin(rise);
    const drop=.18+.21*beat+.16*brake+.082*effort;
    ankle.copy(knee).addScaledVector(reach,.43*cos(drop));
    ankle.y-=.43*sin(drop);
    boneBetween(thigh,socket,knee,Z);
    boneBetween(shin,knee,ankle,Z);
    foot.position.copy(ankle);
    foot.quaternion.copy(rotation(0,PI/2+s*.12,-.93-.35*brake-.26*beat));

    const shoulder=atChest(s*.207,.445,.012);
    const wrist=hand.position;
    if(s<0){
      hand.quaternion.copy(rotation(0,0,-PI/2)).multiply(rotation(0,PI,0));
      if(glass)hand.quaternion.premultiply(rotation(0,0,0).setFromUnitVectors(Y,glass.up));
      // Solve from the straw back to the wrist, including the head turn.
      const target=lips.clone().sub(hand.userData.straw.clone().applyQuaternion(hand.quaternion));
      wrist.set(.014,.408+.016*sin(t*2.35),.423);
      if(glass)wrist.add(glass.offset);
      wrist.lerp(target,drink);
    }else{
      const scull=Math.abs(turn);
      wrist.set(.078+.066*turn*sin(5*t),.123-.083*scull,-.403-.079*scull);
      // Pull toward the head through the water, then return above the
      // outer tube. Match the 25.5 cm stroke radius used by the solver.
      const pull=sin(stroke),reach=cos(stroke);
      const paddle=V(-.217+.255*reach,.144-.138*pull,-.498+.028*reach-.049*scull);
      wrist.lerp(paddle,effort);
      const blade=V(.07,-.15*scull,-.155).lerp(
        V(.097*reach,-.084-.096*pull,-.078+.047*pull),effort);
      // Keep the palm facing aft on the pull. Using the span of the
      // fingers as a reference avoids a wrist flip as they lift outward.
      const span=V(0,-blade.z,blade.y).normalize();
      boneBetween(hand,wrist,wrist.clone().add(blade),X.clone().lerp(span,effort));
    }
    const axis=wrist.clone().sub(shoulder).clampLength(.045,.573),d=axis.length();
    wrist.copy(shoulder).add(axis);
    axis.normalize();
    const bend=s<0?V(.07,-.55,1):V(-.71,-.8,-.05).lerp(V(-.56,.08,-.93),effort);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    const along=(d*d+.308**2-.266**2)/(2*d);
    const elbow=shoulder.clone().addScaledVector(axis,along)
      .addScaledVector(bend,sqrt(Math.max(0,.308**2-along**2)));
    const hinge=axis.clone().cross(bend);
    boneBetween(upper,shoulder,elbow,hinge);
    boneBetween(lower,elbow,wrist,hinge);
  }
}
