// Spot colours for the shirt, board rails, sail and streamers. Hibiscus
// retains Doug's original hand-built flower geometry and red-orange kit.
export const prints={
  hibiscus:null,
  ukulele:['#14264c','#fa7362','#264491','#ffdd65'],
  woodie:['#112d40','#f06a32','#00786f','#f8d58b'],
  baja:['#291543','#20cbbc','#c63351','#ffce36'],
  sundown:['#291138','#5fe1bd','#752466','#ffcb60'],
  colada:['#153664','#ffd759','#cb3875','#96efcf'],
  pineapple:['#003843','#ff563a','#047e9f','#ffe24c']
};
const names=Object.keys(prints);
export function printBag(saved,random=Math.random){
  let queue=Array.isArray(saved)&&saved.every(id=>names.includes(id))&&new Set(saved).size===saved.length?[...saved]:[];
  function refill(previous){
    queue=[...names];
    for(let i=queue.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [queue[i],queue[j]]=[queue[j],queue[i]];
    }
    if(previous===queue[0]){
      const j=1+Math.floor(random()*(queue.length-1));
      [queue[0],queue[j]]=[queue[j],queue[0]];
    }
  }
  if(!queue.length)refill(null);
  return {peek:()=>queue[0],take(){
    const id=queue.shift();
    if(!queue.length)refill(id);
    return id;
  },save:()=>[...queue]};
}

