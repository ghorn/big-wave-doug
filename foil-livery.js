// One reusable 1024² print for the sail and both sides of the board. Layout
// in projected metres keeps circles round despite the wing's swept panels.
// The blank lower strip lets tubing, seams and foil tips share the draw.
import {block,prints} from './doug-prints.js';
import {CanvasTexture,SRGBColorSpace,Float32BufferAttribute,Color} from './vendor/three.module.min.js';

const palettes={
  'Florida Ryan':['#081c48','#0954a4','#f33429','#ffe25e'],
  'Old Fat Laird':['#04283a','#00ceb8','#ffb200','#fff2c7'],
  Fabriel:['#091b3e','#174dd3','#ee2332','#fffbeb'],
  'Uncle Doug':['#062f42','#00b5aa','#f24819','#ffda5b'],
  Elsa:['#131a56','#0c84ad','#af4bcc','#c2ffff']
};
const tau=2*Math.PI;
export function foilPrint(){
  const atlas=document.createElement('canvas');
  atlas.width=atlas.height=1024;
  const texture=new CanvasTexture(atlas);
  texture.colorSpace=SRGBColorSpace;
  texture.anisotropy=4;
  const layers=[];
  // Keep the telltale material bound across rider and gear changes.
  const threads=Object.fromEntries(['ink','mid','light','accent'].map(k=>[k,{value:new Color()}]));
  let active;
  function mapUV(uv,dye,p){
    if(dye==='sail')uv.push((512+280*p.z)/1024,1-(233-280*p.x)/1024);
    else if(dye==='deck')uv.push((512+490*p.x)/1024,1-(768+490*p.z)/1024);
    else uv.push(.5,.03);
  }
  function attach(geometry,uv,yarns){
    geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
    layers.push({color:geometry.attributes.color,yarns});
    active=null;
  }
  function dress(name,print='hibiscus'){
    const key=name+'/'+print;
    if(key===active)return;
    active=key;
    const [ink,mid,accent,light]=prints[print]||palettes[name]||palettes['Uncle Doug'];
    const dyes={ink,mid,accent,light,carbon:'#0d1825',slate:'#264662'};
    const rgb=Object.fromEntries(Object.entries(dyes).map(([k,value])=>[k,new Color(value)]));
    for(const key in threads)threads[key].value.copy(rgb[key]);
    for(const {color,yarns} of layers){
      yarns.forEach((key,i)=>rgb[key]?.toArray(color.array,3*i));
      color.needsUpdate=true;
    }
    paint(atlas.getContext('2d'),name,dyes,print);
    texture.needsUpdate=true;
  }
  return {texture,mapUV,attach,dress,threads};
}

