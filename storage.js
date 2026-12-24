// Preferences and records are optional. Play can continue when storage is
// blocked, full, or contains a corrupt value from an earlier build.
export function readSetting(key,fallback=null){
  try{return localStorage.getItem(key)??fallback}
  catch{return fallback}
}
export function writeSetting(key,value){
  try{localStorage.setItem(key,value)}
  catch{/* Private browsing or quota limit. */}
}
export function readJSON(key,fallback=null){
  const raw=readSetting(key);
  if(raw===null)return fallback;
  try{return JSON.parse(raw)}
  catch{return fallback}
}
export function writeJSON(key,value){
  writeSetting(key,JSON.stringify(value));
}