// Original screen prints. A larger cut of the same block fits a foil nose
// or a panel of the sail. Keep fine details out of the repeating shirt print.
export function block(c,id,small=false){
  const [ink,mid,,light]=prints[id],white='#fff4d6';
  const path=(fill,d,width=0,outline=ink)=>{
    const p=new Path2D(d);
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(width){c.lineWidth=width;c.strokeStyle=outline;c.stroke(p)}
  };
  const circle=(fill,x,y,r)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill()};
  c.save();
  c.lineCap='round';c.lineJoin='round';
  if(id==='ukulele'){
    c.rotate(.56);
    path('#ed763d','M-9 -41 C-52 -48 -48 -11 -38 -3 C-31 7 -52 14 -57 36 C-67 111 62 111 55 36 C52 12 32 8 37 -4 C51 -37 27 -46 9 -41 Z',6,white);
    path(light,'M-11 -36 C-49 -40 -42 -16 -33 -3 C-25 8 -56 20 -51 47 C-48 95 46 98 51 45 C54 15 23 11 32 -4 C52 -40 22 -35 12 -36 Z');
    path(ink,'M-9 9 L-7 -70 L-17 -81 L-15 -104 L15 -104 L17 -81 L7 -70 L9 9Z M-25 53H25V63H-25Z');
    for(const x of [-19,19])for(const y of [-96,-83])circle(white,x,y,4.4);
    circle(mid,0,21,21);circle(ink,0,21,16);
    if(!small){
      for(let y=-63;y<0;y+=9)path(null,`M-8 ${y}h16`,1.6,mid);
      for(const x of [-6,-2,2,6])path(null,`M${x} -87V56`,1.4,white);
    }
    path(null,'M-56 -58 Q-61 -71 -49 -80 M-68 -51 Q-82 -74 -61 -92',5,white);
  }else if(id==='woodie'||id==='baja'){
    const wagon=id==='woodie';
    if(wagon){
      // Surf wagon with ash framing, timber panels, roof racks and a longboard.
      path(ink,'M-58 -33V-54H-51V-33 M12 -33V-54H19V-33');
      path(white,'M-98 -52 Q-67 -65 78 -60 Q91 -59 86 -55 Q65 -49 -44 -48Z M-72 -55 L-57 -73 L-55 -55 Z',3);
      path(mid,'M-94 23 L-88 -36 Q-39 -45 25 -36 L49 -6 L85 1 L97 11 L96 30 L-95 30 Z',6);
      path(light,'M-90 -37H27L47 -4V24H-90Z',3);
      path(ink,'M-82 -31H-47V-8H-82Z M-40 -31H-7V-8H-40Z M0 -31H21L37 -8H0Z');
      path('#ad4c22','M-83 -1H-47V16H-83Z M-40 -1H-7V16H-40Z M0 -1H38V16H0Z');
      if(!small)path(null,'M-81 6H-55 M-38 12L-19 10 M4 8H31 M-76 -12l14 -15 M10 -11l10 -14',3,white);
      path(white,'M91 7H100V17H91Z M-101 21H-83V29H-101Z');
    }else{
      // Air-cooled Baja. Raked rear deck, upright split glass, exposed
      // engine cage, running board and separate, cut-back fenders.
      path(null,'M-72 17H-100L-103 4L-92 -6H-78 M78 21L99 19L102 10',6);
      path(ink,'M-72 15H68V30H-72Z M-102 7H-79V17H-102Z');
      path(light,'M-89 0Q-78 -18 -54 -34C-29 -53 1 -55 23 -46Q31 -44 39 -22Q80 -17 92 13L85 24H-84Z',5);
      path(ink,'M-52 -19 Q-37 -39 -12 -41L-12 -20Z M-5 -42Q13 -43 22 -38L31 -21L-5 -20Z');
      path(mid,'M-79 -2L43 -13L45 0L-64 18Z');
      path(ink,'M-35 20H35V28H-35Z');
      path(light,'M-92 12C-86 -16 -44 -24 -32 3L-23 23H-88Z M28 22C38 4 43 -12 64 -12Q87 -11 93 15L80 23Z',4);
      path(null,'M-89 10C-81 -11 -49 -17 -38 3 M36 18Q52 -21 83 2',5,ink);
      if(!small){
        path(null,'M-8 -18V19H30L35 6V-17 M-31 2L-16 -1 M-27 8L-16 6 M-3 -12H4 M46 -17L63 -9',2.5);
        path(null,'M-36 -25L-23 -35 M10 -25L20 -35',2.5,white);
        circle('#ee3524',-87,0,5);
      }
      circle(white,84,-3,9);path(null,'M74 -4Q85 -19 93 -1L89 5',3.5);
      circle(white,14,3,small?17:14);
      path(ink,'M7 -5H21V0L14 12H8L15 0H7Z');
    }
    for(const x of [-61,62]){
      const r=wagon?21:x<0?27:22,y=wagon?27:x<0?23:26;
      circle(ink,x,y,r);circle(white,x,y,r*.6);circle(wagon?mid:ink,x,y,r*.41);
      if(!small){
        if(!wagon)for(let i=0;i<12;i++){
          c.save();c.translate(x,y);c.rotate(i*Math.PI/6);
          c.fillStyle=ink;c.fillRect(-3,r-2,6,4);c.restore();
        }
        circle(light,x,y,r*.18);
      }
    }
  }else if(id==='colada'){
    // A hurricane glass with a cut pineapple, cherry and striped parasol.
    c.rotate(.18);
    path(null,'M-18 -20L-39 -83L-56 -87',8,ink);
    path(null,'M-18 -20L-39 -83L-56 -87',4,white);
    path(white,'M-39 -43H39C18 -10 46 4 41 33C38 57 9 58 6 64V78L30 84V91H-30V84L-6 78V64C-8 58 -38 57 -41 33C-46 4 -18 -10 -39 -43Z',6);
    path(mid,'M-28 -30Q-17 -37 3 -31Q16 -27 28 -32C17 -8 39 14 34 32C26 61 -27 60 -34 32C-39 14 -18 -12 -28 -30Z');
    path('#ff8a24','M-33 20Q-12 31 3 22Q20 13 34 20C40 63 -40 62 -33 20Z');
    path(null,'M-21 6Q-31 19 -23 33',6,white);
    path('#ffb222','M-25 -38L-71 -15Q-88 -48 -59 -72Z',5);
    path(null,'M-67 -25Q-78 -45 -59 -62',6,'#328150');
    path(null,'M-18 -40Q-21 -60 -3 -71 M9 -24L41 -96',4);
    circle(ink,-17,-43,14);circle('#ff2242',-17,-43,11);circle(white,-20,-46,3);
    c.save();c.translate(38,-83);c.rotate(.36);
    path('#f62d65','M-43 20Q-31 -4 0 -10Q33 -5 44 20Q26 14 16 22Q0 14 -15 22Q-28 14 -43 20Z',5);
    path(light,'M-16 17Q-9 -3 0 -8Q9 -3 16 17Q0 11 -16 17Z');
    c.restore();
  }else if(id==='pineapple'){
    path('#12bb79','M-12 -20 Q-48 -34 -60 -72 L-19 -51 L-19 -101 L5 -63 L37 -100 L26 -52 L66 -70 Q51 -28 12 -20Z',6,ink);
    path(light,'M-51 27 Q-50 -31 0 -34 Q50 -31 51 27 Q55 88 0 90 Q-55 88 -51 27Z',6,ink);
    c.save();c.clip();
    for(const sign of [-1,1]){
      c.save();c.scale(sign,1);
      for(let k=-2;k<=3;k++)path(null,`M-60 ${k*30-60}l120 120`,small?5:3,'#e97c10');
      c.restore();
    }
    c.restore();
    path(white,'M-53 0H53L47 27Q31 46 10 26L5 16H-5L-10 26Q-31 46 -47 27Z',4);
    path(ink,'M-45 6H-9Q-29 52 -45 6 M9 6H45Q29 52 9 6');
    path(null,'M-16 50Q2 68 22 46',6);
  }else{
    // Sunset brew. A stubby amber bottle with a citrus label and a striped can.
    c.save();c.translate(31,-4);c.rotate(.24);
    path('#a84618','M-14 -85H14L16 -40Q29 -31 30 -11V64Q30 74 20 74H-20Q-30 74 -30 64V-11Q-29 -31 -16 -40Z',5,ink);
    path(light,'M-19 -93H19V-81H-19Z M-28 -6H28V53H-28Z M-16 -69H16V-52H-16Z');
    circle(mid,0,22,19);path(white,'M-16 25Q-8 29 -4 20Q1 12 14 17Q2 24 13 28Q-6 35 -16 25Z');
    c.restore();
    c.translate(-33,13);c.rotate(-.18);
    path(white,'M-26 -54H26L33 -42V48L26 56H-26L-33 48V-42Z',5);
    path(mid,'M-33 -40H33V43H-33Z');circle(light,0,-9,22);
    path(ink,'M-33 11Q-9 17 -1 5Q11 -10 30 -5Q8 0 29 14L33 15V36H-33Z');
    path(null,'M-31 20 Q-18 31 0 20 Q14 13 30 24',5,white);
    for(const [x,y,r] of [[-22,-71,6],[-5,-86,8],[3,-65,4]])circle(white,x,y,r);
  }
  c.restore();
}

