// Pure HUD test. Cover both kinds of launch and real player presses.
import assert from 'node:assert/strict';
import {takeoffHelp} from '../sheet-pages.js';

const waiting={stage:'paddle',gear:'surf',elapsed:5};
const prone={stage:'prone',gear:'surf',elapsed:11,caughtAt:6};
for(const touch of [false,true]){
  const h=takeoffHelp({rideClock:false}),read=(s,extra={})=>h.hint({...s,...extra},touch);
  for(const dt of [-5,-.01,3,8]){
    assert.equal(read(waiting,{elapsed:5+dt}),'');
    assert.equal(read(prone,{elapsed:11+dt}),'');
  }
  for(const flag of ['open','tow','wing','kick','end','outside','backside','wantStand']){
    assert.equal(read(waiting,{[flag]:true}),'');
    assert.equal(read(prone,{[flag]:true}),'');
  }
  for(const gear of ['boogie','float','body'])assert.equal(read(prone,{gear}),'');
  assert.equal(read(waiting),touch?'Push ↑ to paddle':'↑ to paddle');
  h.press({...waiting,wing:true},'forward');
  h.press({...waiting,tow:true},'stance');
  assert.ok(read(waiting));
  h.press(waiting,'forward');
  assert.equal(read(waiting),'');
  assert.equal(read(prone),touch?'Tap Stand':'Space to stand');
  h.press(prone,'stance');
  assert.equal(read(prone),'');
  assert.equal(read({...prone}),'');
  const early=takeoffHelp({rideClock:false});
  early.press(waiting,'stance');
  assert.equal(early.hint(prone,touch),'');
}
console.log('Delayed takeoff hints, session memory, early pop and non-paddle modes passed');
