import {readJSON,writeJSON} from './storage.js';
import {printBag} from './doug-prints.js';

// One draw on a real start. Title loops, equipment previews, rewinds and
// switching to another rider never take a shirt out of the bag.
const storageKey='doug.shirts';
const bag=printBag(readJSON(storageKey),()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296);
let wearing=bag.peek();
export const currentPrint=()=>wearing;
export function dressForRide(index,home){
  if(home||index!==3){wearing=bag.peek();return}
  wearing=bag.take();
  writeJSON(storageKey,bag.save());
}
