// Move a visible meter at layout changes only. Keep it to the right when
// possible, including when GPS and the optional force plots are open.
const clearance=5;
const neighbors='nav,#bearing,#gps,#forcePolars,#stick,#wingPad,#stance,.ridePanel,#readout,#speedTarget,#trimPanel,#powerGauge,#wingFeedback,#lieDown,#foilAltitude,#status,#warning,#flowKey,.launch';

export function dockFrameRate(panel){
  const main=panel.closest('main');
  const view=main.ownerDocument.defaultView;
  const touch=view.matchMedia('(pointer:coarse)');
  const observer=new ResizeObserver(place);
  let gps;
  let boxes=[];
  function place(){
    if(panel.hidden||!panel.offsetWidth)return;
    const w=view.innerWidth,h=view.innerHeight;
    const width=panel.offsetWidth,height=panel.offsetHeight;
    const nav=main.querySelector('nav').getBoundingClientRect();
    const bearing=main.querySelector('#bearing').getBoundingClientRect();
    const stick=main.querySelector('#stick').getBoundingClientRect();
    const ride=main.querySelector('.ridePanel').getBoundingClientRect();
    const edge=nav.width?nav.right:w-12;
    const top=nav.height?nav.top:8;
    const left=touch.matches&&ride.width?ride.left:12;
    const safeBottom=touch.matches&&stick.width?h-stick.bottom:7;
    const right=edge-width,bottom=h-height-safeBottom;
    const obstacles=boxes.map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
    const xs=[right, ...obstacles.flatMap(r=>[r.left-width-clearance,r.right+clearance])];
    const ys=[top,nav.bottom+clearance,bearing.top,bearing.bottom+clearance,
      ...obstacles.flatMap(r=>[r.top-height-clearance,r.bottom+clearance]),bottom];
    // Favor the compass height on desktop and just below it on touch.
    const anchor=bearing.width?(touch.matches?bearing.bottom+clearance:bearing.bottom-height):nav.bottom+clearance;
    let bestOverlap=Infinity,best=Infinity,bestX=right,bestY=Math.max(top,Math.min(anchor,bottom));
    const overlap=(x,y,r,gap=0)=>
      Math.max(0,Math.min(x+width,r.right+gap)-Math.max(x,r.left-gap))*
      Math.max(0,Math.min(y+height,r.bottom+gap)-Math.max(y,r.top-gap));
    const riding={left:.32*w,right:.66*w,top:.30*h,bottom:.97*h};
    for(const x of xs){
      if(x<left||x>right)continue;
      for(const y of ys){
        if(y<top||y>bottom)continue;
        const covered=obstacles.reduce((area,r)=>area+overlap(x,y,r,4),0);
        const score=overlap(x,y,riding)*3+(right-x)*1.35+Math.abs(y-anchor);
        if(covered>bestOverlap||covered===bestOverlap&&score>=best)continue;
        bestOverlap=covered;best=score;bestX=x;bestY=y;
      }
    }
    panel.style.setProperty('--fps-x',Math.floor(bestX)+'px');
    panel.style.setProperty('--fps-y',Math.ceil(bestY)+'px');
  }
  function start(){
    boxes=Array.from(main.querySelectorAll(neighbors));
    gps=boxes.find(el=>el.id==='gps');
    for(const el of boxes)observer.observe(el);
    observer.observe(panel);
    // Move before the next paint even if the new map replaces the GPS
    // button at the same size or also moves the compass on short screens.
    gps?.addEventListener('click',place);
    view.addEventListener('resize',place);
    place();
  }
  function stop(){
    observer.disconnect();
    gps?.removeEventListener('click',place);
    view.removeEventListener('resize',place);
  }
  return {start,stop};
}
