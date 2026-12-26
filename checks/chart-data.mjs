import assert from 'node:assert/strict';
import {bayMaps, projectThird, thirdCoast} from '../bay-maps.js';
import {thirdBayOverview} from '../bay-overview.js';
import {hookipaMap, projectHookipa} from '../hookipa-map.js';
import {crissyLaunch, landAt, northPier, project, rock, southPier, span} from '../strait.js';

const position = ({x, z}) => [x, z];
const marker = (map, id) => map.landmarks.find(item => item.id === id);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function nearest(p, path) {
  return Math.min(...path.slice(1).map((b, index) => {
    const a = path[index];
    const x = b[0] - a[0], z = b[1] - a[1];
    const s = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * z) / (x * x + z * z)));
    return distance(p, [a[0] + s * x, a[1] + s * z]);
  }));
}
function pointInPolygon([x,z], path) {
  let inside = false;
  let [oldX,oldZ] = path.at(-1);
  for (const [newX,newZ] of path) {
    if ((newZ > z) !== (oldZ > z) && x < (oldX-newX)*(z-newZ)/(oldZ-newZ)+newX) inside = !inside;
    [oldX,oldZ] = [newX,newZ];
  }
  return inside;
}
function noCrossings(path) {
  const orientation = ([ax,az], [bx,bz], [cx,cz]) => (bx-ax)*(cz-az)-(bz-az)*(cx-ax);
  for (let i = 0; i < path.length - 2; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    for (let j = i + 2; j < path.length; j++) {
      const c = path[j], d = path[(j + 1) % path.length];
      assert(orientation(a,b,c) * orientation(a,b,d) >= 0 || orientation(c,d,a) * orientation(c,d,b) >= 0,
        `Coastline crosses itself between segments ${i} and ${j}`);
    }
  }
}
const {crissy, third} = bayMaps;
const maps = {...bayMaps, hookipa: hookipaMap, overview: thirdBayOverview};
for (const map of Object.values(maps)) {
  assert(Math.abs(Math.hypot(...map.north) - 1) < 1e-12);
  const ids = map.landmarks.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert(map.boundsIds.every(id => ids.includes(id) && id !== 'bay-bridge'));
  for (const path of [...map.land, ...map.bridges.map(item => item.path)]) {
    for (const point of path) assert(point.length === 2 && point.every(Number.isFinite));
    for (let index = 1; index < path.length; index++) assert(distance(path[index-1], path[index]) > 0);
  }
}
noCrossings(third.land[0]);
assert.deepEqual(position(marker(crissy, 'start')), crissyLaunch);
assert.deepEqual(position(marker(crissy, 'alcatraz')), rock);
assert.deepEqual(crissy.bridges[0].path.slice(1, 3), [southPier, northPier]);
assert.equal(landAt(...crissyLaunch), '');
assert.equal(landAt(...rock), 'Alcatraz');
assert.deepEqual(projectThird(37.57457, -122.28393), [-120, 205]);
const upper = position(marker(third, 'upper-launch'));
const lower = position(marker(third, 'lower-launch'));
const point = position(marker(third, 'windsurf-point'));
const beacon = position(marker(third, 'channel-8a'));
const light = position(marker(third, 'channel-8'));
assert(Math.abs(upper[1] - lower[1]) < .1);
assert(Math.abs(distance(upper, lower) - 568.3) < .1);
assert(Math.abs(distance(upper, beacon) - 2020.5) < .2);
assert(Math.abs(point[1] - upper[1] + 111.1) < .2);
assert(!pointInPolygon([0,0], third.land[0]));
assert(!pointInPolygon(beacon, third.land[0]));
assert(!pointInPolygon(light, third.land[0]));
assert(pointInPolygon(position(marker(third, 'coyote-point')), third.land[0]));
assert(pointInPolygon(position(marker(third, 'seal-point')), third.land[0]));
assert.deepEqual(position(marker(hookipaMap, 'start')), [0,0]);
assert.deepEqual(position(marker(hookipaMap, 'hookipa-beach')), projectHookipa(20 + 56 / 60 + 2.603 / 3600, -(156 + 21 / 60 + 23.37 / 3600)));
assert(hookipaMap.north[1] > .9);
assert(!pointInPolygon([0,0], hookipaMap.land[0]));
assert(!pointInPolygon(position(marker(hookipaMap, 'nearshore-reef')), hookipaMap.land[0]));
assert(!pointInPolygon(position(marker(hookipaMap, 'maliko-bay')), hookipaMap.land[0]));
assert(pointInPolygon(position(marker(hookipaMap, 'hookipa-beach')).map((value, i) => i ? value - 25 : value), hookipaMap.land[0]));
noCrossings(hookipaMap.land[0]);
for (const path of thirdBayOverview.land) noCrossings(path);
const westShore = thirdBayOverview.land[0];
const localStart = westShore.indexOf(thirdCoast[0]);
assert(localStart > 0);
assert.deepEqual(westShore.slice(localStart, localStart + thirdCoast.length), thirdCoast);
for (const geo of [[37.55, -122.46], [37.65, -122.46], [37.77, -122.45], [37.50, -122.26]]) {
  assert(pointInPolygon(projectThird(...geo), westShore), `Missing peninsula at ${geo}`);
}
for (const geo of [[37.55, -122.54], [37.69, -122.53], [37.818, -122.49]]) {
  assert(!thirdBayOverview.land.some(shape => pointInPolygon(projectThird(...geo), shape)), `Expected sea at ${geo}`);
}
assert(thirdBayOverview.land.some(shape => pointInPolygon(projectThird(37.844, -122.515), shape)));
assert(thirdBayOverview.land.some(shape => pointInPolygon(projectThird(37.8267, -122.423), shape)));
assert(pointInPolygon(position(marker(thirdBayOverview, 'yerba-buena')), thirdBayOverview.land[1]));
assert(!pointInPolygon([0,0], thirdBayOverview.land[0]));
assert(!pointInPolygon([0,0], thirdBayOverview.land.at(-1)));
// The edge used to close the inland polygon must never resemble the coast.
for(const lat of [37.56,37.64,37.73,37.81,37.86]){
  assert(pointInPolygon(projectThird(lat,-122.05), thirdBayOverview.land.at(-1)));
}
for (const span of thirdBayOverview.bridges) {
  assert(pointInPolygon(span.path.at(-1), thirdBayOverview.land.at(-1)), span.id);
}
assert(third.bridges[0].path.some(p => distance(p, position(marker(third, 'san-mateo-hayward'))) === 0));
assert(third.bridges[0].label.startsWith('San Mateo'));
assert(third.bridges[1].label.includes('Oakland'));
assert(nearest([0,0], third.bridges[1].path) > 24000);

