import {swellCount} from './cross-swell.js';

export const canVarySwell=site=>site.id==='mavericks';

export function fixedSwellId(params){
  const value=params.get('swellId');
  if(value===null||!/^\d+$/.test(value))return null;
  const id=Number(value);
  return id<swellCount?id:null;
}

// A title preview never draws, and another break never consumes a code.
// Sample the remaining codes directly so an immediate repeat is impossible.
export function swellDraw(fixed=null,random=Math.random){
  let previous=null;
  return (site,enabled,preview=false)=>{
    if(preview||!canVarySwell(site))return null;
    if(fixed!==null)return fixed;
    if(!enabled)return null;
    const draw=Math.floor(random()*(swellCount-(previous===null?0:1)));
    previous=previous!==null&&draw>=previous?draw+1:draw;
    return previous;
  };
}
