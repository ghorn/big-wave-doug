// Setup flavor only. Approximate typical daytime high and average surface
// water, °F, rounded to degrees. Representative months for big surf or
// summer wind. See the regional station notes in checks/season.md.
const season={
  blacks:['January',65,59],
  nazare:['January',57,59],
  mavericks:['January',56,54],
  wedge:['July',75,68],
  pipeline:['January',76,76],
  teahupoo:['August',76,80],
  swamis:['January',64,59],
  jaws:['January',75,76],
  crissy:['July',72,60],
  third:['July',71,70],
  hookipa:['July',79,78]
};
export function climate(site){
  const [month,air,water]=season[site.id];
  const detail='Air '+air+'° · Water '+water+'°F';
  const note=month+' · Typical high '+air+'°F · Water around '+water+'°F';
  return {month,detail,note};
}