// One atlas per visible shirt, painted at rig construction. The top half
// wraps the torso, the third quarter wraps each sleeve and the last band
// follows the longboard planform. The reserved corner is white for trim.
export function islandCloth(T,id){
  const [ink,mid,accent,light]=prints[id];
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  const c=canvas.getContext('2d');
  const stamp=(x,y,s,r,small=true)=>{
    c.save();c.translate(x,y);c.rotate(r);c.scale(s,s);block(c,id,small);c.restore();
  };
  function repeat(y,h,columns,rows){
    c.save();c.translate(0,y);c.beginPath();c.rect(0,0,1024,h);c.clip();
    c.fillStyle=accent;c.fillRect(0,0,1024,h);
    const w=1024/columns,d=h/rows;
    for(let j=0;j<rows;j++)for(let i=-1;i<columns;i++){
      const x=(i+(j%2 ? .94 : .44))*w,y=(j+.51)*d;
      const flip=(i+j+columns)%2;
      c.save();
      c.translate(x+.47*w,y-.1*d);c.rotate(flip ? .5 : -.5);
      c.fillStyle=light;
      for(let k=0;k<3;k++){
        c.rotate(Math.PI*2/3);c.beginPath();
        c.ellipse(0,-.066*d,.028*d,.069*d,0,0,Math.PI*2);c.fill();
      }
      c.restore();
      stamp(x,y,Math.min(w,d)*(id==='woodie' ? .0043 : .00385),flip ? .23 : -.29);
    }
    c.restore();
  }
  repeat(0,512,6,3);repeat(512,224,4,1);
  c.fillStyle='#ffffff';c.fillRect(0,736,1024,288);
  // Keep deck emblems clear of both stance pads. Protect end pinstripes
  // and rails on custom longboards by mapping to the unscaled dimensions.
  c.fillStyle=ink;c.fillRect(235,894,560,2);
  for(const [x,r] of [[232,-.28],[790,.18]]){
    c.save();c.translate(x,893);
    for(const [radius,color] of [[63,ink],[58,light],[53,mid]]){
      c.fillStyle=color;c.beginPath();c.arc(0,0,radius,0,Math.PI*2);c.fill();
    }
    c.restore();
    stamp(x,893,.51,r,false);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}
