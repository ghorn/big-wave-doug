// Only the live director spends extra wall time. A fixed step still has
// the same duration, input, force samples and replay index.
import {bailMark} from './bail-mark.js';
import {smooth} from './math.js';

export function verdictText(cause){
  if(cause==='bail')return 'Bailed';
  if(cause==='impact')return 'Slammed';
  if(cause==='closeout'||cause==='lip')return 'Crushed';
  return 'Wiped out';
}

export function endingBeat(reduced=false){
  let started=-1,elapsed=-1;
  return {
    observe(age,wet,hit,vertical,immersed){
      // Let the first impact and bounce play out. Without a bed strike
      // wait through a long immersion and the end of the downward leg.
      if(started<0){
        if(!immersed||wet<.55||vertical<-.45)return;
        if(hit?age-hit<.78:wet<3.06)return;
        started=age;
      }
      elapsed=age-started;
    },
    get age(){return elapsed},
    get strength(){
      return elapsed<0||elapsed>=1.18?0:smooth(elapsed/.14)*smooth((1.18-elapsed)/.34);
    },
    get rate(){
      return reduced||elapsed<0||elapsed>=1?1:1-.57*smooth(elapsed/.13)*smooth((1-elapsed)/.22);
    }
  };
}

// Hand-lettered condensed capitals, slanted as a single mark so the
// spacing and silhouette stay the same across browsers and font sets.
const letters={
  A:[68,'M0 100 17 0H51L68 100H43L41 81H26L24 100ZM28 62H39L34 20Z'],
  B:[62,'M2 0H33Q60 0 60 24Q60 43 48 47Q62 51 62 71Q62 100 34 100H2ZM26 19V39H30Q37 39 37 29Q37 19 30 19ZM26 58V81H30Q38 81 38 69Q38 58 30 58Z'],
  C:[63,'M62 39H37V28Q37 18 32 18Q26 18 26 28V72Q26 82 32 82Q38 82 38 72V59H62V68Q62 102 31 102Q1 102 1 68V32Q1 -2 32 -2Q62 -2 62 30Z'],
  D:[64,'M2 0H31Q63 0 63 34V66Q63 100 31 100H2ZM27 20V80H31Q38 80 38 68V32Q38 20 31 20Z'],
  E:[54,'M2 0H53V21H27V38H49V59H27V79H54V100H2Z'],
  H:[65,'M2 0H27V37H38V0H63V100H38V60H27V100H2Z'],
  I:[29,'M2 0H27V100H2Z'],
  L:[51,'M2 0H27V78H51V100H2Z'],
  M:[86,'M2 100V0H34L43 50L52 0H84V100H62L63 42L53 100H33L23 42L24 100Z'],
  O:[66,'M1 32Q1 -2 33 -2Q65 -2 65 32V68Q65 102 33 102Q1 102 1 68ZM26 71Q26 82 33 82Q40 82 40 71V29Q40 18 33 18Q26 18 26 29Z'],
  P:[62,'M2 0H32Q62 0 62 31Q62 64 32 64H27V100H2ZM27 20V44H30Q38 44 38 32Q38 20 30 20Z'],
  R:[66,'M2 0H33Q62 0 62 30Q62 48 50 55L66 100H39L28 61H27V100H2ZM27 20V42H30Q38 42 38 31Q38 20 30 20Z'],
  S:[60,'M1 69H24Q24 83 31 83Q36 83 36 76Q36 69 18 55Q1 42 1 26Q1 -2 30 -2Q59 -2 59 29H36Q35 17 30 17Q25 17 25 23Q25 30 43 44Q60 57 60 74Q60 102 30 102Q1 102 1 69Z'],
  T:[58,'M0 0H58V22H41V100H17V22H0Z'],
  U:[65,'M2 0H27V72Q27 82 33 82Q39 82 39 72V0H63V70Q63 102 33 102Q2 102 2 70Z'],
  W:[90,'M0 0H24L28 61L35 0H55L62 61L66 0H90L77 100H50L45 55L40 100H13Z']
};

function mark(svg,word){
  const ns='http://www.w3.org/2000/svg';
  svg.replaceChildren();
  let x=0;
  for(const ch of word.toUpperCase()){
    if(ch===' '){x+=18;continue}
    const [width,d]=letters[ch];
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d',d);
    path.setAttribute('transform','translate('+x+' 0)');
    svg.append(path);
    x+=width+3;
  }
  svg.setAttribute('viewBox','-3 -4 '+(x+3)+' 108');
  svg.style.aspectRatio=(x+3)+' / 108';
}
export function verdictOverlay(scene,layer){
  const word=layer.querySelector('span'),svg=layer.querySelector('svg');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let beat;
  function clear(){
    if(!beat)return;
    beat=null;
    scene.style.removeProperty('filter');
    layer.hidden=true;
  }
  function start(cause){
    clear();
    beat=endingBeat(reduced.matches);
    const title=verdictText(cause);
    word.textContent=title;
    if(cause==='bail')bailMark(svg);
    else mark(svg,title);
    layer.dataset.kind=cause;
  }
  function draw(){
    if(!beat)return;
    const light=beat.strength;
    if(!light&&layer.hidden)return;
    layer.hidden=!light;
    if(!light){scene.style.removeProperty('filter');return}
    scene.style.filter='grayscale('+(.92*light)+') contrast('+(1+.13*light)+')';
    layer.style.opacity=String(light);
    const settle=reduced.matches?1:smooth(beat.age/.2);
    svg.style.setProperty('--punch',String(1.14-.14*settle));
  }
  return {start,draw,clear,get clock(){return beat}};
}
