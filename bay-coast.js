// A continuous hand-shaped horizon. Angular coordinates are stylized for
// readability at water level. These silhouettes aren't navigation charts.
export function paintBay(c,id) {
  const {width:W,height:H}=c.canvas;
  c.setTransform(W/8192,0,0,H/600,0,0);
  c.clearRect(0,0,8192,600);
  let seed=84399;
  const rnd=()=>((seed=Math.imul(seed,16807)>>>0)/4294967296);
  const {sin,cos,PI,max}=Math;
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
  const top=552;
  // Low afternoon haze over rolling East Bay hills.
  const hills=id==='third'?.71:id==='hookipa'?.68:1;
  const ridge=(keys,base,shade,light,rough=1)=>{
    const pts=[],heights=[],x0=keys[0][0],x1=keys.at(-1)[0];
    for(let i=0;i<keys.length-1;i++){
      const [a,b]=keys[i],[m,n]=keys[i+1];
      for(let x=a;x<m;x++){
        const h=b+(n-b)*(x-a)/(m-a);
        const noise=rough*(5.5*sin(x*.044)+2.3*cos(x*.116)+1.6*sin(x*.236)+2*rnd()-1);
        const y=top-max(-7,h*hills+noise);
        pts.push([x,y]);heights.push(y);
      }
    }
    path(base,[...pts,[x1,600],[x0,600]]);
    // Interleaved spurs and shaded gullies, partially dissolved in haze.
    c.save();c.clip();
    for(let x=x0;x<x1;){
      const y=heights[x-x0],down=top-y,arm=down*(.08+.7*rnd()),s=3+arm*rnd();
      c.globalAlpha=.05+(.40+(rough>1?.10:0))*rnd();
      path(shade,[[x-17,y-17],[x,y],[x+s*.22,y+arm*.32],[x+s*.34,y+arm*.59],[x+s*1.34,y+arm],
        [x+s*1.7,top],[x+s*.51,top],[x+.16*s,y+.71*arm],[x-s*.54,y+.58*arm]]);
      path(light,[[x-11,y-17],[x,y+2],[x-s*.24,y+arm*.36],[x-s,y+arm*.76],[x-s*.37,y+arm*.24]]);
      x+=7+Math.floor(21*rnd());
    }
    c.globalAlpha=1;
    rect(x0,top-126,x1-x0,150,gradient(top-126,150,'#d9e0ee00','#e3dfbf24','#abcad366'));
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
  function gate(){
    const dark='#943f37',rust='#c74b32',sun='#fa8d59',fog='#a0b2bd';
    // Three spans, two sets of suspenders and the trussed deck.
    const spans=[[3680,103,4190,266,123],[4190,266,5390,203,484],[5390,203,5890,67,104]];
    const deck=x=>top-80+.014*(x-4190)+.000008*(x-4670)**2;
    for(const dx of [-8,8]){
      for(const [a,h,b,k,sag] of spans){
        const pts=[];
        for(let i=0;i<=64;i++){
          const t=i/64,x=a+(b-a)*t,y=top-h+(h-k)*t-sag*t*(t-1);
          pts.push([x+dx,y]);
          if(i%2===0)path(dx<0?'#964742ba':'#bf674fc4',[[x+dx,y],[x+dx,deck(x)]],1.6);
        }
        path(dx<0?dark:rust,pts,dx<0?3.7:3.2);
        path('#ffd2a4',pts,.85);
      }
    }
    for(const [x,h] of [[4190,266],[5390,203]]){
      const m=h/260;
      rect(x-28*m,top-12*m,56*m,16*m,fog);
      rect(x-21*m,top-13*m,37*m,12*m,'#666f77');
      for(let y=34;y<244;y+=35){
        rect(x-15*m,top-m*y,30*m,8*m,rust);
        rect(x-15*m,top-m*y+6*m,30*m,2*m,dark);
        rect(x-15*m,top-m*y,30*m,1*m,sun);
      }
      for(const dir of [-1,1]){
        const X=x+dir*15*m;
        rect(X-5*m,top-h-6*m,10*m,h-6*m,dark);
        rect(X-4*m,top-h-6*m,6*m,h-6*m,rust);
        rect(X-4*m,top-h-6*m,1.5*m,h-6*m,sun);
        for(let i=0;i<8;i++)rect(X-m*(4+i*.36),top-h+m*32*i,m*(8+i*.72),m*2,rust);
        rect(X-3*m,top-h-9*m,6*m,3*m,sun);
      }
    }
    for(let x=3670;x<5890;x+=16){
      const a=deck(x),b=deck(x+16);
      path(dark,[[x,a],[x+16,b]],5);
      path('#753e39',[[x,a+10],[x+16,b+10]],3);
      path(rust,[[x,a+10],[x+8,a+1],[x+16,b+10]],2.8);
      path('#fbb579',[[x,a-2],[x+16,b-2]],1);
      if(rnd()<.38)rect(x,a-5,5,3,rnd()<.8?'#e3e3d1':'#364453');
    }
    for(let x=3800;x<4090;x+=84)rect(x,deck(x)+8,7,90,dark);
    for(let x=5520;x<5830;x+=77)rect(x,deck(x)+8,6,75,dark);
  }
  function highrise(){
    // Hayward side recedes into the haze. The darker girder flares
    // down into either side of the channel piers.
    const y=x=>top-15-63*Math.exp(-(((x-4830)/608)**2))-.008*(x-4800);
    const spans=[3610];
    for(let x=3610;x<6480;){
      x+=x<4180?45:x<4550?67:x<5080?190:x<5450?119:93;
      spans.push(x);
    }
    for(let j=0;j<spans.length-1;j++){
      const x=spans[j],z=spans[j+1],y0=y(x),y1=y(z),h=top-y0;
      const w=x<4180?4.5:x<4550?7:10;
      const girder=z-x>=150?18:z-x>=100?11:6;
      const dark='#475b6a',light='#d0ccbb';
      path(dark,[[x,y0],[z+.5,y1],[z+.5,y1+girder],[z-(z-x)*.15,y1+8],[x+(z-x)*.25,y0+6],[x,y0+girder]]);
      path(light,[[x,y0],[z+.5,y1]],4);
      path('#707a82',[[x,y0-2],[z+.5,y1-2]],1.3);
      for(let i=0;i<2;i++){
        const m=x+i*w*1.58;
        rect(m-w*.6,y0+4,w*.85,h,dark);
        rect(m-w*.1,y0+4,w*.47,h,'#aaa8a0');
      }
      rect(x-w*.85,top-10,3.42*w,13,dark);
      rect(x-w*.85,top-10,3.42*w,2,light);
      rect(x-w*.78,y0+girder,w*2.8,4,dark);
      const count=Math.ceil((z-x)/56);
      for(let i=0;i<count;i++){
        const t=i/count,q=x+t*(z-x),r=y0+(y1-y0)*t;
        path('#657584',[[q,r],[q,r-11],[q+4,r-12]],1.3);
        if(rnd()<.8)rect(q+7,r-6,10,4,rnd()<.6?'#e7ddd7':'#8d8b84');
      }
    }
  }
  function palms(a,b) {
    for(let x=a;x<b;x+=9+40*rnd()){
      const h=15+36*rnd(),r=h*.4,bend=(rnd()-.46)*20;
      const y=top-h,X=x+bend;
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
  function sail(x,size,tint) {
    c.save();c.translate(x,top);c.scale(size,size);
    path(tint,[[-22,-7],[22,-7],[13,-1],[-18,-1]]);
    path('#fffbea',[[0,-54],[0,-10],[-18,-10]]);
    path('#efeee4',[[3,-46],[20,-11],[3,-13]]);
    path('#516174',[[1,0],[1,-58]],1.2);
    c.restore();
  }
  const gold=gradient(345,215,'#8b8478','#b59570','#b8a284');
  if(id==='crissy'){
    ridge([[720,0],[1210,52],[1650,104],[1720,83],[2210,44],[2440,64],[3340,188],[3830,96],[4040,-5]],
      '#8194a1','#536c88','#d2ada0');
    ridge([[1620,0],[2360,60],[2720,112],[3020,78],[3390,99],[3840,131],[3980,13],[4180,-5]],
      '#6e887e','#405671','#d6be8d');
    ridge([[5040,-5],[5270,104],[5620,187],[5900,139],[6140,237],[6580,111],[6800,67],[7140,133],[7440,-4]],
      '#8294a2','#4c6a7e','#b7a695',1.5);
    ridge([[5120,-5],[5360,35],[5600,124],[5790,96],[6060,159],[6430,80],[6630,0]],gold,'#585e63','#e8b980',.72);
    skyline(2060,1.65);shore(1080,3360,13,'#cfc6ad','#697d79',.42);
    shore(3280,3860,29,'#737e63','#4d6c65',.9);shore(5540,6430,16,'#767060','#4c6e72',.85);
    c.save();c.translate(4760,top);c.scale(.69,.65);c.translate(-4760,-top);gate();
    path('#6c443c',[[3680,top-102],[3680,top-46],[3480,top-32],[3480,top-82]]);
    c.restore();
    ridge([[5450,-8],[5510,37],[5560,54],[5760,76],[6120,57],[6410,-8]],'#776f63','#454e53','#cb976d',.8);
    shore(5780,6330,20,'#847960','#475e55',.9);
    ridge([[3280,-8],[3410,109],[3610,98],[3990,79],[4040,52],[4080,27],[4130,-8]],'#546a64','#415650','#918a62',.63);
    sail(4750,.68,'#4f6580');sail(5620,.47,'#a85a43');
    sail(6030,.55,'#674d48');sail(3820,.42,'#4f6580');
    // Alcatraz beyond the eastern reach.
    ridge([[7730,-3],[7840,23],[8050,20],[8110,-4]],'#838a81','#5f737b','#edd9b6',.45);
    rect(7860,top-39,97,18,'#c8bca8');rect(7968,top-55,8,36,'#f7e7be');rect(7966,top-56,12,4,'#575961');
  }else if(id==='third'){
    ridge([[0,70],[380,94],[760,81],[1130,163],[1710,119],[2250,168],[2720,125],[3270,171],[3870,84],[3960,90],[4420,107],[5000,98],[5230,118],[5480,98],[6100,176],[6600,125],[7080,181],[7610,93],[8192,70]],
      '#9ba5ae','#71859d','#bdb4aa',.51);
    ridge([[0,32],[380,49],[1090,68],[1480,99],[1880,72],[2430,152],[2850,91],[3210,111],[3560,63],[3810,16],[4250,58],[4470,43],[4850,36],[5230,74],[5460,47],[5780,57],[6080,95],[6430,63],[7040,133],[7780,42],[8192,32]],gold,'#747376','#ffcf82',.48);
    shore(0,8192,6,'#bec1bf','#839494',.5);
    skyline(1820,1.1);
    // Foster City's low office blocks, levee and eucalyptus groves.
    for(let x=2300;x<3660;x+=57+rnd()*84){
      const h=12+33*rnd(),w=37+68*rnd();
      rect(x,top-h,w,h,'#b6b9b6');
      for(let y=5;y<h;y+=6)rect(x+1,top-h+y,w-9,3,'#738795');
    }
    shore(2300,3610,23,'#b7a279','#465f60',.85);
    highrise();
    shore(6040,7060,14,'#b4aa87','#546760',.78);
    sail(4280,.43,'#687984');sail(5400,.36,'#a95f43');
  }else{
    ridge([[1160,-5],[1710,111],[2310,198],[2790,255],[3330,173],[3760,157],[4080,91],[4610,-6]],
      gradient(277,274,'#638597','#8ca6b2','#bad2ce'),'#456576','#bac3b3',1.4);
    ridge([[3570,-5],[3970,58],[4210,101],[4530,267],[4640,255],[4780,341],[4860,328],[4980,366],[5100,287],[5240,321],[5340,257],[5520,231],[5680,128],[6040,46],[6220,-5]],
      gradient(165,378,'#658499','#426b79','#568c77','#82a98c'),'#23475f','#88a78c',1.13);
    ridge([[3590,-5],[4060,43],[4290,129],[4430,102],[4530,148],[4650,94],[4920,89],[5050,130],[5320,157],[5530,117],[5940,28],[6010,-5]],
      gradient(358,204,'#305f6b','#407a68','#709b70'),'#224654','#94bf7b',.8);
    shore(1780,5540,13,'#89a082','#3e7567',.86);
    for(const [a,b] of [[3130,3690],[3940,4380],[4660,4840],[5290,5550]]){
      shore(a,b,17,'#608a54','#2e604c',.91);palms(a,b);rect(a,top-4,b-a,5,'#f2dfae');
    }
    sail(5820,.57,'#a95a44');sail(6050,.36,'#3b6b8d');
  }
}