for (const [site, map] of Object.entries(maps)) {
  const compass = [map.north.map((_,i) => i ? map.north[0] : -map.north[1]), map.north];
  const pins = map.boundsIds.map(id => position(marker(map, id)));
  const eastNorthBounds = compass.map(([x,z]) => {
    const values = pins.map(([a,b]) => x*a + z*b);
    return [Math.min(...values), Math.max(...values)].map(Math.round);
  });
  console.log(site, {eastNorthBounds, startToClosestBridge: map.bridges[0] ? Math.round(nearest(position(marker(map, 'start')), map.bridges[0].path)) : null});
}
console.log({
  daybeaconFromStart: Math.round(distance([0,0], beacon)),
  bayBridgeFromThirdStart: Math.round(nearest([0,0], third.bridges[1].path)),
  goldenGateFAQOffset: +distance(project(37 + 49/60 + 8/3600, -(122 + 28/60 + 40.6/3600)), span(0)).toFixed(1),
  alcatrazNPSOffset: +distance(project(37.8266636,-122.4230122), rock).toFixed(1),
});

// Changing scale keeps turn, wind, current and fixes in the same north-up frame.
import {areaChart,areaView} from '../chart.js';
for(const [id,map] of Object.entries({third,crissy:bayMaps.crissy,hookipa:hookipaMap,regional:thirdBayOverview,shore:third})){
  const c=areaChart(id);
  const n=c.project(...map.north);
  assert(Math.hypot(n.x,n.y+1)<1e-10);
  for(const a of [0,1,2,3,4,5]){
    const dir=c.project(Math.cos(a),Math.sin(a));
    assert(Math.hypot(dir.x-Math.cos(a+c.rotation),dir.y-Math.sin(a+c.rotation))<1e-10);
  }
  for(const [w,h] of [[100,48],[200,96],[300,180]])for(const here of [{x:0,y:0},{x:8332,y:-10331}]){
    const {scale,cx,cy}=areaView(c.bounds,w,h,here);
    for(const p of [...c.landmarks.filter(p=>p.id==='start'||(id==='shore'?['upper-launch','lower-launch']:map.boundsIds).includes(p.id)),here]){
      assert(Math.abs(p.x-cx)*scale<w/2-4&&Math.abs(p.y-cy)*scale<h/2-3,id+' crop');
    }
  }
}
assert.equal(areaChart('mavericks'),null);
for(const k of ['shore','regional'])assert.deepEqual(areaChart('third').project(200,350),areaChart(k).project(200,350));
