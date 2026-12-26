import * as T from './vendor/three.module.min.js';
import {currentPrint} from './doug-closet.js';
import {createDoug,tropicalSite,baySuit} from './surfer.js';
import {portraitGear} from './gear-art.js';
import {activeDesign,designKey} from './design.js';

// Local lineup. These handling multipliers describe game feel only.
export const locals=[
  {hull:0,name:'Florida Ryan',airShape:[.162,.1568,.3956],tuckShape:[.1615,.1379,.3108],spot:'Haʻikū',board:'7′3″ shortboard',quip:'Checks the wind before breakfast.',feel:'Quick turns',length:2.2,turn:1.06,drag:1.01,paddle:.97},
  {hull:7,name:'Old Fat Laird',airShape:[.228,.2041,.5571],tuckShape:[.2185,.1787,.409],spot:'Point Loma',board:'9′4″ gun',quip:'First out. Last in. Second breakfast.',feel:'Heavy carves',kg:116.8,length:2.8448,turn:.97,drag:.97,paddle:1.16},
  {hull:2,name:'Fabriel',airShape:[.169,.1723,.4068],tuckShape:[.1721,.1532,.3324],spot:'Biarritz, France · 6′2″',board:'7′7″ thruster',quip:'One more wave before the duck à l’orange.',feel:'Extra drive',length:2.3,turn:1.01,drag:.964,paddle:1},
  {hull:3,name:'Uncle Doug',airShape:[.1914,.1754,.4166],tuckShape:[.1886,.1574,.3297],spot:'Sunset Cliffs',board:'9′10″ longboard',quip:'The ukulele is waterproof. Allegedly.',feel:'Easy takeoff',length:3,turn:.945,drag:.99,paddle:1.15},
  {hull:0,name:'Elsa',airShape:[.1565,.1578,.3789],tuckShape:[.1587,.1382,.2971],spot:'Arendelle',board:'7′3″ shortboard',quip:'Loves a little offshore flurry.',feel:'Smooth arcs',length:2.2,turn:1.03,drag:.98,paddle:1.08},
  {hull:5,name:'Brent',spot:'La Jolla',board:'Swim fins',quip:'Zinc, shades and a saltwater beard.',feel:'Bodysurf only',body:true,kg:180*.45359237,length:1.91,turn:1,drag:1,paddle:1},
  {hull:6,name:'Eleanor',spot:'Mission Beach',board:'34″ boogie board',quip:'Water wings on. Last one in buys ice cream.',feel:'Boogie board',bodyboard:true,kg:23,length:.86,turn:1,drag:1,paddle:1},
  {hull:8,name:'Savannah',spot:'Coronado',board:'Pool lounger',quip:'Salt on the rim. Lime on the side.',feel:'Pool float',float:true,kg:70,length:1.65,turn:1,drag:1,paddle:1}
];
// Preserve links and stored riders from before the lineup change.
export function riderIndex(name){
  if(typeof name!=='string')return -1;
  const key=name.toLowerCase();
  const legacy={kai:'florida ryan',ryan:'florida ryan',chip:'fabriel',maya:'elsa'};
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
  // Only keep recent gear/climate/design combinations. A home preview
  // paints one rider; opening the grid fills the missing portraits.
  const sets=new Map(),locked=[[],[],[]],width=576,height=496;
  const fixed=i=>locals[i].body||locals[i].bodyboard||locals[i].float;
  function portraits(site,gear,design,grid=false){
    const tropical=tropicalSite(site),bay=baySuit(site),climate=bay?2:Number(tropical);
    const shape=activeDesign(gear,design);
    const key=[climate,gear,designKey(shape)].join('/');
    const regular=sets.get(key)??[];
    if(grid||!fixed(selected)){
      sets.delete(key);
      sets.set(key,regular);
      if(sets.size>3)sets.delete(sets.keys().next().value);
    }
    const set=i=>fixed(i)?locked[climate]:regular;
    const wanted=grid?cards.map((_,i)=>i):[selected];
    if(regular[3]&&regular[3].dataset.print!==currentPrint())delete regular[3];
    const missing=wanted.filter(i=>!set(i)[i]);
    if(missing.length)paint(missing,tropical,bay,gear,shape,(i,canvas)=>{set(i)[i]=canvas;});
    if(grid)for(const i of wanted){
      const old=cards[i].querySelector('canvas'),canvas=set(i)[i];
      if(old!==canvas)old.replaceWith(canvas);
    }
    return set(selected)[selected];
  }

  // Fit the complete visible rig in image space, excluding the stored
  // surf deck. Camera direction stays fixed across workshop dimensions.
  function fit(group,camera){
    group.updateWorldMatrix(true,true);
    camera.updateMatrixWorld();
    const box=new T.Box3(),matrix=new T.Matrix4(),point=new T.Vector3();
    group.traverseVisible(o=>{
      if(!(o instanceof T.Mesh))return;
      matrix.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
      const p=o.geometry.attributes.position;
      for(let k=0;k<p.count;k++)box.expandByPoint(point.fromBufferAttribute(p,k).applyMatrix4(matrix));
    });
    const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
    camera.translateX(center.x);
    camera.translateY(center.y);
    const half=1.075*Math.max(size.x/2,size.y*width/(2*height));
    camera.left=-half;camera.right=half;camera.top=half*height/width;camera.bottom=-camera.top;
    camera.updateProjectionMatrix();
  }

  function paint(indices,tropical,bay,gear,design,store){
    const render=new T.WebGLRenderer({antialias:true,alpha:true});
    render.setSize(width,height,false);
    const scene=new T.Scene();
    scene.add(new T.HemisphereLight(0xfff4e9,0x98c9dd,1.85));
    const key=new T.DirectionalLight(0xffedcb,2.18);
    key.position.set(3,5,-3);scene.add(key);
    const rim=new T.DirectionalLight(0xffedbc,2.36);
    rim.position.set(-1,3,2);scene.add(rim);
    const winged=gear==='wing';
    const studio=(gear==='foil'||winged)&&indices.some(i=>!fixed(i))?portraitGear(scene,winged,design):null;
    try{
      for(const i of indices){
        const kit=fixed(i)?null:studio;
        const avatar=createDoug(T,i,tropical,fixed(i)?undefined:design,bay,false,currentPrint()),group=avatar.group;
        scene.add(group);
        const d=[1.24,1.38,1.28,1.42,1.24,1.15,.73,.976][i];
        const camera=new T.OrthographicCamera(-d,d,d*height/width,-d*height/width,.1,80);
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
          const tilt=[-.11,.085,-.06,.063,-.04][i];
          if(kit){
            camera.position.set(winged?3.2:2.8,winged?1.85:1.6,winged?-5.1:-4.5);
            camera.lookAt(0,.55,0);
            group.rotation.set(-.11,-.06,tilt*.65);
            avatar.update({t:1.4+i,crouch:i===1?.53:.24,lean:.16,stand:1,stance:kit.stance});
            kit.pose(avatar,1.4+i);
            if(winged)avatar.rig.head.rotateY(-.50);
            fit(group,camera);
          }else{
            camera.position.set(i===3?3.54:2.8,1.86,-4.5);
            camera.lookAt(0,.61,0);
            group.rotation.set(-.19,-.09,tilt);
            avatar.update({t:1.4+i,crouch:i===1?.69:.32,lean:i===2?-.42:.38,pitch:tilt,roll:-.19});
          }
        }
        render.render(scene,camera);
        const canvas=document.createElement('canvas');
        canvas.width=width;canvas.height=height;
        canvas.setAttribute('aria-hidden','true');
        canvas.getContext('2d').drawImage(render.domElement,0,0);
        if(i===3)canvas.dataset.print=currentPrint();
        store(i,canvas);
        kit?.detach();
        scene.remove(group);
        avatar.dispose();
      }
    }finally{
      studio?.dispose();
      render.dispose();
      render.forceContextLoss();
    }
  }
  return {
    describe(open,gear,label){
      cards.forEach((card,i)=>{
        const data=locals[i],fixed=data.body||data.bodyboard||data.float;
        const equipped=(open||gear!=='surf')&&!fixed;
        const detail=equipped?label+' · '+data.feel:data.feel;
        card.querySelector('small').textContent=detail;
        card.setAttribute('aria-label',[data.name,data.spot,equipped?label:data.board,data.feel].join(', '));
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
