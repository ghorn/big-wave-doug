// Each spot retains the chosen shape. Surf settings scale the selected
// rider's own loft. Foil and wing sizes are absolute SI or labelled units.
export const surfFields={
 lengthScale:[.9,1.1,1],beamScale:[.9,1.1,1],foamScale:[.8,1.2,1],
 rockerScale:[.6,1.4,1],finScale:[.7,1.3,1],
};
export const foilFields={
 frontArea:[850,1800,1240],aspect:[5,10,.95**2/.124],
 tailAngle:[-4,1,-.026*180/Math.PI],mast:[60,105,85],wing:[3.5,7,5.4]
};
const limits={...surfFields,...foilFields};
export function cleanDesign(raw){
 const result={};
 if(!raw||typeof raw!=='object')return;
 for(const [key,[min,max,original]] of Object.entries(limits)){
   const value=raw[key];
   if(Number.isFinite(value)&&value>=min&&value<=max&&value!==original)result[key]=value;
 }
 if([0,1,3].includes(raw.fins))result.fins=raw.fins;
 return Object.keys(result).length?result:undefined;
}
export function activeDesign(gear,custom){
 if(!custom||!['surf','foil','wing'].includes(gear))return;
 const draft={};
 for(const key of gear==='surf'?[...Object.keys(surfFields),'fins']:Object.keys(foilFields)){
   if((key!=='wing'||gear==='wing')&&key in custom)draft[key]=custom[key];
 }
 return cleanDesign(draft);
}
export function designKey(design){
 return design?Object.entries(design).map(([k,v])=>k+'-'+v).join('_'):'';
}
export const stockDesign=Object.freeze(Object.fromEntries(Object.entries(foilFields).map(([k,v])=>[k,v[2]])));
export const designBounds=Object.freeze(Object.fromEntries(Object.entries(foilFields).map(([k,v])=>[k,v.slice(0,2)])));
export function designValue(design,key){
  const value=design?.[key],[low,high,stock]=foilFields[key];
  return Number.isFinite(value)?Math.max(low,Math.min(high,value)):stock;
}