function paint(c,name,{ink,mid,accent,light},print){
  const frost=name==='Elsa',duck=name==='Fabriel',aloha=name==='Uncle Doug',sun=name==='Old Fat Laird';
  const white='#ffffff',cream='#fff3d5',gold='#ffb218',tangerine='#fc610c';
  const path=(color,d)=>{c.fillStyle=color;c.fill(new Path2D(d))};
  const rect=(color,...args)=>{c.fillStyle=color;c.fillRect(...args)};
  const dot=(color,x,y,r)=>{c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=color;c.fill()};
  const line=(color,w,d)=>{
    c.strokeStyle=color;c.lineWidth=w;c.stroke(new Path2D(d));
  };
  const at=(x,y,scale,angle,fn)=>{
    c.save();c.translate(x,y);c.rotate(angle);c.scale(scale,scale);fn();c.restore();
  };
  const grad=(x,y,u,v,...stops)=>{
    const g=c.createLinearGradient(x,y,u,v);
    stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));
    return g;
  };
  const radial=(count,draw)=>{
    c.save();
    for(let i=0;i<count;i++){draw(i);c.rotate(tau/count)}
    c.restore();
  };
  const sparkle=()=>path(white,'M0 -22 Q2 -3 14 0 Q2 2 0 22 Q-2 2 -14 0 Q-2 -3 0 -22');
  // A sliced orange behind a flying mallard, with the wings breaking the rim.
  function citrus(){
    dot(cream,0,0,88);dot(tangerine,0,0,82);dot(cream,0,0,75);
    radial(10,i=>{
      path(i%2?gold:'#ff8613','M-19 -66 Q0 -72 19 -66 L2 -9 L-2 -9 Z');
      path(cream,'M-17 -63 L-13 -63 L-11 -40 Z');
    });
  }
  function mallard(){
    const outline='M-104 29 L-61 22 Q-71 4 -106 -35 Q-50 -34 -27 -11 L-38 -80 Q21 -42 14 5 L43 -5 Q53 -38 78 -29 Q87 -27 94 -15 L113 -11 L107 -5 L89 -4 Q81 7 68 9 Q31 52 -20 44 L-67 35 L-98 50 L-84 36 Z';
    line(cream,8,outline);path(ink,outline);
    path('#169f91','M49 -5 Q55 -34 77 -24 Q88 -18 87 -9 Q83 2 63 6 Z');
    path(gold,'M83 -15 L111 -11 L108 -7 L81 -7 Z');
    dot(white,75,-17,3.1);
    path(cream,'M38 -5 L47 -9 L61 11 L53 18 Z M-6 32 Q-37 24 -66 27 Q-31 41 -6 32');
    path(mid,'M-54 13 Q-70 -6 -96 -29 Q-49 -17 -26 9 Z M-19 -1 L-33 -70 Q-9 -37 -6 5 Z');
    path(white,'M-31 -37 L-16 11 L-29 5 Z M-82 -17 L-47 10 L-62 6 Z');
  }
  function star(){
    radial(6,()=>{
      const ray='M0 -118 L12 -91 L5 -75 L5 -61 L31 -87 L31 -70 L6 -43 L6 -28 L19 -37 L24 -29 L6 -13 L0 4 L-6 -13 L-24 -29 L-19 -37 L-6 -28 L-6 -43 L-31 -70 L-31 -87 L-5 -61 L-5 -75 L-12 -91 Z';
      path(white,ray);
      path('#71eaff','M0 -118 L12 -91 L5 -75 L5 -61 L31 -87 L31 -70 L6 -43 L6 -28 L0 -9 Z');
      path('#04bddd','M0 -103 L5 -91 L0 -79 L-5 -91 Z M18 -32 L31 -53 L32 -34 L46 -39 L28 -17 Z');
    });
    path('#52deff','M0 -24 L21 -12 V12 L0 24 L-21 12 V-12 Z');
    path('#4851ad','M0 -24 L21 -12 L0 24 Z');at(0,0,.72,0,sparkle);
  }
  function flower(){
    radial(5,()=>{
      path(cream,'M0 0 C-13 -8 -47 -23 -34 -61 Q-26 -85 0 -73 Q35 -88 38 -56 Q39 -26 0 0');
      path(gold,'M0 -5 Q-26 -29 -24 -45 L-6 -32 L-1 -59 L4 -30 L18 -42 Q19 -26 0 -5');
    });
    dot(accent,0,0,17);line(ink,6,'M-4 3 Q27 -5 25 -45');dot(ink,25,-45,7);
  }
  function sunset(){
    dot(light,0,0,89);dot(ink,0,0,84);dot(accent,0,0,74);
    for(let i=0;i<6;i++){
      const y=i*11-22;
      rect(ink,-76,y,152,2+i);
    }
    path(ink,'M-86 7 Q-19 40 -4 3 Q11 -43 81 -15 Q33 -15 40 3 Q40 26 82 13 Q41 94 -62 53 Z');
    path(mid,'M-72 20 C-22 51 -8 22 11 1 Q0 27 54 33 Q11 40 -3 28 Q-22 60 -72 20');
  }
  const bolt=()=>path(light,'M-36 -94 L33 -94 L-4 -21 L56 -21 L-46 100 L-13 13 L-67 13 Z');
  const emblem=prints[print]?()=>block(c,print):aloha?flower:sun?sunset:frost?star:duck?mallard:bolt;
  rect(white,0,0,1024,1024);
  c.save();c.translate(512,0);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    rect(ink,0,0,512,575);
    if(duck){
      // Swept tricolour bands rise from the trailing edge to the leading edge.
      path(mid,'M0 0 H512 V450 Q170 293 0 440 Z');
      path(light,'M0 520 Q237 464 377 153 L420 192 Q293 471 0 555 Z');
      path(accent,'M0 555 Q293 471 420 192 L458 240 Q328 488 0 570 Z');
      path(accent,'M0 0 H512 V225 Q233 46 0 104 Z');
      line(light,11,'M0 104 Q233 46 512 225');
      at(318,332,1.01,0,citrus);at(318,329,.88,-.17,mallard);
      at(224,197,.81,0,sparkle);at(391,413,.72,.1,sparkle);
    }else if(frost){
      rect(grad(60,65,328,553,accent,ink,'#0d599b','#15dadd'),0,0,512,575);
      // Alternating translucent facets rising out of a scalloped ice shelf.
      for(let j=0;j<10;j++){
        const x=52*j,y=485+(j%3)*-45;
        path('#abfcff99',`M${x-55} 536 L${x} ${y} L${x+12} 501 L${x+60} 490 L${x+13} 564 Z`);
        path('#faffffd8',`M${x-15} 525 L${x} ${y} L${x+12} 501 Z`);
      }
      line(light,11,'M0 546 Q317 467 510 272');
      line(ink,20,'M0 564 Q317 492 510 304');
      at(312,328,.9,-.13,star);at(129,470,.31,.18,star);
      for(const [x,y,k] of [[242,211,1],[193,126,.8],[267,183,.6],[412,379,1],[202,440,.86],[382,284,.64],[451,403,.6]]){
        at(x,y,k,0,sparkle);dot(white,x-11,y+12,2.5);
      }
    }else if(aloha){
      rect(accent,0,0,512,575);
      path(mid,'M0 30 Q120 147 275 173 Q262 208 333 238 Q465 285 512 452 L512 0 H0 Z');
      path(ink,'M0 452 Q253 526 512 364 L512 575 H0 Z');
      line(mid,37,'M0 484 Q243 571 512 410');
      line(light,11,'M0 461 Q257 552 512 398');
      if(prints[print]){
        dot(ink,297,315,122);dot(light,297,315,114);dot(mid,297,315,105);
        at(297,315,1.03,-.21,emblem);
        at(123,93,.56,.27,emblem);at(163,427,.38,-.12,emblem);
      }else{
        at(303,319,1.04,.34,flower);at(409,386,.41,.15,flower);
        at(109,69,.52,.38,flower);at(219,444,.4,.8,flower);
      }
    }else if(sun){
      rect(accent,0,0,512,575);
      path(mid,'M0 371 L512 0 V350 L0 563 Z');
      path(ink,'M0 460 L512 224 V277 L0 514 Z M0 552 L512 386 V575 H0 Z');
      line(light,11,'M0 549 L512 361');at(313,322,.99,0,sunset);
    }else{
      path(mid,'M0 243 L246 0 H512 V138 L0 494 Z');
      path(accent,'M0 492 L374 146 L259 400 L512 235 V355 L104 546 L220 338 Z');
      line(white,10,'M0 433 L334 166');line(mid,32,'M0 563 L512 417');
      at(312,338,.91,.04,bolt);
    }
    line(ink,10,'M1 557 Q298 557 501 483');
    c.restore();
  }
  c.restore();
  // A contrasting grooved traction pad frames the nose and tail prints.
  c.save();c.translate(512,768);
  c.beginPath();c.rect(-512,-190,1024,380);c.clip();
  rect(frost?grad(-440,0,443,0,ink,accent,ink,mid):duck?light:aloha?cream:sun?accent:ink,-512,-190,1024,380);
  for(const side of [-1,1]){
    c.save();c.scale(1,side);
    const rail='M-499 95 Q-306 211 178 170 Q460 158 489 -3';
    line(ink,85,rail);line(mid,64,rail);line(light,37,rail);line(accent,18,rail);
    c.restore();
  }
  const pad='M-386 -116 Q-47 -170 187 -124 L251 -6 L187 124 Q-47 170 -386 116 L-448 0 Z';
  line(light,9,pad);path(ink,pad);
  c.save();c.clip(new Path2D(pad));
  for(let x=-480;x<255;x+=15)line('#ffffff29',5,`M${x} -160 l80 160 -80 160`);
  line(mid,13,'M-442 0 H237');
  c.restore();
  if(duck){
    for(const [y,color] of [[-24,mid],[0,light],[24,accent]])line(color,24,`M-510 ${y} H-104`);
    at(0,0,1.11,.13,citrus);
    at(0,0,.99,-.17,mallard);
    at(341,0,1.01,.3,citrus);
    path('#108061','M337 -39 Q325 -71 369 -80 Q355 -32 337 -39');
    path('#132855','M354 23 Q353 -32 406 -45 Q401 14 354 23');
  }else{
    if(frost){
      at(-351,0,.48,.1,star);at(198,63,.56,.2,sparkle);at(226,-57,.9,.1,sparkle);
    }
    if(!aloha&&!sun&&!frost)dot(accent,0,0,98);
    if(prints[print]){
      dot(light,0,0,101);dot(accent,0,0,93);
      at(0,0,.83,.04,emblem);at(356,0,.82,-.17,emblem);
    }else{
      at(0,0,.9,.04,emblem);at(332,0,.99,-.24,emblem);
    }
    for(const x of [-410,prints[print]?201:240])for(const [i,tint] of [accent,light,mid].entries()){
      line(tint,13,`M${x-41+i*13} -149 l52 149 -52 149`);
    }
  }
  c.restore();
}
