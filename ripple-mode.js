// The coherent table is generated for exactly one modeled sea state.
const query=new URLSearchParams(globalThis.location?.search).get('thirdRipple');
export const rippleRequest=query==='mean'?1:query==='scatter'?2:0;

/** @param {string} site @param {{wind:number,waves:number,period:number,current:number,angle:number}} weather */
export function rippleMode(site,weather){
  return rippleRequest&&site==='third'&&weather.wind===9&&weather.waves===.55&&
    weather.period===4&&weather.current===.5&&weather.angle===-8?rippleRequest:0;
}
