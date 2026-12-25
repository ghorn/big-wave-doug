// Snapshot callers opt into ownership. The renderer keeps its borrowed
// scalar record and does not materialize row objects.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {wakeMap,wakeFrame,wakeSnapshot} from '../wake.js';

setBreak(breaks.find(site=>site.id==='wedge').index);
const rider=locals.find(local=>local.name==='Fabriel');
const previous=makeRide(false,rider),fresh=makeRide(false,rider);
const tick=(s,n)=>{for(let i=0;i<n;i++)ride(s,1/120,0,true)};
tick(previous,12);
const map=wakeMap(()=>{});
assert.equal(wakeSnapshot(previous),undefined);
map.paint(previous);

const live=wakeFrame(previous);
assert.equal(live,map.field);
assert.equal(live.points,undefined);
const captured=wakeSnapshot(previous);
assert(captured.count>0);
assert.equal(captured.points.length,captured.count);
assert.equal(captured.length,live.length);
assert.equal(captured.beam,live.beam);
const baseline=structuredClone(captured);
const independent=wakeSnapshot(previous);
assert.deepEqual(independent,captured);
independent.points[0].age=-1;
assert.deepEqual(wakeSnapshot(previous),baseline);

// The same ride object advances. A second paint reuses the scalar record
// but must keep already captured rows, their order and metadata intact.
tick(previous,12);
map.paint(previous);
assert.equal(wakeFrame(previous),live);
assert(wakeSnapshot(previous).count>captured.count);
assert.deepEqual(captured,baseline);

// Changing states must retire the map's prior key and expose only rows
// written by the current paint, even when the count shrinks to zero.
map.paint(fresh);
assert.equal(wakeFrame(fresh),live);
assert.equal(wakeFrame(previous),undefined);
assert.equal(wakeSnapshot(previous),undefined);
assert.deepEqual(wakeSnapshot(fresh),{count:0,length:live.length,beam:live.beam,points:[]});
assert.deepEqual(captured,baseline);

// Retiring one painter's key must not delete another painter's latest
// entry for that state. Native staging can be shared across both.
map.paint(previous);
const second=wakeMap(()=>{});
second.paint(previous);
const fromSecond=wakeSnapshot(previous);
map.paint(fresh);
assert.equal(wakeFrame(previous),second.field);
assert.deepEqual(wakeSnapshot(previous),fromSecond);
console.log('Borrowed scalar identity, retired state keys and owned wake snapshots passed');
