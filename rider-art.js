import {railPower} from './hull.js';

const {PI,cos,sin,sqrt,abs}=Math;

// Directly in the head mesh, so the swept hair, bun and little diadem
// follow the same joints during a duck dive or wipeout.
export function coronation({V,Y,oval,stroke},head){
  const pearl=0xfff9ec,honey=0xe2bf84,flax=0xffeec9,ice=0x51ebff,gold=0xffbf47;
  for(const s of [-1,1]){
    const across=V(1,.075*s,-.32*s);
    oval(head,0xfff9f4,V(s*.035,-.006,.091),.019,.010,.004,Y,across);
    oval(head,0x226ea2,V(s*.034,-.005,.094),.009,.01,.003,Y,across);
    oval(head,0x15172c,V(s*.034,-.004,.097),.005,.007,.002,Y,across);
    oval(head,pearl,V(s*.032,-.001,.099),.0026,.0026,.001);
    stroke(head,0x402342,[V(s*.017,-.004,.099),V(s*.034,.004,.096),V(s*.052,.002,.087),V(s*.065,.007,.077)],[.0028,.001]);
    stroke(head,0x815343,[V(s*.017,.015,.098),V(s*.04,.023,.091),V(s*.06,.017,.08)],[.004,.001]);
    oval(head,ice,V(s*.09,-.043,-.004),.006,.011,.007);
    stroke(head,honey,[V(s*.049,.1,.064),V(s*.092,.049,.046),V(s*.091,.025,-.034),V(0,-.036,-.132)],[.018,.024]);
    stroke(head,pearl,[V(s*.059,.092,.057),V(s*.099,.066,.006),V(s*.085,.028,-.069),V(0,-.017,-.126)],[.014,.018]);
  }
  stroke(head,0xbf315a,[V(-.023,-.057,.086),V(0,-.062,.09),V(.021,-.055,.086)],[.004,.0025]);
  for(let i=0;i<4;i++){
    const t=i*.014;
    stroke(head,i%2?flax:pearl,[V(.079,.067+t*.55,-.036),V(.058,.11+t*.36,.034),
      V(.014,.077+t,.083-t*.6),V(-.052,.061+t*.95,.077-t*.6),V(-.087,.028+t,.025-t),
      V(-.083,.017,-.058),V(-.019,-.031,-.142)],[.025,.013]);
  }
  oval(head,flax,V(0,-.038,-.126),.077,.066,.062);
  for(let i=0;i<7;i++){
    const a=i*PI*2/7;
    const p=(b,r,z)=>V(r*cos(a+b),-.038+r*sin(a+b),z);
    stroke(head,i%2?pearl:0xf1d6a2,[p(-.3,.054,-.126),p(0,.056,-.161),p(.55,.041,-.176),p(1.25,.012,-.18)],[.019,.013]);
  }
  stroke(head,gold,[V(-.07,.115,-.018),V(-.036,.133,.018),V(0,.177,.029),
    V(.036,.133,.018),V(.07,.115,-.018)],[.006,.006]);
  oval(head,gold,V(0,.144,.031),.018,.028,.007,Y,V(1),6);
  oval(head,ice,V(0,.148,.039),.011,.018,.004,Y,V(1),5);
}

export function windswept({V,stroke,oval},head){
  for(let k=0;k<6;k++){
    const a=.015*k;
    stroke(head,k%2?0x3d2119:0x45271b,[V(.074,.061+a*.2,.031),V(.033-.1*a,.078+a*.66,.087-a*.29),
      V(-.028,.085+a*.6,.078-a*.94),V(-.086,.052+a*.43,.031-a),
      V(-.081,.009,-.059),V(-.065,-.038,-.11)],[.02,.011]);
  }
  for(const s of [-1,1]){
    stroke(head,0x43261c,[V(.08*s,.048,.034),V(.086*s,.005,.017),V(.078*s,-.044,.02)],[.015,.008]);
    stroke(head,0x563526,[V(.078*s,-.036,.027),V(.061*s,-.073,.054),V(.033*s,-.094,.065),V(0,-.096,.076)],[.006,.01]);
    stroke(head,0x422820,[V(0,-.047,.095),V(s*.017,-.049,.09),V(s*.03,-.057,.085)],[.004,.002]);
    oval(head,0x392119,V(.077*s,.038,-.047),.022,.049,.063);
  }
}

