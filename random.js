// Independent deterministic sequences. Keep the two original generators
// so scenery, particles and lineup choices replay with their existing seeds.
function sequence(seed,multiplier,increment){
  function next(){
    seed=(Math.imul(seed,multiplier)+increment)>>>0;
    return seed/4294967296;
  }
  next.reseed=value=>{seed=value};
  next.state=()=>seed;
  return next;
}
export const seededRandom=seed=>sequence(seed,1664525,1013904223);
export const sceneryRandom=seed=>sequence(seed,16807,0);
