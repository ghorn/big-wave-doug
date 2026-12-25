// Stylized big sets. Metres. Width is run per radian on the unbroken
// face. Pocket controls the fraction that can roll over at the lip.
// Shape coefficients are tuned, not surveys of individual waves.
/**
 * @typedef {object} Site
 * @property {string} id
 * @property {string} name
 * @property {string} place
 * @property {string} tag
 * @property {string} color
 * @property {number} index
 * @property {number} hand
 * @property {number|null} length
 * @property {number} meters
 * @property {number} width
 * @property {number} rz
 * @property {number} bank
 * @property {number} bowl
 * @property {number} pocket
 * @property {number} cue
 * @property {number} entry
 * @property {number} [advance]
 * @property {number} [focus]
 * @property {number} [fade]
 * @property {boolean} [shoreward]
 * @property {boolean} [open]
 */
/** @type {Site[]} */
export const breaks=[
  {id:'blacks',name:'Black’s Beach',place:'San Diego, USA',length:105,tag:'South Peak left',color:'#3cc7cf',meters:6.2,cue:1.4,
    width:5.8,rz:5.1,bank:.09,bowl:.32,pocket:.89,focus:14,fade:4.8,entry:2.35},
  {id:'nazare',name:'Nazaré',place:'Nazaré, Portugal',length:210,tag:'Two-way peak',color:'#5eb7a8',meters:26.21,cue:1.25,
    shoreward:true,advance:11.7,width:32,rz:27,bank:.145,bowl:2.0,pocket:.25,entry:2.48},
  {id:'mavericks',hand:-1,name:'Mavericks',place:'Half Moon Bay, USA',length:160,tag:'Heavy reef right',color:'#88b4d5',meters:16.1,cue:1.5,
    width:10.8,rz:10.7,bank:.18,bowl:1.7,pocket:.83,focus:18,fade:6,entry:2.36},
  {id:'wedge',name:'The Wedge',place:'Newport Beach, USA',length:60,tag:'Rebound left',color:'#538ee2',meters:8.6,cue:1.27,
    width:6.05,rz:5.9,bank:.16,bowl:.48,pocket:.95,focus:13,fade:4.6,entry:2.29},
  {id:'pipeline',name:'Pipeline',place:'Pūpūkea, Hawaiʻi, USA',length:100,tag:'Hollow left',color:'#32d6ab',meters:9.4,cue:1.55,
    width:6.6,rz:6.75,bank:.13,bowl:.52,pocket:1,focus:16,fade:4.6,entry:2.3},
  {id:'teahupoo',name:'Teahupoʻo',place:'Tahiti, French Polynesia',length:85,tag:'Thick reef slab',color:'#15c8b0',meters:8.2,cue:1.52,
    width:6.6,rz:6.25,bank:.17,bowl:.68,pocket:1,focus:17,fade:4.1,entry:2.34},
  {id:'swamis',hand:-1,name:'Swami’s',place:'Encinitas, USA',length:175,tag:'Reef point right',color:'#efb655',meters:4.8,cue:1.42,
    width:6.5,rz:5.6,bank:.08,bowl:.24,pocket:.76,focus:15,fade:6.4,entry:2.28},
  {id:'jaws',hand:-1,name:'Peʻahi · Jaws',place:'Maui, Hawaiʻi, USA',length:200,tag:'Big reef right',color:'#38bfba',meters:21.4,cue:1.53,
    width:14.6,rz:14.35,bank:.15,bowl:1.65,pocket:.75,focus:25,fade:8.2,entry:2.27,advance:5.1},
  ...[
    {id:'crissy',name:'Crissy Field',place:'San Francisco, USA',tag:'Golden Gate',color:'#55b7ba',meters:1.15},
    {id:'third',name:'3rd Ave',place:'San Mateo, USA',tag:'Bay channel',color:'#5eafd3',meters:.85},
    {id:'hookipa',name:'Ho‘okipa',place:'Maui, Hawaiʻi, USA',tag:'Outside reef',color:'#1cc8bb',meters:1.8}
  ].map(s=>({...s,open:true,length:null,advance:0,width:8,rz:8,bank:0,bowl:0,pocket:0,focus:10,fade:5,entry:0,cue:0}))
].map((site,index)=>({hand:1,...site,index}));
let selected=breaks[0];
export function activeBreak(){return selected}
export function setBreak(index){
  selected=breaks[index]||breaks[0];
  return selected;
}

// Local timing gates are markers only. Open water has no finish line.
export const courseLength=(site=selected)=>site.length;

// The chart always runs +x toward the unbroken shoulder, +z toward
// shore. Convert left/right inputs and shoreline X at the boundary.
// hand=+1 peels to the surfer's left, hand=-1 to the surfer's right.

// Phase velocity along +Z, normal to the beach.
export const waveSpeed=(site=selected)=>site.advance??4.4;
