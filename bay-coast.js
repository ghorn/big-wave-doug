import {sceneryRandom} from './random.js';
// A continuous hand-shaped horizon. Angular coordinates are stylized for
// readability at water level. These silhouettes aren't navigation charts.
export function paintBay(c,id) {
  const {width:W,height:H}=c.canvas;
  c.setTransform(W/8192,0,0,H/600,0,0);
  c.clearRect(0,0,8192,600);
  if(id==='crissy')return; // Crissy uses the scene's world-space landmarks.
  const rnd=sceneryRandom(84399);
  const {sin,cos,max,min}=Math;
  const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
  const gradient=(y,h,...paint)=>{
    const g=c.createLinearGradient(0,y,0,y+h);
    paint.forEach((color,i)=>g.addColorStop(i/(paint.length-1),color));
    return g;
  };
  function path(color,points,line=0) {
    c.beginPath();
    for(const [x,y] of points)c.lineTo(x,y);
    if(line){c.strokeStyle=color;c.lineWidth=line;c.stroke()}
    else {c.fillStyle=color;c.closePath();c.fill()}
  }
  // Matches offshore.js land() with the canvas texture's flipped V.
  // 8192/(2*pi) and 600*2.173 are both ~1304 pixels per radian.
  // +Z = x 5038, +X = 2990, -Z = 942, -X = 7086.
  const top=545;
  const ridge=(keys,base,shade,light,rough=1)=>{
    const pts=[],heights=[],x0=keys[0][0],x1=keys.at(-1)[0];
    for(let i=0;i<keys.length-1;i++){
      const [a,b]=keys[i],[m,n]=keys[i+1];
      for(let x=a;x<m;x++){
        const h=b+(n-b)*(x-a)/(m-a);
        const noise=rough*(5.5*sin(x*.044)+2.3*cos(x*.116)+1.6*sin(x*.236)+2*rnd()-1);
        const y=top-max(-7,h+noise);
        pts.push([x,y]);heights.push(y);
      }
    }
    path(base,[...pts,[x1,600],[x0,600]]);
    // Interleaved spurs and shaded gullies, partially dissolved in haze.
    c.save();c.clip();
    // Follow the sloping skyline down through successive rain shadows.
    // Their longer wavelength at lower elevation softens the foothills.
    for(let j=0;j<6;j++){
      const band=[];
      for(let x=x0;x<x1;x+=2){
        const h=top-heights[x-x0],u=x*.016+j*.95;
        const f=.88-.137*j+.125*sin(u)+.072*cos(2.61*u+j)+.025*sin(8*u);
        band.push([x,top-max(0,h*f)]);
      }
      c.globalAlpha=.11+.085*rnd();
      path(j%2?light:shade,[...band,[x1,top+1],[x0,top+1]]);
    }
    for(let x=x0;x<x1;){
      const y=heights[x-x0],h=top-y,arm=h*(.14+.71*rnd());
      const dir=sin(.014*x)+.36*sin(.07*x),s=dir*arm;
      c.globalAlpha=.035+.15*rnd();
      path(shade,[[x,y],[x+s*.22,y+arm*.32],[x+s*.34,y+arm*.59],[x+s,y+arm],
        [x+s*.27-3,y+arm*.72],[x+s*.14-4,y+.47*arm],[x-9,y+.36*arm]]);
      x+=3+Math.floor(17*rnd());
    }
    c.globalAlpha=1;
    rect(x0,top-148,x1-x0,150,gradient(top-148,150,'#d9e0ee00','#e3dfbf10','#7d9cb855'));
    c.restore();
  };
  function shore(x1,x2,base,sun,shade,trees=.5) {
    rect(x1,top-base,x2-x1,base+48,shade);
    for(let x=x1;x<x2;x+=1+rnd()*5){
      const y=top-base;
      if(rnd()<trees){
        const width=5+rnd()*8;
        c.beginPath();c.ellipse(x,y,width,2+rnd()*width*.75,.1,0,Math.PI*2);
        c.fillStyle=rnd()<.72?shade:sun;c.fill();
      }else{
        const width=5+rnd()*16,h=2+rnd()*6;
        rect(x,y-h,width,h+3,sun);
        rect(x+width*.64,y-h,width*.36,h+1,shade);
      }
    }
    rect(x1,top-1,x2-x1,2,sun);
  }
  function skyline(x,size) {
    c.save();c.translate(x,top);c.scale(size,size);
    const edges=[[-80,0],[0,22],[120,37],[230,67],[330,10],[365,12],[405,25],[445,0]];
    for(let layer=0;layer<3;layer++)for(let i=1;i<edges.length;i++){
      const [s,a]=edges[i-1],[e,b]=edges[i];
      for(let u=s;u<e;){
        const width=6+rnd()*13;
        const h=(a+(b-a)*(u-s)/(e-s))*(.4+rnd()*.72)*(1-.28*layer);
        rect(u,-h,width,h,'#7790a0');
        rect(u,-h,width*.32,h,rnd()>.45?'#d2cac1':'#aab8be');
        if(rnd()<.32)rect(u+3,-h-3,width*.56,3,'#8196a5');
        u+=width+rnd()*4;
      }
      if(layer===0&&i===4){
        path('#738395',[[135,0],[150,-83],[153,-108],[157,-83],[171,0]]);
        path('#f8e3c5',[[136,0],[153,-105],[146,0]]);
        path('#627786',[[218,0],[220,-62],[223,-77],[228,-82],[234,-82],[238,-77],[241,-62],[243,0]]);
        rect(225,-78,5,77,'#a4c4ce');
      }
    }
    c.restore();
  }
  function palms(a,b,lift=0) {
    for(let x=a;x<b;x+=9+40*rnd()){
      const h=15+36*rnd(),r=h*.4,bend=(rnd()-.46)*20;
      const y=top-h-lift,X=x+bend;
      path('#3a5c50',[[x-2,top],[x+bend*.24-1,y+.48*h],[X-1,y],[X+1,y],[x+bend*.24+2,y+.48*h],[x+2,top]]);
      for(let i=0;i<10;i++){
        const t=(i+rnd())*.63,dx=cos(t)*r,dy=sin(t)*r*.5;
        c.beginPath();c.moveTo(X,y);
        c.quadraticCurveTo(X+dx*.65,y+dy-10,X+dx,y+dy+7);
        c.quadraticCurveTo(X+dx*.72,y+dy-3,X,y);
        c.fillStyle=i<5?'#235652':'#46785d';c.fill();
      }
    }
  }
  function rocks(a,b,level,n=8){
    for(let x=a;x<b;){
      const y=top-level(x),h=.7+n*rnd(),w=h*(.8+rnd());
      path(rnd()<.52?'#39454c':'#4e5453',[[x-w*.35,top+4],[x,y-h*.7],[x+w*.56,y-h],[x+w,y-h*.42],[x+w*1.6,top+5]]);
      path('#a0958277',[[x,y-h*.7],[x+w*.56,y-h],[x+w,y-h*.42],[x+w*.45,y-h*.72]]);
      x+=w*.85;
    }
  }
  function cars(a,b,level){
    const paint=['#fff5e0','#f9f5ec','#6392ac','#ed964b','#526478','#b5b8b1'];
    for(let x=a;x<b;x+=12+12*rnd()){
      const y=top-level,h=3+rnd()*3;
      rect(x,y-h,12,h,paint[Math.floor(6*rnd())]);
      rect(x+3,y-h-2,7,2,'#f4efe0');
      rect(x+4,y-h-1,5,2,'#47505b');
      rect(x+1,y-1,2,2,'#283642');rect(x+9,y-1,2,2,'#283642');
    }
  }
  function highrise(){
    // View from offshore at Baywinds. Long, low Hayward causeway to
    // the east, then a clear navigation span and a shallow descent to
    // Foster City. Spacings foreshorten toward the distant east end.
    const deck=u=>top-6-33*Math.exp(-(((u-2810)/535)**2));
    function span(x,z,scale,rise){
      const y=deck(x),y2=deck(z),s=z-x;
      const girder=rise?6:2;
      const g=scale*girder;
      const pier=rise?scale*4:1.5;
      const shade=rise?'#4d5663':'#727f8c';
      path(shade,[[x,y],[z+.3,y2],[z+.3,y2+g+1],[z-s*.22,y2+.48*g+1],[x+s*.22,y+.48*g+1],[x,y+g+1]]);
      path(rise?'#cc8b70':'#c8c4b8',[[x,y],[z,y2]],1.3*scale+.8);
      path('#f1e8d3',[[x,y-1],[z,y2-1]],.84*scale);
      rect(x-pier,y+g,pier*2,top-y-g+1,shade);
      rect(x-pier,y+g,pier*.7,top-y-g+1,'#c7c6bd');
      if(!rise)return;
      rect(x-pier*1.7,y+g,pier*3.4,2*scale,'#8b9294');
      rect(x-pier*1.8,top-pier,pier*3.6,pier,'#65717d');
      for(let i=0;i<s/45;i++){
        const t=i*45/s,q=x+t*s,r=y+(y2-y)*t;
        if(rnd()<.67)rect(q+6,r-3,6*scale,1.7*scale,rnd()<.5?'#e6ded7':'#4e6074');
        if(i%2===0)path('#8e9493',[[q,r],[q,r-8*scale],[q+3*scale,r-9*scale]],.9);
      }
    }
    for(let x=1630;x<2085;){
      const z=min(2085,x+5+(x-1630)*.045);
      span(x,z,.47,false);x=z;
    }
    let x=2085;
    for(const z of [2127,2177,2238,2306,2383,2460,2542,2636,2741,2895,3001,3094,3179,3258,3330,3396,3451]){
      span(x,z,.76+.38*sin(Math.PI*(x-2085)/1366),true);x=z;
    }
    for(;x<3597;x+=21)span(x,x+21,.8,false);
  }
  function office(x,width,height,rows){
    const y=top-height;
    rect(x,y,width,height,'#e2ddcd');
    rect(x+width*.71,y,width*.29,height,'#abaea9');
    rect(x+width*.18,y-3,width*.32,3,'#dadcdb');
    for(let i=0;i<rows;i++){
      const row=y+4+i*(height-5)/rows;
      for(let q=x+3;q<x+width-4;q+=6){
        rect(q,row,4.3,(height-8)*.6/rows,rnd()<.11?'#c1d2da':q>x+width*.71?'#546576':'#748595');
      }
    }
    rect(x-1,y,width+2,1.7,'#fffadf');
  }
  if(id==='third'){
    // +Z faces the Peninsula (SW), +X toward the San Mateo bridge (SE).
    // Across the channel the East Bay reads as two long, low ridges.
    ridge([[0,39],[380,43],[545,37],[960,47],[1130,37],[1460,34],[1820,42],[2250,55],[2550,41],[3100,35],[3310,46],[3720,31],[4010,39],[4800,81],[5050,66],[5390,85],[5740,61],[6010,57],[6520,73],[6750,54],[7110,25],[7370,12],[7600,21],[7960,35],[8192,39]],
      '#8ca4bc','#6b87a3','#c9c4bc',.42);
    ridge([[0,19],[390,22],[670,34],[850,30],[1220,21],[1700,28],[1960,20],[2090,31],[2450,26],[2750,11],[3340,19],[3600,10],[4190,25],[4310,37],[4780,39],[5320,46],[5730,38],[5950,50],[6140,34],[6700,47],[7060,14],[7370,1],[7660,7],[8192,19]],
      '#9fa7ab','#7c8b97','#e1d5b7',.32);
    for(let x=0;x<8192;x+=5+17*rnd()){
      const h=1+4*rnd();
      rect(x,top-h,2+10*rnd(),h,rnd()>.4?'#b5bcc4':'#a0a5ac');
    }
    // San Francisco is far beyond SFO to the northwest.
    c.globalAlpha=.69;skyline(7440,.23);c.globalAlpha=1;
    highrise();
    // Cream office block at the west end of the girder span and the
    // smaller blocks set behind the levee along the Foster City edge.
    for(const x of [4260,4600,4780,5670,5730,6090,6590]){
      office(x,55+49*rnd(),18+20*rnd(),3+Math.floor(rnd()*3));
    }
    office(3796,174,52,6);
    office(3979,70,36,5);
    shore(3510,4470,6,'#b5af84','#586b60',.76);
    shore(4490,5960,12,'#878b62','#465d51',.88);
    shore(5950,6830,6,'#888d72','#526862',.68);
    // Mariners Point driving range netting, the busy launch, the gap
    // in the riprap down to the water and the windsock at the point.
    for(let x=4790;x<5350;x+=43){
      rect(x,top-59,1.8,49,'#586a70');
      path('#627778aa',[[x,top-58],[x+21,top-55],[x+43,top-58]],.86);
      rect(x,top-55,42,37,'#46687125');
    }
    cars(4750,5090,13);cars(5220,5480,13);
    rect(4090,top-10,2290,13,'#8d845f');
    rocks(3830,5060,()=>2,6);rocks(5170,6440,()=>2,6);
    path('#c1b09a',[[5045,top],[5083,top-11],[5148,top-11],[5188,top]]);
    rect(5268,top-55,1.6,47,'#434f50');
    path('#fff9dc',[[5268,top-55],[5239,top-51],[5239,top-47],[5268,top-46]]);
    rect(5250,top-52,7,5,'#e38554');
    rect(5262,top-54,6,8,'#e38554');
    return;
  }

  function pavilion(x,y){
    for(let i=0;i<5;i++)rect(x-20+i*10,y,2,17,'#755544');
    rect(x-22,y+2,43,4,'#463b34');
    path('#a07754',[[x-28,y+2],[x-17,y-8],[x+10,y-8],[x+26,y+2]]);
    path('#735a4b',[[x-28,y+2],[x-17,y-8],[x-7,y+2]]);
    rect(x-28,y+2,54,2,'#473f3e');
    rect(x-21,y+13,42,2,'#e8daba');
  }
  function lookout(x){
    for(const k of [-9,9])path('#d9c6a1',[[x+k,top-10],[x+k*.62,top-33]],2.7);
    path('#f7efd7',[[x-8,top-28],[x+8,top-28],[x+10,top-44],[x-10,top-44]]);
    rect(x-9,top-43,18,7,'#374c52');
    rect(x-12,top-45,24,3,'#e1c89a');rect(x-12,top-31,24,3,'#d6a26a');
    rect(x+6,top-60,1.2,15,'#f0eee8');
    path('#e95238',[[x+6,top-60],[x+17,top-58],[x+6,top-54]]);
  }
  // At Ho‘okipa the launch looks out at a clear ocean to the north.
  // The West Maui massif sits behind the headland off to the west.
  // Repeat the same seeded coastline over the panorama seam at ESE.
  function maui(){
    ridge([[1610,-6],[2000,58],[2150,63],[2230,85],[2390,102],[2540,96],[2710,110],[2780,95],[2890,91],[3040,68],[3270,37],[3530,5],[3620,-5]],
      gradient(430,112,'#7591aa','#8daac0','#bed3d3'),'#456484','#a0b8c6',.65);
    ridge([[1740,-5],[2080,28],[2320,34],[2390,42],[2480,35],[2760,26],[3090,15],[3280,4],[3520,-5]],
      '#7c95a5','#5b728e','#b9bcc3',.32);
    // Broad shoulder of Haleakalā above the fields inland.
    ridge([[-1690,-6],[-1210,26],[-945,58],[-180,123],[140,156],[330,179],[560,172],[760,166],[1000,161],[1370,134],[1860,74],[2100,35],[2400,-5]],
      gradient(350,200,'#6f91ab','#7d9da6','#94bdad'),'#567889','#9eb49d',.38);
    ridge([[-1340,-7],[-1080,18],[-860,22],[-480,50],[-330,45],[100,77],[600,92],[1240,75],[1600,48],[1780,26],[2100,34],[2270,24],[2690,-7]],
      gradient(423,120,'#3b716b','#789352','#aaa756'),'#426f54','#dfc76a',.4);
    // Ochre cane fields, scattered trees and the thin road behind
    // the sand. The eastern lookout cliff is steeper than the west.
    for(let x=-820;x<1950;x+=rnd()*31+13){
      const y=top-39-23*sin((x+800)*.00113);
      const size=2+10*rnd(),bend=rnd()*8-4;
      path('#665e43',[[x,y+4],[x+1,y+3],[x+bend+1,y-size*1.2],[x+bend-1,y-size]]);

      for(let k=0;k<4;k++){
        c.beginPath();c.ellipse(x+bend+size*(rnd()-.5),y-size*(1+rnd()),size*(.4+.37*rnd()),size*(.5+.6*rnd()),.1,0,6.29);
        c.fillStyle=k<2?'#48664d':'#617e4c';c.fill();
      }
    }
    ridge([[-1070,-6],[-920,49],[-760,55],[-490,53],[-200,47],[380,51],[815,49],[1310,48],[1770,39],[2200,24],[2480,0]],
      '#b4ad62','#818343','#fff59c',.25);
    // Vegetated edges, a winding local road and wind-pruned palms.
    shore(-830,2000,22,'#79904a','#385e42',.95);
    shore(-510,1860,16,'#627d43','#224934',.93);
    cars(-230,340,20);cars(1080,1320,20);cars(1510,1680,20);
    for(const [a,b] of [[-610,-380],[110,220],[370,665],[760,870],[1390,1550],[1730,1840]]){
      palms(a,b,18);
    }
    // Sand, dark basalt shelf and the retaining wall along the park.
    for(let x=-705;x<1905;x++){
      const h=14+2*sin(.008*x)+cos(.026*x)+rnd();
      rect(x,top-h,1,h+5,'#efd195');
      rect(x,top-h,1,1+3*rnd(),'#c1a26377');
      rect(x,top-4,1,2+3*rnd(),'#a2986d91');
    }
    path('#4a5046',[[-270,top-21],[540,top-22],[542,top-14],[-269,top-11]]);
    for(const x of [-90,115,277,650,863])pavilion(x,top-37);
    lookout(512);lookout(1380);
    ridge([[-1310,-5],[-1150,11],[-1080,40],[-1010,63],[-880,67],[-770,64],[-576,56],[-455,35],[-370,28],[-312,0]],
      '#54653f','#393c37','#8b9261',.85);
    ridge([[1640,-6],[1790,15],[1920,28],[2120,32],[2240,24],[2390,20],[2440,7],[2510,-6]],
      '#68723e','#544a36','#c2aa6a',.55);
    ridge([[-1310,-5],[-1160,11],[-1030,29],[-960,24],[-808,35],[-680,28],[-470,14],[-312,0]],
      '#4e5553','#232f38','#866f68',1.16);
    rocks(-1290,-300,x=>3+5*max(0,1-Math.abs((x+860)/410)),12);
    rocks(1570,2520,x=>5+8*max(0,1-Math.abs((x-1990)/390)),10);
    rocks(-380,60,()=>2,7);rocks(185,350,()=>2,6);rocks(670,1110,()=>2,5);
    for(let x=-1270;x<2500;x+=4+17*rnd())rect(x,top-3-2*rnd(),rnd()*23,.6+rnd()*1.6,'#e4fdf6bb');
  }
  const initial=rnd.state();
  maui();
  c.save();c.translate(8192,0);rnd.reseed(initial);maui();c.restore();
}
