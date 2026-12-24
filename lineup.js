import * as T from './vendor/three.module.min.js';
import {createDoug,tropicalSite} from './surfer.js';

// Local lineup. These handling multipliers describe game feel only.
export const locals=[
  {hull:0,name:'Ryan',spot:'Haʻikū',board:'7′3″ shortboard',quip:'Checks the wind before breakfast.',feel:'Quick turns',length:2.2,turn:1.06,drag:1.01,paddle:.97},
  {hull:7,name:'Old Fat Laird',spot:'Point Loma',board:'9′4″ gun',quip:'First out. Last in. Second breakfast.',feel:'Heavy carves',kg:116.8,length:2.8448,turn:.97,drag:.97,paddle:1.16},
  {hull:2,name:'Fabriel',spot:'Biarritz, France · 6′2″',board:'7′7″ thruster',quip:'One more wave before the duck à l’orange.',feel:'Extra drive',length:2.3,turn:1.01,drag:.964,paddle:1},
  {hull:3,name:'Uncle Doug',spot:'Sunset Cliffs',board:'9′10″ longboard',quip:'The ukulele is waterproof. Allegedly.',feel:'Easy takeoff',length:3,turn:.945,drag:.99,paddle:1.15},
  {hull:0,name:'Elsa',spot:'Arendelle',board:'7′3″ shortboard',quip:'Loves a little offshore flurry.',feel:'Smooth arcs',length:2.2,turn:1.03,drag:.98,paddle:1.08},
  {hull:5,name:'Brent',spot:'La Jolla',board:'Swim fins',quip:'Zinc, shades and a saltwater beard.',feel:'Bodysurf only',body:true,kg:180*.45359237,length:1.91,turn:1,drag:1,paddle:1},
  {hull:6,name:'Eleanor',spot:'Mission Beach',board:'34″ boogie board',quip:'Water wings on. Last one in buys ice cream.',feel:'Boogie board',bodyboard:true,kg:23,length:.86,turn:1,drag:1,paddle:1},
  {hull:8,name:'Savannah',spot:'Coronado',board:'Pool lounger',quip:'Salt on the rim. Lime on the side.',feel:'Pool float',float:true,kg:70,length:1.65,turn:1,drag:1,paddle:1}
];
// Preserve links and stored riders from before the lineup change.
export function riderIndex(name){
  if(typeof name!=='string')return -1;
  const key=name.toLowerCase();
  const legacy={kai:'ryan',chip:'fabriel',maya:'elsa'};
  return locals.findIndex(r=>r.name.toLowerCase()===(legacy[key]??key));
}
export function makeLineup(el,onPick) {
  let selected=3;
  const panel=el.querySelector('.cast');
  const cards=locals.map((data,i)=>{
    const b=document.createElement('button');
    b.className='rider';
    b.dataset.rider=String(i);
    b.setAttribute('aria-label',[data.name,data.spot,data.board,data.feel].join(', '));
    b.innerHTML='<div class="portrait"><div class="disc"></div><canvas width="576" height="496" aria-hidden="true"></canvas><span class="check" aria-hidden="true">✓</span></div>'+
      '<strong>'+data.name+'</strong><small>'+data.feel+'</small>';
    b.onclick=()=>select(i,true);
    panel.append(b);
    return b;
  });
  function highlight(i){
    selected=(i+cards.length)%cards.length;
    cards.forEach((b,k)=>b.setAttribute('aria-pressed',String(k===selected)));
  }
  function select(i,activate=false){
    highlight(i);
    onPick(selected,activate);
  }
  // Keep the two portrait sets as canvases. Re-entering the other
  // climate shouldn't recreate all eight rigs and another GL context.
  const sets=[];
  let painted;
  function portraits(site){
    const tropical=tropicalSite(site);
    if(painted===tropical)return;
    if(sets[+tropical]){
      cards.forEach((card,i)=>card.querySelector('canvas').replaceWith(sets[+tropical][i]));
      painted=tropical;
      return;
    }
    if(painted!=null)for(const card of cards){
      const c=card.querySelector('canvas');
      c.replaceWith(c.cloneNode(false));
    }
    // Render the actual boards, clothing and character rigs into the picker.
    const render=new T.WebGLRenderer({antialias:true,alpha:true});
    render.setSize(576,496,false);
    const scene=new T.Scene();
    scene.add(new T.HemisphereLight(0xfff4e9,0x98c9dd,1.85));
    const key=new T.DirectionalLight(0xffedcb,2.18);
    key.position.set(3,5,-3);scene.add(key);
    const rim=new T.DirectionalLight(0xffedbc,2.36);
    rim.position.set(-1,3,2);scene.add(rim);
    cards.forEach((b,i)=>{
      const avatar=createDoug(T,i,tropical),group=avatar.group;
      scene.add(group);
      const d=[1.24,1.38,1.28,1.42,1.24,1.15,.73,.976][i];
      const camera=new T.OrthographicCamera(-d,d,d*496/576,-d*496/576,.1,80);
      if(locals[i].float){
        camera.position.set(3.21,2.95,-5.1);
        camera.lookAt(-.014,.325,0);
        avatar.update({t:1,sip:.24});
      }else if(locals[i].bodyboard){
        camera.position.set(3.75,2.25,-3.5);
        camera.lookAt(-.23,.10,0);
        group.rotation.z=.37;
        avatar.update({t:1.9,stroke:.5,effort:.5,riding:true});
      }else if(locals[i].body){
        camera.position.set(3.75,2.3,-3.4);
        camera.lookAt(0,.1,0);
        group.rotation.z=.38;
        avatar.update({riding:true,t:5.6,stroke:.2,effort:0});
      }else{
        camera.position.set(i===3?3.54:2.8,1.86,-4.5);
        camera.lookAt(0,.61,0);
        const tilt=[-.11,.085,-.06,.063,-.04,.05][i];
        group.rotation.set(-.19,-.09,tilt);
        avatar.update({t:1.4+i,crouch:i===1?.69:.32,lean:i===2?-.42:.38,pitch:tilt,roll:-.19});
      }
      render.render(scene,camera);
      b.querySelector('canvas').getContext('2d').drawImage(render.domElement,0,0);
      scene.remove(group);
      group.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});
    });
    render.dispose();render.forceContextLoss();
    sets[+tropical]=cards.map(card=>card.querySelector('canvas'));
    painted=tropical;
  }
  return {
    describe(open,gear){
      cards.forEach((card,i)=>{
        const data=locals[i],fixed=data.body||data.bodyboard||data.float;
        const detail=open&&!fixed?gear+' · '+data.feel:data.feel;
        card.querySelector('small').textContent=detail;
        card.setAttribute('aria-label',[data.name,data.spot,open&&!fixed?gear:data.board,data.feel].join(', '));
      });
    },
    portraits,
    prepare(i){highlight(i)},
    select,
    move(delta){select(selected+delta)},
    get card(){return cards[selected]},
    get index(){return selected}
  };
}
