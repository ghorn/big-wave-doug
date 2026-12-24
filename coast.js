// Original stylized panoramas, painted only when the break changes.
import {activeBreak} from './breaks.js';
export function paintCoast(ctx) {
  let seed = 384733;
  const rnd = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const jitter = r => r * (rnd() * 2 - 1);
  const clamp = v => Math.max(0, Math.min(1, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const sea = 738;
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
    const shape = peaks.concat([[end,770],[keys[0][0],770]]);
    const top = Math.min(...keys.map(p => p[1]));
    ctx.save();
    fill(shape, gradient(0,top,0,sea,[[0,shadow],[.43,shadow],[1,mist]]));

    // Fluted gullies. Convex ridgelines project towards the shore, and their
    // west-facing sides catch a sliver of late sunlight through the sea haze.
    const feet = peaks.map(([x,y]) => {
      const sway = drift + .11*Math.sin(x/135) + .047*Math.sin(x/45) + .025*Math.cos(x/17);
      return [x + sway*(sea-y), sea+jitter(21)];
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
    fill(shape,gradient(0,0,end,0,[[0,'rgba(253,171,126,0)'],[.52,'rgba(253,171,126,0)'],[1,'rgba(255,186,148,.31)']]));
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
      for (let j=1;j<32;j++) {
        const t = j/32, p = onFrond(t);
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
    const rock=[...top,[x+.53*w,770],[x-.57*w,770]];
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
  // The camera looks along the beach. Larger x runs toward the
  // vanishing point of the shore. These are distant silhouettes.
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
    const side=w*.36;
    box(x,y-h,w,h,c);
    box(x,y-h,side,h,'#18263465');
    const pane=w*.097;
    for(let j=0;j<2;j++)for(let i=0;i<5;i++){
      const l=x+w*(i+.43)/5,b=y-h*(j*.42+.41);
      box(l,b,pane,h*.28,rnd()<.17?'#ffe2a3':'#263842ac');
    }
    box(x+w*.34,y-h*.53,w*.68,h*.048,'#ffe0bb');
    box(x+w*.34,y-h*.48,w*.68,h*.063,'#031f3d68');
    box(x,y-h,w,h*.1,'#151d2b68');
    fill([[x-w*.07,y-h],[x+side*.72,y-h-w*.17],[x+w*.78,y-h-w*.17],[x+w*1.07,y-h]],roof);
    fill([[x+side*.72,y-h-w*.17],[x+side*1.42,y-h],[x+w*1.07,y-h],[x+w*.78,y-h-w*.17]],'#fbe7cc3c');
  }
  function shoreSpray(x,w,h){
    for(let i=0;i<32;i++){
      const u=jitter(1),l=x+u*w,y=sea+2-rnd()*h*(1-u*u);
      fill([[l-w*.25,sea+6],[l,y],[l+w*.08,y+2],[l+w*.23,sea+6]],'#fffdf736');
    }
  }
  function portugal(){
    land([[0,398],[890,343],[1430,445],[2260,600],[2890,672],[3360,741]],
      .48,'#737788','#b7b7ae','#ffe5c1',.27,.09);
    const town=land([[0,306],[260,336],[620,385],[942,393],[1330,438],[1560,446],[1960,526],[2470,699],[2620,741]],
      .22,'#514e4e','#6b7982','#ffcca6',.44,.07);
    for(const [x,y] of town)if(x<1950&&rnd()<.33)
      building(x,y+6+rnd()*38,14+rnd()*26,16+rnd()*27,rnd()<.64?'#e9cfad':'#b29a8a','#92453b');

    // A high, undercut headland with sloping sediment beds.
    const ledge=land([[0,464],[920,483],[1570,530],[1770,535],[2130,498],[2580,492],[2687,531],
       [2698,612],[2678,629],[2721,681],[2820,735]],
      .24,'#684f45','#9d8771','#efba7b',.62,.08);
    ctx.save();
    path([...ledge,[2820,770],[0,770]]);ctx.clip();
    for(let i=0;i<104;i++){
      const x=2290+jitter(960),y=484+rnd()*273,w=48+rnd()*401;
      fill([[x-w,y+11],[x,y-2],[x+w*.62,y-11],[x+w*.37,y+jitter(5)],[x-w*.48,y+11]],
        i%3?'#3e313c3b':'#ffd7a65f');
    }
    for(let i=0;i<74;i++){
      const x=1770+rnd()*960,y=490+rnd()*136,d=24+144*rnd();
      fill([[x,y],[x+10,y+11],[x+13,y+d*.53],[x+39,y+d],[x,y+d*.67]],'#211f3348');
      line(x-4,y,x+4,y+d*.55,2+rnd()*5,'#ffdfaf32');
    }
    // Shadow behind the projecting masonry.
    fill([[2022,489],[2610,504],[2504,572],[2352,591],[2077,562],[2128,572]],'#271e2e83');
    ctx.restore();
    people(1420,2120,x=>539-Math.max(0,x-1770)*.095,17,170);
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
    for(let i=0;i<34;i++)stack(1810+rnd()*881,72+rnd()*178,18+rnd()*60,rnd()<.38?'#68564d':'#4b4144');
    stack(2811,196,65,'#564c50');stack(2899,131,43,'#686366');stack(3054,126,24,'#837777');
    for(let i=0;i<16;i++)shoreSpray(2150+rnd()*915,45+rnd()*100,10+rnd()*23);
  }
  function north(){
    land([[0,304],[760,336],[1340,463],[1620,419],[2120,474],[2570,523],[3080,616],[3500,710],[3860,744]],
      .36,'#798593','#b8c7d0','#e1ccc1',.17,.08);
    land([[0,415],[750,438],[1460,501],[1870,574],[2250,550],[2700,644],[3060,687],[3350,738]],
      .3,'#586879','#91a3af','#e2c79d',.39,.04);
    // Pillar Point. A low shelf below a windswept grassy bluff.
    const hill=land([[0,433],[620,445],[1180,541],[1770,500],[2150,504],[2505,509],[2615,535],
      [2624,567],[2546,602],[2622,701],[2740,740]],.21,'#665f56','#807c77','#dfb488',.82,-.06);
    for(const [x,y] of hill){
      if(x<2540)disk(x,y,3+rnd()*4,'#67684e');
      if(x>1680||rnd()>.067)continue;
      const h=34+rnd()*66;
      line(x,y+4,x-14,y-h,7,'#243e46');
      for(let j=0;j<8;j++)disk(x+jitter(.49*h)-.26*h,y-h+jitter(.13*h),h*(.12+.14*rnd()),'#253a3f');
    }
    for(let i=0;i<74;i++){
      const x=1660+rnd()*883,y=540+rnd()*110;
      fill([[x,y],[x-4,y-24],[x+23,y+57],[x+11,sea],[x-6,y+55]],i%4?'#222b373c':'#e7c6944b');
    }
    for(const [x,w] of [[1840,91],[1953,115],[2117,144],[2265,32],[2299,68]]){
      box(x,481,w,27,'#a1afb5');box(x,477,w,5,'#596c79');box(x,483,w*.3,22,'#596068');
    }
    // The white radio dome is the identifying silhouette above the cliff.
    const glow=ctx.createRadialGradient(2213,398,4,2187,423,67);
    glow.addColorStop(0,'#f2efe3');glow.addColorStop(.66,'#d8dfe0');glow.addColorStop(1,'#8696a8');
    disk(2187,423,66,glow);box(2145,475,85,7,'#6d7d89');
    for(const x of [1915,1973,2021,2307]){
      const y=409+jitter(21);
      line(x,480,x,y,4,'#4e6370');line(x-7,y+16,x+7,y+16,3,'#556575');
    }
    ctx.save();
    ctx.globalCompositeOperation='source-atop';
    for(let i=0;i<12;i++){
      const x=rnd()*3080,y=498+rnd()*201,w=420+rnd()*1350;
      fill([[x-w,y+8],[x-.35*w,y-22],[x+.5*w,y+1],[x+w,y+6],[x-.1*w,y+16]],'#d0dee625');
    }
    const fog=gradient(0,508,0,sea,[[0,'#c5d1d700'],[.77,'#bacad750'],[1,'#bdc8d86f']]);
    box(0,508,4096,230,fog);
    ctx.restore();
    for(const [x,w,h,c] of [[1685,253,84,'#415362'],[2310,247,70,'#334959'],[2394,149,108,'#324455'],
      [2641,135,36,'#47555c'],[2780,304,83,'#304350'],[2893,177,48,'#435564'],[3112,156,51,'#536574'],[3349,129,27,'#687988']]){
      stack(x,w,h,c);shoreSpray(x-.24*w,w*.52,16+h*.27);
    }
  }
  function jetty(){
    land([[0,438],[1230,494],[1600,536],[2060,543],[2310,611],[2670,607],[3120,690],[3590,743]],
      .36,'#788498','#e5bc9e','#ffdbaf',.35,.04);
    // Hazy headland across the harbor. Keep the foreground low and flat.
    for(let i=0;i<189;i++){
      const x=rnd()*2930,y=575+x*.038+rnd()*27;
      building(x,y,16+rnd()*30,18+rnd()*28,rnd()<.5?'#cbb099':'#a0928b','#815356');
    }
    for(let x=0;x<3000;){
      const w=(105+rnd()*96)*(1-.00021*x);
      cottage(x,682,w,w*(.58+rnd()*.38),rnd()<.5?'#f8dbbe':'#d6ad94',rnd()<.4?'#a45642':'#535061');
      x+=w+9+rnd()*23;
    }
    for(const [x,h] of [[250,338],[840,227],[1420,282],[1690,265],[1762,301],[1970,192],
      [2250,208],[2296,171],[2440,239],[2685,173],[2892,124]]){
      palm(x,686,h,jitter(.12),'#383e46','#ffc388');
    }
    fill([[0,650],[1720,661],[2700,678],[3240,705],[3460,743],[0,751]],'#eabe84');
    fill([[0,709],[2440,709],[3360,731],[3460,746],[0,752]],'#ffe0aa');
    for(let i=0;i<119;i++){
      const x=rnd()*3200,y=704+jitter(17);
      fill([[x,y],[x+79,y+4],[x+9,y+5]],'#aa6c524d');
    }
    people(1040,2770,()=>714,31,220);
    people(2780,3250,()=>721,18,60);
    // The West Jetty is a low arm of boulders with a green light on a
    // steel pole. The rocks are large next to the people on the sand.
    const pole=2170;
    box(pole-6,537,12,169,'#343544');
    box(pole+3,537,4,153,'#d7a783');
    box(pole-25,568,50,50,'#eee3bf');
    box(pole-21,572,42,42,'#147353');
    box(pole-20,547,40,7,'#343544');
    box(pole-9,523,18,24,'#214d45');
    disk(pole,532,19,'#9effad36');disk(pole,531,7,'#bdffb4');
    fill([[0,642],[1890,671],[2240,685],[2420,750],[0,761]],'#293142');
    for(let i=0;i<205;i++){
      const x=rnd()*2290,y=644+.023*x+rnd()*63,w=42+rnd()*59;
      fill([[x-w*.58,y+27],[x-w*.47,y-14],[x+w*.18,y-27],[x+w*.55,y+4],[x+w*.29,y+29]],
        i%3?'#273440':'#49505b');
      fill([[x-w*.47,y-14],[x+w*.18,y-27],[x+w*.43,y-6],[x+w*.04,y-14]],i%3?'#996c53':'#c6916e');
      fill([[x+w*.18,y-27],[x+w*.55,y+4],[x+w*.29,y+29]],'#ffd9975e');
    }
    for(let i=0;i<10;i++)shoreSpray(1660+rnd()*700,56+rnd()*90,13+rnd()*31);
  }
  function peahi(){
    land([[0,330],[740,238],[1300,342],[1820,370],[2360,478],[3390,643],[3840,740]],.73,'#415674','#8ca89c','#ffdf92',.4,.12);
    const rim=land([[0,493],[990,424],[1750,464],[2000,599],[2170,533],[3110,590],[3260,722],[3920,740]],.29,'#273842','#675950','#ffc476',.5,.16);
    for(const [x,y] of rim){
      const h=1-x/4100;
      disk(x,y,h*(14+27*rnd()),rnd()<.16?'#6e9650':'#265548');
      if(rnd()<.02)palm(x,y,118*h,.42,'#1c4d37','#9db247');
    }
    people(1360,1640,x=>433+.05*(x-1360),21,24);
    for(let j=0;j<28;j++)shoreSpray(rnd()*3230,75+rnd()*74,8+rnd()*12);
  }
  function tropical(){
    land([[0,241],[730,118],[1390,272],[1650,188],[1890,276],[2130,266],[2490,442],[2680,415],
      [3090,630],[3260,613],[3710,741]],.67,'#507c7c','#a4cabb','#fff4a2',.37,.19);
    land([[0,280],[650,367],[1000,236],[1400,322],[1800,497],[2040,368],[2382,535],[2710,498],[3210,739]],
      .91,'#215b53','#74a489','#e2da7f',.73,.22);
    const top=land([[0,502],[345,463],[985,560],[1420,574],[1810,554],[2340,596],[2540,581],[2910,639],[3310,741]],
      .39,'#173f3d','#246250','#e2c574',.4,.06);
    // Dense ironwood and palm canopy. Small roofs peek out above ʻEhukai Beach.
    for(const [x,y] of top){
      const h=1-x/3590;
      if(rnd()<.036)palm(x,y+31,(152+131*rnd())*h,jitter(.42),'#184237','#e1ca7a');
      disk(x,y,9+38*h*rnd(),'#154736');
      disk(x+14,y+6,9+31*h*rnd(),rnd()<.27?'#648349':'#296044');
    }
    for(const [x,w] of [[80,165],[1110,177],[1720,122],[1970,137],[2120,151],[2610,134],[2860,83],[3030,71]])
      cottage(x,687,w,w*.52,rnd()<.5?'#d8c5a3':'#c0987b',rnd()<.5?'#b55334':'#5e6a64');
    for(let i=0;i<530;i++){
      const x=rnd()*3120,y=683+jitter(14),r=10+29*rnd();
      disk(x,y,r,'#153f36');disk(x+9,y-12,r*.66,rnd()<.19?'#7d9449':'#31603f');
    }
    for(const [x,h,l] of [[840,330,.45],[1430,375,.24],[1560,341,.29],[1740,208,.52],[1900,305,.38],
      [2080,259,.34],[2220,191,.28],[2280,310,.16],[2380,265,.29],[2590,191,.23],[2760,212,.26],
      [2850,168,.16],[3010,183,.12],[3060,126,.31]])palm(x,697,h,l,'#113d33','#e5d27d');
    fill([[0,672],[1590,679],[2290,680],[2920,691],[3260,714],[3430,742],[0,762]],'#edc288');
    fill([[0,710],[2610,707],[3300,725],[3410,744],[0,751]],'#ffe1a3');
    // The beach stands high and close behind the inside shorebreak.
    people(1470,2580,()=>712,29,123);
    people(2610,3260,()=>720,20,77);
    for(let i=0;i<9;i++)shoreSpray(1630+rnd()*1560,114+rnd()*59,11+rnd()*11);
  }
  function tahiti(){
    // The volcanic spine of Tahiti Iti stands behind successive dark
    // foothills. Leave a break in the skyline over the river valley.
    land([[0,258],[360,140],[615,310],[971,142],[1120,203],[1444,76],[1550,192],[1806,255],
      [2110,105],[2180,153],[2392,231],[2703,186],[2870,320],[3010,327],[3270,535],[3740,740]],
      .79,'#526e83','#8ab6b8','#ffe29a',.42,.13);
    land([[0,375],[181,340],[365,425],[590,331],[702,266],[930,362],[1280,285],[1440,135],[1520,286],
      [1776,371],[1970,165],[2050,212],[2096,119],[2220,208],[2355,390],[2580,282],[2780,347],[2950,519],[3560,743]],
      .65,'#26576a','#5c9b98','#c4d881',.72,.18);
    land([[0,196],[183,127],[354,318],[712,413],[910,264],[1025,349],[1120,327],[1240,464],
      [1470,385],[1755,499],[2060,316],[2118,365],[2225,289],[2410,377],[2530,498],[2630,464],
      [2790,573],[2910,563],[3210,737]],.68,'#164449','#538978','#d0e48b',.81,.23);
    const forest=land([[0,298],[230,407],[555,452],[718,385],[889,458],[1250,505],[1370,487],[1500,545],
      [1710,576],[1870,542],[2100,501],[2280,420],[2510,537],[2680,592],[3170,734]],
      .65,'#0f343e','#216853','#ace878',.58,.23);
    for(const [x,y] of forest){
      const r=(10+rnd()*29)*(1-.85*x/3300);
      disk(x,y,r,'#163e3c');
      disk(x+r*.43,y+r*.4,r*.74,'#3d764b');
    }
    for(let i=0;i<840;i++){
      const x=rnd()*3110,r=(9+rnd()*39)*(1-.62*x/3300),y=690+jitter(17);
      disk(x,y,r,'#0f4036');disk(x+.75*r,y-.25*r,r*.68,rnd()<.28?'#619144':'#286137');
      if(rnd()<.075)palm(x,706,r*(2.4+rnd()*1.7),jitter(.36),'#0e4136','#d9db73');
    }
    for(const x of [650,1040,1390,1540,1800,1940,2250,2420,2640,2780,2880]){
      const w=(91+rnd()*42)*(1-.58*x/3210);
      cottage(x,713,w,.49*w,'#d5c4ac',rnd()<.55?'#b4573d':'#6c8991');
    }
    fill([[0,679],[600,706],[1810,714],[2250,701],[2990,712],[3160,735],[0,754]],'#1a4c3b');
    fill([[0,724],[810,720],[2310,727],[3030,720],[3390,738],[0,749]],'#73bba2');
    for(let i=0;i<24;i++)shoreSpray(980+rnd()*2110,30+rnd()*130,3+rnd()*9);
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
  function bluffs(swami){
    // Contrasting stretches of San Diego sandstone. Deep runnels at
    // Torrey Pines give way to lower, palm-lined bluffs in Encinitas.
    land([[0,406],[770,287],[1160,403],[1540,366],[2040,553],[2720,528],[2880,622],[3130,600],[3800,740]],
      .58,'#897985','#c9988a','#fbd7b6',.42,.09);
    const high=swami?
      [[0,462],[640,473],[1020,505],[1470,485],[1830,523],[2330,530],[2490,595],[2800,615],[3230,727]]:
      [[0,142],[470,142],[605,239],[687,217],[1180,231],[1320,328],[1520,271],[1730,281],
      [1870,332],[2010,325],[2250,355],[2420,425],[2660,427],[2728,479],[2780,469],[3130,573],[3470,740]];
    const top=land(high,swami?.22:.34,'#8d5a4e','#dcab83','#ffdc83',.64,.1);
    const profile=top.concat([[3510,713],[0,713]]);
    ctx.save();path(profile);ctx.clip();
    for(let j=0;j<12;j++){
      const y=150+50*j+jitter(8);
      const tint=['#ffe3ab80','#c964393d','#ffe0948c','#62374563','#ffd99360'][j%5];
      fill(ridge([[0,y],[1090,y+9],[1840,y+42],[3490,y+87]],.16).concat([[3490,y+98],[1980,y+66],[0,y+27]]),tint);
    }
    for(let i=0;i<top.length;i+=2+Math.floor(7*rnd())){
      const [x,y]=top[i],w=(.25+rnd())*(713-y)*.19;
      const foot=x+(.46+.3*sin(x/167)+jitter(.11))*(713-y);
      fill([[x,y],[x+w*.26,y+13],[foot,714],[foot-w*1.6,714],[foot-w*1.9,691]],'#40293c51');
      fill([[x,y+11],[x+w*.4,y+12],[foot+w*.73,708],[foot,714]],'#ffecb348');
    }
    ctx.restore();
    for(const [x,y] of top){
      const h=(swami?16:6)*(1-x/3490)*(rnd()+.35);
      disk(x,y,h,swami?'#2a4c39':'#6d5040');
      if(swami&&rnd()<.029)palm(x,y,h*14,jitter(.37),'#20433b','#dca24d');
    }
    if(swami){
      for(const [x,y] of [[90,472],[650,473],[1080,501],[1640,506],[1920,513],[2110,530]])
        cottage(x,y,111,76,'#e6d5aa','#9f5035');
      for(const [x,h] of [[370,274],[498,253],[805,187],[1020,211],[1390,182],[1520,239],[1700,267],
        [2060,184],[2330,188],[2490,222],[2610,177],[2820,140]])
        palm(x,499+Math.max(0,x-1650)*.085,h,jitter(.23),'#153f3b','#dfb061');
      const steps=[[2380,538],[2200,602],[2132,602],[1970,666],[1905,666],[1838,706]];
      for(let i=1;i<steps.length;i++){
        const [a,b]=steps[i-1],[x,y]=steps[i];
        for(let u=0;u<1;u+=.23)line(mix(a,x,u),mix(b,y,u)-17,mix(a,x,u),mix(b,y,u)+42,4,'#594435');
        line(a,b,x,y,9,'#654638');line(a,b-16,x,y-16,4,'#f1d1a6');
      }
      people(2240,2370,()=>525,23,12);
    }else{
      glider(2250,192,1.12,'#ca2c2f');glider(2585,296,.74,'#264768');
      glider(1040,115,.82,'#ffc135');
    }
    fill([[0,676],[1640,697],[2340,712],[2810,709],[3460,735],[0,764]],'#d39463');
    fill([[0,717],[1270,714],[2230,719],[3150,721],[3380,733],[0,750]],'#fcdda1');
    people(1230,2710,x=>701+.007*x,swami?23:13,swami?90:35);
    for(let j=0;j<22;j++)shoreSpray(500+rnd()*2360,78+rnd()*97,7+rnd()*11);
    if(swami)for(const x of [680,760,1320,1860,2390,2610,2840])stack(x,54+rnd()*103,9+rnd()*18,'#574752');
  }

  ctx.clearRect(0,0,4096,768);
  const id=activeBreak().id;
  ctx.save();
  if(id==='nazare')ctx.scale(1.115,1);
  ({jaws:peahi,crissy:north,third:north,hookipa:tropical,nazare:portugal,mavericks:north,wedge:jetty,pipeline:tropical,
    blacks:()=>bluffs(false),swamis:()=>bluffs(true),teahupoo:tahiti})[id]();
  // Join the distant shoreline to the finite wave mesh. The bottom
  // row of this texture is clamped, so fade the rock silhouettes out.
  const far={jaws:'#567f82',crissy:'#738c9f',third:'#738c9f',hookipa:'#6d9989',nazare:'#a09389',mavericks:'#738c9f',wedge:'#ae9591',pipeline:'#6d9989',teahupoo:'#588d88',
    blacks:'#a99381',swamis:'#ae987f'}[id];
  ctx.fillStyle=gradient(0,sea,0,764,[[0,far+'a8'],[1,far]]);
  ctx.fillRect(0,sea,4096,32);
  for(let i=0;i<680;i++){
    const x=rnd()*3980,y=sea+3+rnd()*18;
    fill([[x,y],[x+24,y-2],[x+168,y+2]],rnd()>.4?'#ffffff35':'#44576827');
  }
  for(let i=0;i<158;i++){
    const x=rnd()*3340,y=sea+jitter(4),w=16+64*rnd();
    fill([[x-w,y+3],[x-.13*w,y-2],[x+.66*w,y+2],[x+w,y+5]],'#f5faff87');
  }
  ctx.restore();
}
