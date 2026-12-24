// Original stylized panoramas, painted only when the break changes.
import {activeBreak} from './breaks.js';
export function paintCoast(ctx) {
  let seed = 384733;
  const rnd = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const jitter = r => r * (rnd() * 2 - 1);
  const clamp = v => Math.max(0, Math.min(1, v));
  const mix = (a, b, t) => a + (b - a) * t;
  // Cylindrical sky atlas, facing land in real-world left-to-right order.
  // Local profiles use angular anchors [degrees from +Z, apparent elevation].
  // Heights and separations are art-directed for a typical lineup, especially
  // small landmarks. There is no depth or parallax in this distant layer.
  const sea = 0;
  const X = a => 16*a;
  const Y = a => -917*Math.sin(a*Math.PI/180);
  const {sin}=Math;
  const gradient = (x1, y1, x2, y2, stops) => {
    const g = ctx.createLinearGradient(x1,y1,x2,y2);
    stops.forEach(([t,c]) => g.addColorStop(t,c));
    return g;
  };
  const path = p => {
    ctx.beginPath();
    ctx.moveTo(...p[0]);
    for (let i = 1; i < p.length; ++i) ctx.lineTo(...p[i]);
  };
  function fill(p, color) {
    path(p);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function disk(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // A few small, interpolated noise octaves break up distant rock,
  // woods and roof color. Only touch the opaque parts of the atlas.
  function finish(id){
    const fuzz=document.createElement('canvas');
    const g=fuzz.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation='source-atop';
    const texture={mavericks:.26,pipeline:.55,nazare:.33,jaws:.60,teahupoo:.63,wedge:.27,blacks:.52,swamis:.37};
    ctx.globalAlpha=texture[id];
    for(const width of [96,416,1016]){
      const height=width>>3;
      fuzz.width=width;fuzz.height=height;
      const data=g.createImageData(width,height);
      for(let i=0;i<data.data.length;i+=4){
        const v=rnd();
        if(v>.56){data.data[i]=240;data.data[i+1]=225;data.data[i+2]=161}
        else {data.data[i]=8;data.data[i+1]=27;data.data[i+2]=40}
        data.data[i+3]=(width>500?68:49)*Math.abs(v-.5)*2;
      }
      g.putImageData(data,0,0);
      ctx.drawImage(fuzz,-2048,-331,4096,344);
    }
    ctx.globalAlpha=1;
    const haze=id==='mavericks'?'#c3d3e0':id==='nazare'?'#d2c4b4':'#c3d6d5';
    const seaMist=gradient(-1830,0,1830,0,[[0,haze+'b7'],[.16,haze+'56'],[.42,haze+'0c'],[.63,haze+'06'],[.84,haze+'50'],[1,haze+'ad']]);
    box(-2048,-331,4096,344,seaMist);
    ctx.restore();
  }
  // Fracture a skyline at several scales to give the basalt ledges an uneven edge.
  function ridge(keys, rough) {
    const points = [keys[0]];
    function split(a, b) {
      const w = b[0] - a[0];
      if (w < 5) { points.push(b); return; }
      const f = .5 + jitter(.09);
      const h = mix(a[1], b[1], f);
      const mid = [a[0] + w * f, h + jitter(rough * Math.pow(w,.72)) * clamp((sea + 35 - h) / 100)];
      split(a, mid);
      split(mid, b);
    }
    for (let i=1; i<keys.length; ++i) split(keys[i-1],keys[i]);
    return points;
  }

  function land(keys, rough, shadow, mist, light, strength, drift) {
    const peaks = ridge(keys,rough);
    const end = peaks[peaks.length - 1][0];
    const shape = peaks.concat([[end,sea+32],[keys[0][0],sea+32]]);
    const top = Math.min(...keys.map(p => p[1]));
    ctx.save();
    fill(shape, gradient(0,top,0,sea,[[0,shadow],[.43,shadow],[1,mist]]));

    // Fluted gullies. Convex ridgelines project towards the shore, and their
    // west-facing sides catch a sliver of late sunlight through the sea haze.
    const feet = peaks.map(([x,y]) => {
      const sway = drift + .11*Math.sin(x/135) + .047*Math.sin(x/45) + .025*Math.cos(x/17);
      return [x + sway*(sea-y), sea+jitter(5)];
    });
    const face = (i, f) => {
      const [x, y] = peaks[i], [xf, yf] = feet[i];
      return [mix(x,xf,f*.53 + f*f*.47) + Math.sin(f*3.14)*Math.min(18,(sea-y)*.08),
              mix(y,yf,f)];
    };
    const slope = (i,n) => {
      const a = peaks[Math.max(0,i-n)], b = peaks[Math.min(peaks.length-1,i+n)];
      return (b[1]-a[1]) / (b[0]-a[0]);
    };
    for (let i=0; i<peaks.length-1; ++i) {
      const tilt = slope(i,12) * .32 + slope(i,4)*.46 + slope(i,1)*.22;
      const lit = clamp((tilt-.05)*.8);
      const depth = clamp((-tilt+.04)*.64);
      const bottom = .63+jitter(.35);
      ctx.globalAlpha = strength * (.04 + (lit || depth*.46)) * (.66+jitter(.19));
      const bend = .20+jitter(.09);
      fill([face(i,0),face(i+1,0),face(i+1,bend),face(i+1,bottom),face(i,bend)],
          lit ? light : '#092436');
      if (lit > .18) {
        ctx.globalAlpha = strength * lit * (.48 + rnd()*.28);
        fill([face(i,0),face(i+1,0),face(i,.05+rnd()*.18)],light);
      }
    }
    ctx.globalAlpha = 1;
    fill(shape,gradient(peaks[0][0],0,end,0,[[0,'rgba(253,171,126,0)'],[.52,'rgba(253,171,126,0)'],[1,'rgba(255,186,148,.13)']]));
    ctx.restore();
    return peaks;
  }

  function palm(x,y,h,lean,ink,sun) {
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(h,h);
    const crown = lean - .04;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(-.036,.04);
    ctx.quadraticCurveTo(lean*.72-.04,-.54,crown-.011,-1);
    ctx.lineTo(crown+.012,-1);
    ctx.quadraticCurveTo(lean*.72+.012,-.54,.036,.04);
    ctx.fill();
    ctx.translate(crown,-1);
    disk(0,.01,.034,ink);
    const wind = .052 + jitter(.022);
    for (let i=0;i<11;i++) {
      const direction = i%2 ? 1 : -1;
      const incl = i/10;
      const dx = direction * (Math.sin(.38+2.45*incl)*.39 + jitter(.07)) + wind;
      const dy = -.2 + .53*incl + jitter(.066);
      const cx = dx*.66, cy = -.22 + .33*incl + jitter(.06);
      const onFrond = t => [2*t*(1-t)*cx + t*t*dx,2*t*(1-t)*cy + t*t*dy];
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.quadraticCurveTo(cx,cy,dx,dy);
      ctx.quadraticCurveTo(cx,cy+.047,0,.013);
      ctx.fillStyle = ink;
      ctx.fill();
      for (let j=1;j<15;j++) {
        const t = j/15, p = onFrond(t);
        const size = .09*Math.sin(t*2.8)*(.78+jitter(.32));
        fill([p, onFrond(t+.067), [p[0]+direction*size*.54 + jitter(.013), p[1]+size]],ink);
      }
      if (i<6) {
        ctx.beginPath();
        ctx.moveTo(0,0);
        ctx.quadraticCurveTo(cx,cy,dx,dy);
        ctx.strokeStyle = sun;
        ctx.lineWidth = .003;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function stack(x,w,h,shade){
    const base=sea+5;
    const tip=x+jitter(.21*w);
    const top=ridge([[x-.57*w,base],[x-.39*w,sea-(.25+.50*rnd())*h],[tip-.08*w,sea-h],
      [tip+.12*w,sea-(.75+.22*rnd())*h],[x+.39*w,sea-(.22+.28*rnd())*h],[x+.53*w,base]],1.54);
    const rock=[...top,[x+.53*w,sea+32],[x-.57*w,sea+32]];
    fill(rock,shade);
    ctx.save();path(rock);ctx.clip();
    for(const [u,v] of top){
      const dx=(sea-v)*.33;
      fill([[u,v],[u+10,v-8],[u+dx,sea],[u+dx-21,sea]],rnd()<.61?'#0f233645':'#ffffff22');
    }
    ctx.restore();
  }
  function building(x,y,w,h,c,roof){
    ctx.fillStyle=c;
    ctx.fillRect(x,y-h,w,h);
    fill([[x,y-h],[x+w*.42,y-h-w*.16],[x+w,y-h]],roof);
    ctx.fillStyle='rgba(18,31,58,.51)';
    for(let n=0;n<3;n++)ctx.fillRect(x+w*(.11+.29*n),y-h*.78,.11*w,.33*h);
  }
  function box(x,y,w,h,c){
    ctx.fillStyle=c;
    ctx.fillRect(x,y,w,h);
  }
  function line(x,y,u,v,w,c){
    path([[x,y],[u,v]]);
    ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();
  }
  function people(from,to,ground,height,n){
    const gear=['#21313e','#293642','#423842','#1e3341','#dbae71','#88433e','#e2d5bd','#29647c'];
    for(let i=0;i<n;i++){
      const x=mix(from,to,rnd()),y=ground(x)+jitter(.25*height);
      const h=height*(.82+jitter(.25)),w=h*.17;
      const ink=gear[Math.floor(gear.length*rnd())];
      box(x-.6*w,y-h*.47,w*.43,h*.5,'#26313e');
      box(x+.1*w,y-h*.47,w*.45,h*.5,'#26313e');
      box(x-w*.81,y-h*.78,w*1.62,h*.45,ink);
      disk(x,y-h*.87,w*.71,'#31323b');
      if(rnd()<.3)line(x,y-h*.66,x+w*1.6,y-h*1.06,w*.35,ink);
    }
  }
  function cottage(x,y,w,h,c,roof){
    const side=w*(.26+.15*sin(x*.13));
    const floor=y-h;
    const style=sin(x*.067);
    box(x,floor,w,h,c);
    box(x,floor,side,h,'#18263465');
    for(let j=0;j<2;j++)for(let i=0;i<5;i++){
      const l=x+w*(i+.24)/5,b=y-h*(j*.42+.41);
      const glass=rnd()<.16?'#f7dda8':i<2?'#263842c2':'#49616bbd';
      box(l,b,w*(style>-.24?.092:.17),h*.28,glass);
    }
    box(x+w*.34,y-h*.53,w*.68,h*.048,'#ffe0bb');
    box(x+w*.34,y-h*.48,w*.68,h*.063,'#031f3d68');
    box(x,floor,w,h*.1,'#151d2b68');
    if(style<-.24){
      box(x-.04*w,floor-h*.08,w*1.1,h*.12,'#eeded2');
      box(x+.12*w,floor-h*.26,w*.37,h*.18,'#927c6a');
      box(x+.12*w,floor-h*.26,w*.28,h*.18,c);
      for(let j=0;j<8;j++)box(x+w*(.35+j*.093),y-h*.66,w*.012,h*.15,'#f7d9be');
      return;
    }
    const rise=w*(.11+.09*style);
    fill([[x-w*.07,floor],[x+side*.72,floor-rise],[x+w*.78,floor-rise],[x+w*1.07,floor]],roof);
    fill([[x+side*.72,floor-rise],[x+side*1.42,floor],[x+w*1.07,floor],[x+w*.78,floor-rise]],'#fbe7cc3c');
    if(style>.77){
      fill([[x+w*.3,floor],[x+w*.46,floor-rise*.77],[x+w*.62,floor]],c);
      box(x+w*.41,floor-rise*.39,w*.095,rise*.31,'#39435a');
    }
  }
  function shoreSpray(x,w,h){
    for(let i=0;i<32;i++){
      const u=jitter(1),l=x+u*w,y=sea+2-rnd()*h*(1-u*u);
      fill([[l-w*.25,sea+6],[l,y],[l+w*.08,y+2],[l+w*.23,sea+6]],'#fffdf736');
    }
  }
  function glider(x,y,size,ink){
    ctx.save();ctx.translate(x,y);ctx.rotate(-.25);ctx.scale(size,size);
    // Small paragliders in the lift band just offshore of the bluffs.
    ctx.beginPath();ctx.moveTo(-70,0);ctx.quadraticCurveTo(-15,-57,70,-8);
    ctx.quadraticCurveTo(50,-27,-70,0);ctx.fillStyle=ink;ctx.fill();
    for(const a of [-66,-42,-14,23,54,66])line(a,-16*(1-a*a/4900)-5,4,62,.54,'#162636a3');
    disk(6,59,3,'#102c3b');
    fill([[10,61],[4,70],[-10,70],[-11,66],[1,65]],'#123348');
    ctx.restore();
  }
  const profile = (anchors,rough,shade,base,light,strength=.72,drift=.07) =>
    land(anchors.map(([a,h])=>[X(a),Y(h)]),rough,shade,base,light,strength,drift);
  function ground(rim, a) {
    const x=X(a);
    let i=1;
    while(i<rim.length-1&&rim[i][0]<x)i++;
    const [l,y]=rim[i-1],[r,z]=rim[i];
    return mix(y,z,clamp((x-l)/(r-l)));
  }
  // Irregular canopies in patches. Rim and near edge are sampled
  // separately so the tree line doesn't trace every fold of the hills.
  function grove(rim,a,b,size,col,highlight){
    for(let q=a;q<b;){
      const radius=size*(.32+.68*rnd())*(.78+.21*sin(q*.73));
      const x=X(q),y=ground(rim,q);
      for(let j=0;j<7;j++){
        const u=x+jitter(radius),v=y-.22*radius+jitter(.47*radius);
        disk(u,v,radius*(.27+rnd()*.39),col);
        if(j>3)disk(u-.18*radius,v-.18*radius,radius*(.18+rnd()*.19),highlight);
      }
      q+=radius*(.5+rnd()*.75)/16;
    }
  }
  function beach(a,b,h,ink,trim){
    const p=[[X(a),2],[X(a*.75+b*.25),-h*.78],[X((a+b)/2),-h],[X(a*.23+b*.77),-h*.84],[X(b),1]];
    fill(p,ink);
    for(let i=0;i<90;i++){
      const x=X(mix(a,b,rnd())),w=4+rnd()*57;
      fill([[x-w,2],[x,-rnd()*2],[x+w,1]],trim);
    }
  }
  function trees(rim,groups,ink='#183d30',glint='#cccd87'){
    for(const [a,h,count=1] of groups){
      for(let i=0;i<count;i++){
        const at=a+i*(.39+.42*rnd());
        palm(X(at),ground(rim,at)+2,h*(1+jitter(.21)),jitter(.21),ink,glint);
      }
    }
  }
  function wash(a,b,n,h){
    for(let j=0;j<n;j++)shoreSpray(X(mix(a,b,rnd())),15+rnd()*42,h*rnd());
  }
  function north(){
    // San Mateo County. Layered ranges behind Pillar Point. The stacks
    // sit in front of the short flat-topped bluff, not on the horizon.
    profile([[-89,0],[-79,.65],[-65,.94],[-53,2.2],[-47,2],[-38,3.4],[-33,3.7],[-27,3],
      [-20,4.7],[-13,4.2],[-7,5.3],[1,5.7],[6,5.1],[8,5.4],[15,4.6],[32,3.6],[38,4.2],[52,3.1],[67,1.6],[75,1.4],[90,.45],[99,0]],
      .22,'#71869a','#cbd2d1','#ecd4b2',.25);
    profile([[-83,0],[-59,1.1],[-53,.76],[-38,2.1],[-31,2.4],[-26,1.7],[-11,2.1],[5,2.3],[14,2.9],[21,2.3],[38,1.34],[57,1.6],[76,.4],[87,0]],
      .22,'#647988','#abc0c8','#f1d4aa',.31);
    const coast=profile([[-74,0],[-53,.64],[-42,.41],[-37,.93],[-32,1.3],[-30,1.23],[-19,.91],[-9,1.51],[26,1.02],[44,.61],[57,0]],
      .18,'#465560','#8b999f','#dbcbac',.41);
    grove(coast,-42,-23,5,'#3e5058','#465b5c');
    for(let i=0;i<100;i++){
      const x=X(21+31*rnd());box(x,-3-rnd()*6,2+rnd()*4,4,rnd()<.35?'#ddd6c8':'#b3aba2');
    }
    const head=profile([[-20,0],[-17,.66],[-16.2,1.2],[-15.5,2.6],[-13,2.93],[-8,3.05],[1,3],[7,2.8],[14,2.31],[20,1.3],[24,.34],[25,0]],
      .1,'#635952','#ae9480','#eed7a3',.81,-.09);
    for(let a=-15;a<20;a+=.14+rnd()*.34){
      const x=X(a),y=ground(head,a);
      const w=2+rnd()*11;
      fill([[x-w,y],[x,y],[x+jitter(6),-4],[x-w*.6,-12]],rnd()<.6?'#2f304046':'#f9d49146');
      box(x-w,y-1,w+4,3+rnd()*3,'#6a6f46');
    }
    grove(head,-12,-8,6,'#333d38','#424b3a');
    for(const [a,w,h] of [[-12,17,5],[-9,16,9],[-6,29,6],[-2,22,10],[.5,17,9],[2.1,28,7],[6,18,6]]){
      const x=X(a),y=ground(head,a);
      box(x,y-h,w,h,'#aaa79e');box(x,y-h,w*.63,h,'#827e7b');box(x,y-h,w,1.6,'#d6d6ca');
    }
    for(const a of [-13,-10.5,-8,-1,2.7,6.7])line(X(a),ground(head,a),X(a),-53-rnd()*11,1,'#404452');
    for(const [a,r] of [[-3.2,12.5],[-5.9,5.7],[1.6,6.7],[5.1,3.4]]){
      const x=X(a),y=ground(head,a)-r*1.9-1;
      box(x-r*.64,y+r*.47,r*1.28,1.5*r,'#77777b');
      box(x-r*.76,y+r*.91,r*1.52,r*.21,'#55555b');
      const glow=ctx.createRadialGradient(x-r*.44,y-r*.57,1,x,y,r);
      glow.addColorStop(0,'#fefdf0');glow.addColorStop(.59,'#dce2e0');glow.addColorStop(1,'#889aa9');
      disk(x,y,r,glow);
    }
    for(const [x,w,h] of [[-32,65,7],[-24,32,6],[-10,74,9],[-6,51,14],[-4,29,8],[3,35,18],[5.2,34,15],[9.3,82,8],[16,23,6],[28,38,7]]){
      stack(X(x),w,h,'#3a4a56');shoreSpray(X(x),w*.52,h*.75);
    }
    wash(-24,17,14,8);
  }
  function peahi(){
    // Pe‘ahi. Broad Haleakalā shoulder, two incised gulches, grazed
    // green ridges and an irregular dark basalt lip under the lookout.
    profile([[-102,0],[-89,.73],[-76,2.28],[-63,2.7],[-43,5.7],[-32,6.8],[-14,9.2],[-2,9.71],[17,8.7],
      [33,7.5],[52,4.1],[68,2.36],[72,1.63],[82,1.37],[89,.35],[98,0]],.17,'#537279','#99a99f','#d8c99f',.46);
    profile([[39,0],[51,1.7],[61,3.1],[65,3.6],[67,3.42],[70,4.3],[75,3.79],[81,2.26],[87,1.7],[96,0]],
      .36,'#6e858f','#99b0b7','#cedcbd',.41);
    const pasture=profile([[-92,0],[-72,1.45],[-57,3.2],[-39,5.2],[-28,5.9],[-21,6.23],[-4,6.1],[18,6.91],[26,6.4],[51,3.2],[68,1.43],[79,0]],
      .14,'#537347','#94a05d','#d0dc84',.64);
    const tree=profile([[-85,0],[-73,1.31],[-64,1.63],[-56,2.77],[-46,3.15],[-41,2.91],[-35,5.2],[-32,5.77],[-25,5.2],[-21,3.93],[-14,3.7],[-10,4.38],[-2,4.26],[5,5.1],[12,6.03],[16,6.36],[25,5.7],[33,4.2],[39,2.1],[48,2.24],[56,2.94],[68,.89],[79,0]],.33,'#244c3c','#447648','#d0e977');
    for(const [a,b,h] of [[-53,-37,6],[-36,-26,9],[-15,-2,6],[2,24,9],[36,47,7],[52,64,6]])grove(tree,a,b,h,'#1b493a','#376642');
    grove(pasture,-30,-18,4,'#2e543f','#4a703e');
    const ledge=profile([[-80,0],[-68,.83],[-63,1.54],[-52,1.9],[-44,1.71],[-39,2.7],[-31,3.2],[-28,1.35],[-23,.57],[-17,1.73],[-14,3.67],[-7,3.74],[3,3.6],[6,3.19],[8,1.2],[11,.33],[16,1.4],[17,3.1],[27,3.51],[34,2.71],[40,2.31],[43,.42],[49,1.9],[53,2.07],[62,.72],[72,0]],.2,'#202f35','#584840','#da9767',.73,-.18);
    for(let a=-62;a<60;a+=.19){
      const x=X(a),y=ground(ledge,a)*(1-.32*rnd()),w=rnd()*13;
      const dx=11*sin(a*.28)+jitter(7),bottom=-rnd()*20;
      fill([[x,y],[x+w,y+5],[x+w*.5+dx,bottom],[x+dx-w*.53,-5]],rnd()<.55?'#140f1e57':'#bc876631');
    }
    for(const [a,b] of [[-54,-32],[-28,-15],[2,8],[12,39],[43,56]])grove(ledge,a,b,7,'#213e34','#3b623c');
    people(-204,18,x=>ground(ledge,x/16),5.6,86);
    wash(-60,62,66,10);
  }
  function tropical(){
    // The low ridge behind ‘Ehukai, broken by shallow saddles. The
    // plain is a narrow strip of houses and palms with the park left open.
    profile([[-95,0],[-84,1.2],[-74,2.1],[-63,2.45],[-56,3.2],[-46,3.4],[-35,6.6],[-27,7.35],[-23,7],[-10,7.4],[1,6.6],[8,7],[20,7.76],[31,7.9],[36,7.5],[49,6.8],[53,5.47],[58,3.6],[63,2.3],[72,1.56],[78,2.1],[86,1.87],[97,0]],
      .29,'#376054','#7d9b60','#bcc488',.65);
    const forest=profile([[-79,0],[-59,2],[-41,2.7],[-28,4.6],[-12,3.5],[-4,4.1],[10,3.7],[22,5.2],[34,4.7],[51,3.3],[60,1.2],[78,0]],.36,'#224d39','#5c7f44','#81af53');
    grove(forest,-53,45,8,'#29533a','#3c673b');
    const strip=profile([[-91,0],[-62,.9],[-37,1.67],[-20,2.35],[-11,2.1],[12,2.26],[29,2.11],[54,1.57],[74,1.14],[89,0]],.12,'#133d30','#5e6933','#dbce7c');
    grove(strip,-68,64,11,'#21482c','#54823b');
    for(let a=-67;a<65;){
      const w=(22+rnd()*37)*Math.cos(a*.016);
      if(a<-28||a>-12)cottage(X(a),-10-jitter(3),w,w*(.21+.47*rnd()),rnd()>.48?'#c1ac83':'#81918a',rnd()>.32?'#48575c':'#914b34');
      a+=w/16+.25+rnd()*2;
    }
    trees(strip,[[-64,24,3],[-45,25,2],[-35,34,4],[-27,37],[-22,44,2],[-13,47,2],[-6,34,2],[1,57],[6,39,4],[18,53,2],[25,41,2],[28,44],[39,31],[49,27,3],[65,19]]);
    for(const a of [-51,-4,11,37]){ // Tall narrow Norfolk/Cook pines.
      const h=40+36*rnd(),x=X(a);
      line(x,-19,x,-19-h,1.3,'#26392c');
      for(let j=0;j<18;j++){
        const y=-18-j*h/18,w=10*(1-j/18);
        fill([[x-w,y+1],[x,y-7],[x+w*.86,y-2],[x,y+1]],j%2?'#183730':'#2e4c38');
      }
    }
    beach(-94,90,16,'#e5c795','#fff1c3');
    people(-540,273,()=>-8,6,95);
    // Beach patrol stand at the opening in the trees.
    const x=X(-18);
    for(const d of [-1,1])line(x+d*6,-8,x+d*4,-20,1.4,'#736453');
    box(x-8,-29,16,10,'#e7dcc4');box(x-6,-28,12,5,'#26475a');box(x-10,-31,20,2,'#b0442d');
    wash(-72,54,31,3);
  }
  function tahiti(){
    // The pass looks through a notch in a series of buttresses. Keep
    // the distal sawteeth blue and the steep nearer spurs chiaroscuro.
    profile([[-107,0],[-94,1],[-83,4],[-64,7],[-55,10],[-49,9],[-39,13.7],[-34,12.8],[-31,14.5],[-25,13.1],[-21,12.64],[-18,13.3],[-12,10.2],[-6,13.4],[-3,15.83],[1,13],[4,10.2],[6.5,12.24],[9,8.9],[12,11.5],[14.5,11.6],[21,15.2],[24,14.2],[26,12.9],[29,13.2],[38,10.8],[45,10.29],[55,8.8],[69,6.1],[76,2.8],[94,1],[104,0]],
      .41,'#294957','#83a192','#bed282',.71,.36);
    profile([[-92,0],[-71,4.7],[-58,6],[-49,11.6],[-42,9.5],[-35,9.2],[-24,3.1],[-21,3.3],[-12,9.5],[-9,10.2],[-7,12.9],[-4,13.4],[0,10.6],[4,8.8],[5,7.4],[9,5.3],[15,3.53],[28,12.2],[31,13.6],[34,14],[40,13.5],[44,11.5],[57,8.8],[63,5.7],[71,4.2],[84,2],[94,0]],.46,'#113b40','#46795a','#abee6c',.98,-.27);
    const spur=profile([[-83,0],[-72,2.3],[-67,4.42],[-60,3.5],[-48,7.6],[-44,8.2],[-39,6.3],[-32,3.4],[-28,2.7],[-19,8.4],[-12,10],[-9,11.5],[-6,11.84],[-4,9.86],[1,7.15],[8,4.6],[15,3.1],[23,5.9],[32,10.2],[36,11.63],[41,9.6],[46,6.6],[57,3.6],[59,4.1],[70,2],[83,0]],.34,'#14382f','#347042','#b6e259',1,.51);
    for(const a of [-44,-9,36]){
      const x=X(a),top=ground(spur,a);
      for(let i=0;i<23;i++){
        const end=x+(i-13)*14+jitter(26);
        const d=end-x;
        fill([[x+jitter(7),top+12+rnd()*45],[x+d*.4+jitter(12),top*.67],[x+d*.78+jitter(13),top*.2],[end,-4],[end-27,-7],[x+d*.67+jitter(21),top*.28],[x+d*.39+jitter(14),top*.53]],i%4?'#0e253427':'#b5e15f23');
      }
    }
    const coast=profile([[-70,0],[-56,.55],[-41,.38],[-30,1.38],[-12,.83],[1,.72],[19,.56],[33,1.17],[45,1.2],[72,0]],.25,'#113e2f','#3d6438','#acda73');
    grove(coast,-60,58,5,'#22452b','#567d33');
    for(let i=0;i<49;i++){
      const a=-50+rnd()*98;
      if(a<-20||a>3)building(X(a),-3,4+10*rnd(),4+rnd()*4,'#d3c4a7',i%2?'#b7623f':'#8e9d9b');
    }
    trees(coast,[[-49,13,4],[-39,16,3],[-33,18,7],[-26,21,4],[-17,17,3],[5,15,2],[15,19,5],[29,18,5],[37,16,5],[48,13,2]]);
    beach(-72,75,4,'#4eaba1','#c2e9df');
    // Raised judging platform by the pass with open decks and slender piles.
    const x=X(24);
    for(const d of [-19,-10,5,19])line(x+d,0,x+d,-38,1.65,'#ced0c3');
    for(let i=0;i<3;i++){
      const y=-8-10*i;
      box(x-21,y-9,41,8,'#324648cb');
      box(x-21,y,43,2,'#dfddd1');
      line(x-21,y-3,x+22,y-3,.84,'#e0ded6');
      for(let j=-19;j<21;j+=6)line(x+j,y,x+j,y-8,.82,'#e3ded7');
    }
    fill([[x-24,-37],[x-14,-42],[x+17,-42],[x+24,-37]],'#785646');
    wash(-68,66,13,3);
  }
  function portugal(){
    // Looking east from Praia do Norte the sand and pines recede to
    // the left, the Sítio promontory extends out on the right.
    profile([[-92,0],[-71,.7],[-42,1.3],[-24,2.2],[-12,2.67],[8,3],[16,4.4],[27,6.2],[33,6],[46,4.2],[57,2.1],[84,1.39],[109,0]],
      .16,'#76818e','#c7bcb0','#ffdeb9',.38);
    const dunes=profile([[-92,0],[-50,.8],[-28,1.36],[0,1.53],[12,2],[23,2.8],[36,3.5],[50,.61],[63,0]],.21,'#726c4e','#c4aa87','#fce29e');
    grove(dunes,-58,23,7,'#444a39','#596037');
    beach(-87,31,9,'#d3ad7f','#f9edd0');
    for(let i=0;i<120;i++){
      const a=19+23*rnd(),y=Y(4.7-.142*Math.abs(a-31))+jitter(8);
      building(X(a),y,7+rnd()*16,8+rnd()*12,rnd()>.3?'#f6dfca':'#cda788','#9d4d2f');
    }
    const shelf=profile([[3,0],[12,1.3],[19,2.6],[24,3.6],[29,4.5],[33,4.8],[41,3.7],[46,3.6],[51,4.46],[55,5.05],[63,5.12],[65,4.7],[65,3.3],[64.4,2.4],[65.3,.74],[68,0]],
      .14,'#674439','#af7952','#f7b37a',.75);
    ctx.save();
    path([...shelf,[X(69),2],[X(2),2]]);ctx.clip();
    for(let i=0;i<190;i++){
      const x=X(15+rnd()*53),y=-88*rnd(),w=9+100*rnd();
      fill([[x-w,y+4],[x,y-2],[x+w*.68,y-4],[x,y+3],[x-w*.57,y+5]],i%3?'#38243646':'#f9c78570');
    }
    for(let i=0;i<54;i++){
      const x=X(23+rnd()*41),y=-77*rnd();
      fill([[x,y],[x+4,y-2],[x+9,y+35],[x+6,y+21]],'#261e2446');
    }
    ctx.restore();
    people(X(28),X(56),x=>ground(shelf,x/16),6.6,179);
    ctx.save();
    ctx.translate(X(61),-78);ctx.scale(.282,.29);ctx.translate(-2520,-510);
    // São Miguel Arcanjo. Low, angled ramparts and a short red light on
    // the seaward corner. Leave the parapet busy for a sense of scale.
    fill([[2105,514],[2070,433],[2183,404],[2458,414],[2657,454],[2631,544],[2472,558]],'#4e3f41');
    fill([[2483,471],[2657,454],[2631,544],[2472,558]],'#ad8267');
    fill([[2070,433],[2183,404],[2458,414],[2657,454],[2483,471]],'#d6b48c');
    line(2072,452,2482,489,9,'#382f37');line(2481,489,2651,473,8,'#d3aa7e');
    for(let i=0;i<6;i++){
      const x=2501+24*i,y=504-i*2;
      box(x,y,8,17,'#4a383d');box(x+8,y,3,18,'#b89573');
    }
    for(let i=0;i<17;i++)box(2071+i*24,426+i*2.2,15,15,'#746153');
    for(let i=0;i<8;i++)box(2482+i*22,463-i*2,15,14,'#bc9776');
    building(2213,432,189,32,'#eee1c9','#a74e36');
    const x=2520;
    fill([[x-27,452],[x-22,394],[x+23,394],[x+28,452]],'#9e3028');
    fill([[x+1,452],[x+3,394],[x+23,394],[x+28,452]],'#ec5034');
    box(x-35,387,70,10,'#822a25');box(x-22,357,44,30,'#402d35');
    for(let i=-1;i<=1;i++)box(x+i*12-5,359,10,23,i===-1?'#bd9290':'#ffedb8');
    fill([[x-29,357],[x-12,340],[x+12,340],[x+29,357]],'#b23325');
    box(x-2,322,4,23,'#6d4037');
    line(x-34,369,x+34,369,3,'#462e33');
    for(let i=-1;i<=1;i+=2)box(x+i*34,368,3,21,'#532f35');
    disk(x+4,371,24,'#fff5b639');disk(x+4,371,7,'#fffcda');
    people(2071,2473,u=>432+(u-2070)*.09,18,174);
    people(2545,2652,u=>461-(u-2545)*.1,18,46);
    ctx.restore();
    for(let i=0;i<33;i++)stack(X(39+31*rnd()),21+rnd()*54,6+rnd()*15,i%2?'#584343':'#6a4e42');
    stack(X(71),56,13,'#685451');
    wash(21,71,25,11);
  }
  function jetty(){
    // From the Wedge, the Balboa peninsula sweeps left. The west
    // jetty runs past the viewer on the right toward open sea.
    profile([[-97,0],[-66,1],[-48,1.3],[-24,2.6],[-12,1.7],[8,2.6],[24,2.3],[39,3],[49,4],[61,4.83],[67,4.12],[85,2.89],[105,1],[115,0]],
      .2,'#788492','#cebba4','#ffdfb2',.42);
    for(let j=0;j<210;j++){
      const x=X(11+82*rnd()),y=-5-(1-Math.abs(x-X(50))/750)*39*rnd();
      building(x,y,4+rnd()*14,4+rnd()*9,rnd()>.5?'#d2b79a':'#929393','#765850');
    }
    for(const [a,h] of [[28,55],[29,48],[31,57],[33,61],[35,55],[38,63]]){
      box(X(a),-h,14,h-29,'#66747c');box(X(a),-h,4,h-29,'#b1aba1');
    }
    const shore=profile([[-92,0],[-65,.82],[-56,1.13],[-20,2.2],[10,2.27],[18,1.95],[26,.98],[32,.61],[42,0]],.15,'#515843','#8f8858','#e8b85c');
    grove(shore,-50,21,12,'#455238','#727940');
    for(let a=-74;a<21;){
      const w=(67+62*rnd())*(.21+.79*Math.cos(.019*a));
      cottage(X(a),-12-18*Math.cos(a*.016),w,w*(.35+.35*rnd()),rnd()>.48?'#f1d7b1':'#b09b90',rnd()>.52?'#954b37':'#48515c');
      a+=w/16+.46+rnd();
    }
    trees(shore,[[-64,38],[-55,61],[-47,65,2],[-36,75],[-28,102],[-19,95,2],[-8,106],[3,95],[9,119,2],[16,92],[22,54]],'#3a483e','#ffbd75');
    grove(shore,-60,-4,10,'#384937','#70773c');
    grove(shore,2,22,10,'#344234','#6b7136');
    beach(-94,35,35,'#e7bb81','#ffdec1');
    people(-740,268,x=>-17+jitter(6),14,169);
    // Granite armor. Blocks get progressively smaller out along the arm.
    const base=profile([[11,0],[15,1.17],[33,2.59],[51,2.36],[73,1.8],[90,1.16],[109,.68],[115,.35],[118,0]],.25,'#263341','#445666','#e7ab69');
    for(let row=0;row<3;row++)for(let a=15;a<115;){
      const x=X(a),h=-ground(base,a),w=Math.max(5,h*(.44+.55*rnd()));
      const y=-h*(.86-.33*row+jitter(.14));
      fill([[x-w*.56,y+w*.44],[x-w*.45,y-w*.22],[x+w*.12,y-w*.41],[x+w*.56,y],[x+w*.27,y+w*.43]],rnd()>.47?'#313541':'#52575d');
      fill([[x-w*.45,y-w*.22],[x+w*.12,y-w*.41],[x+w*.35,y-w*.22],[x,y-w*.08]],rnd()>.65?'#927668':'#5e5858');
      a+=w*.046;
    }
    const pole=X(113);
    box(pole,-32,1.6,24,'#383d45');box(pole-4,-31,10,9,'#f3e3c8');box(pole-3,-30,8,7,'#1c7452');
    box(pole-1,-36,4,4,'#204638');
    wash(20,96,32,11);
  }
  function bluffs(swami){
    profile([[-99,0],[-74,1.42],[-39,3.12],[-14,3.79],[12,4.3],[48,3.1],[74,2.25],[81,2.67],[93,1.8],[103,.62],[110,0]],
      .21,'#887c7e','#bb9f8d','#e8c999',.38);
    const cliff=profile(swami?
      [[-91,0],[-75,1.49],[-60,3.25],[-39,4.55],[-30,4.64],[-20,4.9],[-13,4.84],[-3,4.73],[1,4.17],[3,3.39],[7,3.72],[11,4.41],[22,4.29],[33,3.9],[47,3.52],[63,2.51],[76,1.52],[88,.6],[97,0]]:
      [[-93,0],[-80,2.32],[-71,4.44],[-57,7.35],[-51,8.73],[-47,9.49],[-44,8.4],[-39,10.4],[-35,11.5],[-30,11.83],[-23,13.1],[-17,12.6],[-13,10.54],[-9,12.72],[4,13.24],[10,12.84],[15,11.6],[19,8.23],[22,8.64],[23,9.83],[29,11.3],[37,10.85],[44,9.2],[49,8.34],[55,8.42],[63,6.81],[69,4.46],[84,1.11],[90,0]],
      swami?.13:.21,swami?'#875239':'#9a7157','#dbb481','#efc692',.76);
    ctx.save();path([...cliff,[X(98),4],[X(-93),4]]);ctx.clip();
    // Perspective-thinned bands rather than stripes running to the horizon.
    for(let j=0;j<14;j++){
      const y=(swami?6:16)*j+jitter(4);
      const layer=[];
      for(let a=-90;a<=90;a+=2)layer.push([X(a),-y*Math.cos(a*.017)+jitter(2)+3*sin(a*.14+j)]);
      const h=swami?2:4+rnd()*9;
      fill([...layer,...layer.reverse().map(([x,z])=>[x,z+h*Math.cos(x*.0011)])],j%2?'#ffe0a134':'#6a443724');
    }
    for(let a=-74;a<77;a+=.42+1.3*rnd()){
      const x=X(a),y=ground(cliff,a)+4,w=(.04+.16*rnd())*(-y);
      const foot=x-y*(jitter(.26)+.29*sin(.115*a));
      const length=-y*(.6+rnd()*.4),start=y*.91+rnd()*11;
      const bank=foot-x;
      const aSide=[],bSide=[],line=[];
      for(let i=0;i<=12;i++){
        const t=i/12,at=x+bank*(t*.5+t*t*.5)+jitter(w*.21),h=start+t*length;
        const size=w*(.05+t*.55)*(1+jitter(.66));
        aSide.push([at-size*1.5,h]);bSide.push([at+size*1.36,h]);line.push([at,h]);
      }
      fill([...aSide,...line.slice().reverse()],'#38233143');
      fill([...bSide,...line.reverse()],'#ffeab340');
    }
    ctx.restore();
    if(swami){
      grove(cliff,-54,47,8,'#344731','#59653b');
      for(const a of [-49,-44,-40,-32,-29,22,27,34,38,47,51]){
        const x=X(a);
        cottage(x,ground(cliff,a)+6,29+rnd()*23,15+rnd()*12,'#e2d2bc',a>0?'#856150':'#c6b39d');
      }
      for(const [a,h] of [[-44,31],[-32,49],[-26,62],[-16,54],[-13,57],[-11,60],[-7,47],[-4,61],[-2,59],[.1,40],[6,39],[9,49],[12,52],[13,46],[14,51],[18,38],[19,44],[29,42],[40,26],[54,21]]){
        const x=X(a),y=ground(cliff,a)+7;
        line(x,y,x+.04*h,y-h,Math.max(2,h*.066),'#664937');
        for(let i=0;i<21;i++)disk(x+jitter(3),y-h*(.48+.54*rnd()),1+3*rnd(),'#6e5536');
        for(let i=0;i<31;i++){
          const th=i*2.4,r=h*(.13+.15*rnd());
          const sx=x+.04*h,sy=y-h;
          fill([[sx,sy],[sx+Math.cos(th-.29)*r,sy+sin(th-.29)*r+5],[sx+Math.cos(th)*r,sy+sin(th)*r],[sx+Math.cos(th+.13)*r,sy+sin(th+.13)*r+4]],i%4?'#2c472e':'#787634');
        }
      }
      beach(-91,92,9,'#c99667','#fff1be');
      const steps=[[-21,-75],[-9,-75],[19,-52],[25,-52],[50,-34],[57,-34],[28,-9]];
      for(let j=1;j<steps.length;j++){
        const [a,b]=steps[j-1],[x,y]=steps[j];
        line(x,y,x,-9,2.8,'#766348');
        for(let u=0;u<1;u+=.25)line(mix(a,x,u),mix(b,y,u)-5,mix(a,x,u),mix(b,y,u)+1,.92,'#634737');
        line(a,b,x,y,3.4,'#64432e');line(a,b-5,x,y-5,1.3,'#ebc999');
      }
      box(49,-34,20,17,'#dbc5a0');box(49,-33,19,7,'#496265');
      fill([[44,-34],[59,-41],[74,-34]],'#265448');
      people(-92,168,()=>-8,6,24);
      for(let j=0;j<34;j++)stack(jitter(340),7+24*rnd(),1+4*rnd(),'#665855');
    }else{
      // Torrey Pines lift line and the round, glass-fronted beach house
      // south of the access road. Most of the high cliff is bare.
      grove(cliff,-43,-32,5,'#544c38','#746332');
      grove(cliff,6,16,7,'#423f2e','#5e6335');
      grove(cliff,25,51,7,'#464933','#656b3b');
      glider(X(-39),-221,.39,'#d34726');glider(X(-26),-276,.51,'#e2962b');
      glider(X(-12),-245,.34,'#296486');
      for(const a of [5,7,27,33,48])building(X(a),ground(cliff,a),28+rnd()*24,10,'#dbceaf','#97806c');
      beach(-90,96,9,'#dab486','#ffecd5');
      // Diagonal service road in the canyon.
      const track=[[X(20),-128],[X(18),-107],[X(18),-80],[X(16),-62],[X(17),-43],[X(13),-17],[X(11),-13]];
      path(track);ctx.strokeStyle='#936d57';ctx.lineWidth=4;ctx.stroke();
      const x=X(47);
      box(x-26,-23,53,18,'#978776');box(x-5,-33,10,14,'#ccb59a');
      box(x-17,-40,34,12,'#69392c');
      for(let i=-3;i<=3;i++)box(x+i*4.6-1.9,-39,3.5,9,'#364655');
      box(x-18,-41,36,2,'#dac4a5');box(x-17,-29,34,2,'#b6ac96');
      people(-620,764,()=>-8,4.1,34);
    }
    wash(-72,67,47,3.6);
  }

  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  const id=activeBreak().id;
  ctx.save();
  ctx.translate(2048,768*(1-.011/.37));
  ctx.scale(1,768/(917*.37));
  ({jaws:peahi,nazare:portugal,mavericks:north,wedge:jetty,pipeline:tropical,
    blacks:()=>bluffs(false),swamis:()=>bluffs(true),teahupoo:tahiti})[id]?.();
  if(!activeBreak().open)finish(id);
  ctx.restore();
}
