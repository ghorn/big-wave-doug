// Representative seconds shared by the approach and incoming crests.
// The shorebreak has an additional reflected train in shape.rs.
export const incidentPeriod={blacks:15,nazare:18,mavericks:18,wedge:16,pipeline:16,teahupoo:16,swamis:15,jaws:18};

// Alternate waiting positions. Each pair gives an authored
// chart coordinate and lead in seconds, never a catch or stroke gate.
const outside={
  blacks:[.17,10.25],pipeline:[.58,13.35],swamis:[.18,8.10],
  mavericks:[1.38,13.50],teahupoo:[.18,11],wedge:[.05,9.5],
  jaws:[1.3,12],nazare:[1.7,7.25]
};
// Black’s repeated set has an earlier approach than the single wave.
// A waiting position about 48 m offshore gives the player time to
// respond to both prompts before the first steep face arrives.
const shortLane=new URLSearchParams(globalThis.location?.search).get('setLane')==='short';
export const longSetLane=(site,sets)=>sets&&site.id==='blacks'&&!shortLane;
const blacksSet=shortLane?[1.09,7.45]:[-.50,11.73];
export const outerStart=(site,sets=false)=>site.id==='blacks'&&sets?blacksSet:outside[site.id]??null;
export const hasSets=site=>site.id==='swamis'||site.id==='blacks'||site.id==='pipeline';

// Use local maxima of one incident wave record as the boundary times.
// Two weak sidebands change relative phase at the break. This is not a
// height model. The preset still determines the developed breaker.
// The frequency ratios and relative amplitudes are illustrative.
const tau=2*Math.PI;
export function arrival(T,n,varied){
  if(!varied||!n)return T*n;
  // sin(a)+.25*.8 sin(.8a)+.18*1.13 sin(1.13a)=0. The side terms
  // total at most .404, so each crest is within half a radian of 2πn.
  // Across that bracket the derivative stays above .48. Solve in a
  // local phase to preserve precision on long sessions.
  let u=0;
  for(let i=0;i<5;i++){
    const p=.8*u+tau*((n*4)%5)/5,q=1.13*u+tau*((n*113)%100)/100;
    u-=(Math.sin(u)+.2*Math.sin(p)+.2034*Math.sin(q))/
       (Math.cos(u)+.16*Math.cos(p)+.229842*Math.cos(q));
  }
  return T*(n+u/tau);
}
export function cadence(s,id){
  if(!s.series)return;
  const T=incidentPeriod[id],i=s.series-1;
  const at=n=>arrival(T,n,s.varied);
  s.waveOffset=at(i);
  s.previousInterval=i?s.waveOffset-at(i-1):0;
  s.nextInterval=at(i+1)-s.waveOffset;
}