// [cut height, colour below the cut]. Heights vary around the garment,
// so the same unbroken stripe wraps over each side seam. Fabriel's blue,
// white and red sweep up across his back from one hip to the opposite arm.
const cream=0xfff9e8,blue=0x094fe0,rouge=0xf31a36,coral=0xff436a;
export const islandKits=[
  // Sleeve, shorts, piping, hem, shirt panels ordered from waist to neck.
  [0x003388,0x092758,0xe83227,0xffc62b, x=>[[.26+.08*x,0x08489f],[.31+.08*x,0xef3327],[.33+.08*x,0xffc62b],[.449+.05*x,0x0271d9],[1,cream]]],
  [0xff5811,0x00545f,0xffb111,0x13deca, x=>[[.182+.035*x,0xdf2721],[.217+.035*x,cream],[.425-.05*x*x,0xf44d0d],[1,0xffaa05]]],
  [blue,0x062657,blue,rouge, x=>frenchPanels(x,true)],
  [0x006364,0x124d72,0xff9b17,cream, x=>[[.145+.032*x*x,0x034151],[1,0x007a85]]],
  [0x8d358e,0x482373,0x9ff6ff,0x1389ae, x=>[[.214-.067*x*x,0x202260],[.26-.071*x*x,0x13c4d9],[.448-.146*x*x,0x00778a],[.47-.14*x*x,0xc5fffa],[1,0x8d358e]]],
  [0x0b7696,0x06355d,0x3deac8,0xffca28, x=>[[.23+.054*x,0x094888],[.276+.054*x,0x0ccabd],[.304+.054*x,cream],[1,0x025474]]],
  [0xf31774,0x107198,0x30eff3,0xf91761, x=>[[.21+.042*x*x,0xe81964],[.25+.042*x*x,cream],[1,0xee287a]]],
  [0xff5a2d,0x008894,0xffb432,coral, x=>[[.187+.036*x,coral],[.235+.036*x,cream],[.326+.053*x,0xff6f20],[.37+.053*x,cream],[1,coral]]]
];

export function frenchPanels(x,tropical=false){
  const seam=.327+.128*x-.027*(1-x*x);
  return [[seam-.069,tropical?0x083a88:0x0b1f41],[seam-.014,rouge],
    [seam+.043,0xfffafa],[1,tropical?0x126cff:blue]];
}

// Evaluate the pattern around the original elliptical shirt sections.
// Edges 1 mm apart give crisp colour without overlapping a second surface.
// The last two rings keep the steeper roll at the base of the neck.
export function cutJersey({V,builds,vertex},chest,rings,pattern){
  const mesh=builds.get(chest), n=40, first=mesh.positions.length/3;
  const lo=rings[0][0],hi=rings.at(-3)[0],count=pattern(0).length*7+2;
  for(let k=0;k<n;k++){
    const a=k*2*PI/n,c=cos(a),s=sin(a);
    let bottom=lo,row=0,i=1;
    function stitch(y,colour){
      while(i<rings.length-1&&rings[i][0]<y)i++;
      const p=rings[i-1],q=rings[i],t=(y-p[0])/(q[0]-p[0]);
      const at=j=>(p[j]||0)*(1-t)+(q[j]||0)*t;
      const j=mesh.positions.length/3;
      vertex(mesh,V(c*at(1),y,s*at(2)+at(4)),colour);
      if(row){
        const next=first+(k+1)%n*count+row;
        mesh.indices.push(j-1,j,next-1,next-1,j,next);
      }
      row++;
    }
    const panels=pattern(c);
    for(const [cut,colour] of panels){
      const top=Math.min(cut,hi);
      for(let l=0;l<=6;l++)stitch(bottom+(top-bottom)*l/6,colour);
      bottom=top+.001;
    }
    stitch(rings.at(-2)[0],panels.at(-1)[1]);
    stitch(rings.at(-1)[0],panels.at(-1)[1]);
  }
  const end=first+count-1;
  for(let i=count;i<(n-1)*count;i+=count)
    mesh.indices.push(first,first+i,first+i+count,end,end+i+count,end+i);
}

