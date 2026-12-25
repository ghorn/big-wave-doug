// Only the draft changes here. Apply builds a fresh rig and a separate record key.
import {$} from './dom.js';
import {activeDesign,cleanDesign,foilFields,surfFields} from './design.js';
import {boardFins,outline,tunedBoard,waterline} from './hull.js';

const labels={
 lengthScale:['Length',1],beamScale:['Width',1],foamScale:['Thickness',1],
 rockerScale:['Rocker',5],finScale:['Fin depth',5],
 frontArea:['Front foil',10],aspect:['Aspect',.1],tailAngle:['Tail angle',.1],
 mast:['Mast',1],wing:['Wing',.1],
};
const cm=x=>(x*100).toFixed(1)+' cm';
const polygon=points=>points.map(p=>p.map(x=>x.toFixed(2)).join(',')).join(' ');
const hullView=(geometry,fin)=>{
 const {sections:s}=geometry;
 const mirror=[...s].reverse();
 const deck=[...s.map(([x,w])=>[180+x*100,57-w*100]),...mirror.map(([x,w])=>[180+x*100,57+w*100])];
 const edge=[...s.map(([x,,r,h])=>[180+x*100,164-(h+r)*180]),...mirror.map(([x,,r,h])=>[180+x*100,164-(h-r)*180])];
 const root=180-geometry.half*100+20;
 const blade=fin.count?'<polygon class="blade" points="'+polygon([...fin.rows.map(([y,c,,r=0])=>[root+100*(r-c),159-180*y]),...fin.rows.slice().reverse().map(([y,c,,r=0])=>[root+100*(r+c),159-180*y])])+'"/>':'';
 return '<polygon points="'+polygon(deck)+'"/><path class="axis" d="M8 57H352 M8 164H352"/>'+blade+
   '<polygon points="'+polygon(edge)+'"/>';
};
/** @param {Record<string,number>} geometry */
function foilView({frontArea,aspect,mast,tailAngle,wing}){
 const span=Math.sqrt(frontArea*aspect),c=frontArea/span;
 const half=span*1.16,depth=mast*1.21+51;
 const sail=wing?'<path class="sail" transform="translate(8 9) scale('+wing/7+' .87)" d="M0 132Q3 10 108 5L79 37L32 99Z"/>':'';
 return sail+'<path d="M90 27L246 26Q266 25 279 16L274 32Q269 38 235 41H98Z"/>'+
  '<path class="axis" d="M34 52H326"/><path d="M173 41h14l-3 '+(depth-47)+'h-8Z"/>'+
  '<g transform="translate(180 '+depth+')"><path class="blade" d="M-'+half+' 8 Q0 '+(-c*2)+' '+half+' 8 Q0 '+(c*.34)+' -'+half+' 8Z"/>'+
  '<path d="M-53 3H18v4H-53Z"/><path class="sail" transform="translate(-55 4) rotate('+(-tailAngle)+')" d="M-22 0Q0 -7 24 0Q0 3 -22 0Z"/></g>';
}
export function showWorkshop(draft,rider,changed){
 const gear=draft.gear,surf=gear==='surf',layout=$('shapeInputs'),buttons=$('finLayout');
 const controls=new Map(),fields=surf?surfFields:foilFields;
 const keys=Object.keys(fields).filter(k=>k!=='wing'||gear==='wing');
 const original=boardFins(rider.hull,null).count;
 const finButtons=[];
 const store=values=>{draft.design=cleanDesign({...draft.design,...values});draw();changed()};
 const defaults=Object.fromEntries(keys.map(k=>[k,fields[k][2]]));
 function draw(){
   const custom=activeDesign(gear,draft.design);
   /** @type {Record<string, number>} */
   const values={...defaults,...custom};
   const board=surf?tunedBoard(rider,custom):null;
   const shape=surf?outline(rider.hull,custom):null;
   const fin=surf?boardFins(rider.hull,custom):null;
   const volume=surf?1000*waterline(board,1).volume:0;
   const span=Math.sqrt(values.frontArea*values.aspect);
   const display=surf?{
     lengthScale:(shape.half*2).toFixed(2)+' m',beamScale:cm(Math.max(...shape.sections.map(row=>2*row[1]))),
     foamScale:cm(Math.max(...shape.sections.map(row=>2*row[2]))),
     rockerScale:cm(shape.sections.at(-1)[3]),finScale:fin.count?cm(-.043-fin.rows[0][0]):'None'
   }:{
     frontArea:values.frontArea+' cm²',aspect:values.aspect.toFixed(2),
     tailAngle:values.tailAngle.toFixed(2)+'°',mast:values.mast+' cm',wing:values.wing?.toFixed(1)+' m²'
   };
   for(const [k,{input,reading}] of controls){
     input.value=String(surf?Math.round(100*values[k]):values[k]);
     input.disabled=k==='finScale'&&!fin.count;
     input.setAttribute('aria-valuetext',display[k]);
     reading.textContent=display[k];
   }
   for(const b of finButtons)b.setAttribute('aria-pressed',String(+b.dataset.fins===fin.count));
   $('shapeDrawing').innerHTML=surf?hullView(shape,fin):foilView(values);
   $('shapeMetric').textContent=surf?volume.toFixed(1)+' L':span.toFixed(0)+' cm span';
   $('shapeCaption').textContent=(custom?'Custom':'Stock')+' · '+(surf?rider.name:gear==='wing'?'Wingfoil':'Surf foil');
   $('resetShape').disabled=!custom;
 }
 layout.replaceChildren();buttons.replaceChildren();buttons.hidden=!surf;
 for(const k of keys){
   const [name,step]=labels[k],[min,max]=fields[k];
   const row=document.createElement('label'),input=document.createElement('input');
   const reading=document.createElement('span'),caption=document.createElement('span');
   caption.textContent=name;
   input.id='shape-'+k;input.type='range';
   input.min=String(surf?Math.round(min*100):min);
   input.max=String(surf?Math.round(max*100):max);input.step=String(step);
   input.setAttribute('aria-label',name);
   input.oninput=()=>{
     const raw=input.valueAsNumber/(surf?100:1);
     // Stock AR and incidence are between two display increments.
     const value=Math.abs(raw-defaults[k])<step*(surf?.005:.5)?defaults[k]:raw;
     store({[k]:value});
   };
   row.append(caption,input,reading);layout.append(row);
   controls.set(k,{input,reading});
 }
 if(surf)for(const [n,name] of [[0,'Finless'],[1,'Single'],[3,'Thruster']]){
   const b=document.createElement('button');
   b.dataset.fins=String(n);b.textContent=String(name);
   b.onclick=()=>store({fins:n===original?undefined:n});
   buttons.append(b);finButtons.push(b);
 }
 $('resetShape').onclick=()=>{
   store({...defaults,...(surf?{fins:undefined}:{})});
   layout.querySelector('input').focus();
 };
 draw();
}
