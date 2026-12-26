// A saved Mavericks preference with a tab-local link override.
const query=new URLSearchParams(globalThis.location?.search).get('surge');
export const surgeOverride=query==='1'?true:query==='0'?false:null;
export const canSurge=site=>site.id==='mavericks';
export const surgeChoice=(site,setup)=>canSurge(site)&&(surgeOverride??!!setup.highSplash);

let highSplash=false;
export function selectSurge(site,setup){
  if(canSurge(site))highSplash=surgeChoice(site,setup);
}
export const surgeActive=site=>canSurge(site)&&(surgeOverride??highSplash);