export function snowBadge({V,stroke},chest,rings){
  for(const side of [-1,1]){
    const size=side<0?.105:.046,cx=side<0?0:.093,cy=.405;
    function p(u,v){
      const x=cx+u*size,y=cy+v*size;
      const k=rings.findIndex(r=>r[0]>=y);
      const a=rings[k-1],b=rings[k],t=(y-a[0])/(b[0]-a[0]);
      const at=i=>(a[i]||0)*(1-t)+(b[i]||0)*t;
      return V(x,y,at(4)+side*(.003+at(2)*sqrt(1-(x/at(1))**2)));
    }
    for(let i=0;i<6;i++){
      const a=i*PI/3;
      const pt=(r,h=0)=>p(r*sin(a)+h*cos(a),r*cos(a)-h*sin(a));
      stroke(chest,0xbaffff,[pt(0),pt(.36),pt(.8)],[size*.066,size*.036],5);
      stroke(chest,0xe6ffff,[pt(.59,-.158),pt(.424),pt(.59,.158)],[size*.04,size*.04],5);
    }
  }
}

// Canard à l’orange. A mallard afloat in a sliced orange, in the same
// vertex-coloured geometry as the board. Profile follows rocker and rails.
export function orangeDuck({V,vertex,builds},deck,profile){
  const mesh=builds.get(deck),power=2/railPower;
  for(const [o,r] of [[-.09,.183],[.732,.128]]){
    function dot(u,v,z,color){
      const x=o-r*u,w=r*v;
      const [,beam,d,h]=profile(x);
      const y=h+d*(1-(abs(w)/beam)**power)**(1/power);
      const id=mesh.positions.length/3;
      vertex(mesh,V(x,y+.002+z*.0008,-w),color);
      return id;
    }
    function fan(color,z,x,y,radius,ry=radius,a=0,b=PI*2,n=36){
      const core=dot(x,y,z,color);
      for(let j=0;j<=n;j++){
        const angle=a+(b-a)*j/n;
        const p=dot(x+radius*cos(angle),y+ry*sin(angle),z,color);
        if(j)mesh.indices.push(core,p,p-1);
      }
    }
    function triangle(color,z,x,y,a,b,c,d){
      const ids=[dot(x,y,z,color),dot(a,b,z,color),dot(c,d,z,color)];
      if((a-x)*(d-y)>(b-y)*(c-x))ids.reverse();
      mesh.indices.push(...ids);
    }
    const peel=0xff6b09,pith=0xfff1ae,ink=0x051c37;
    fan(peel,0,0,0,1);
    fan(pith,1,0,0,.90);
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5;
      fan(i%2?0xff8306:0xffa613,2,0,0,.839,.839,a+.038,a+PI/5-.038,8);
    }
    fan(ink,3,-.08,-.155,.58,.274);
    triangle(ink,3,-.84,.084,-.414,-.017,-.39,-.36);
    fan(ink,4,.317,.089,.168,.312);
    fan(ink,5,.36,.253,.23,.232);
    triangle(ink,5,.47,.273,.79,.172,.46,.102);
    fan(0xffffff,6,.412,.304,.034,.034,0,2*PI,10);
    fan(0x0c6372,6,-.152,-.158,.32,.103,.22,PI-.24,12);
    fan(0xffffff,7,-.125,-.453,.537,.033);
    fan(ink,8,.06,-.56,.35,.024);
  }
}
