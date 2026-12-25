import assert from 'node:assert/strict';
import {takeoffHelp} from '../sheet-pages.js';

for(const touch of [false,true]){
  const labels=touch?['Push ↑ to paddle','Tap Stand']:['↑ to paddle','Space to stand'];
  const book=takeoffHelp();
  const state={gear:'surf',stage:'paddle',elapsed:4.999};
  assert.equal(book.hint(state,touch),'');
  assert.equal(book.hint({...state,elapsed:5},touch),labels[0]);
  book.press({...state,elapsed:5},'forward');
  assert.equal(book.hint({...state,elapsed:5},touch),'');
  assert.equal(book.hint({...state,stage:'prone',caughtAt:4,elapsed:4.999},touch),'');
  assert.equal(book.hint({...state,stage:'prone',caughtAt:4,elapsed:5},touch),labels[1]);
  assert.equal(book.hint({...state,stage:'prone',caughtAt:6,elapsed:6},touch),labels[1]);
  assert.equal(book.hint({...state,stage:'prone',caughtAt:6,elapsed:9},touch),'');
  assert.equal(book.hint({...state,stage:'prone',caughtAt:6,elapsed:6,backside:true},touch),'');
  book.press({...state,stage:'prone',caughtAt:6,elapsed:6},'stance');
  assert.equal(book.hint({...state,stage:'prone',caughtAt:6,elapsed:6.1},touch),'');
}
console.log('Both prompt modes, five-second floor, held-away states and touch strings pass');
