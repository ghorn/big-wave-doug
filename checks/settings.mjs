// Keep the menu, validated saved state and live equipment in agreement.
// Use process-local storage only. No browser profile or files are touched.
import assert from 'node:assert/strict';
import {readSetting,writeSetting,readJSON,writeJSON} from '../storage.js';
import {breaks,setBreak} from '../breaks.js';
import {allowedLaunches,defaultSetup,fixedRig,getSetup,setSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {makeRide} from '../ride.js';

const saved=new Map();
const storage={
  getItem:key=>saved.get(key)??null,
  setItem:(key,value)=>saved.set(key,String(value))
};
const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
try{
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('storage blocked')}});
  assert.equal(readSetting('missing','fallback'),'fallback');
  assert.doesNotThrow(()=>writeJSON('missing',{test:true}));
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
  writeSetting('old','{bad json');
  assert.equal(readJSON('old',false),false);
  writeSetting('empty','');
  assert.equal(readSetting('empty','fallback'),'');
  storage.setItem('doug.setup.third',JSON.stringify({gear:'wing',launch:'sail',
    weather:{wind:22,waves:.85,current:-.8,period:5,angle:8}}));
  const third=breaks.find(b=>b.id==='third');
  assert.deepEqual(getSetup(third),defaultSetup(third),'migrate only exact old presets');

  let cases=0;
  for(const site of breaks){
    setBreak(site.index);
    const wing={gear:'wing',launch:'sail',time:'dawn'};
    setSetup(wing);
    const remembered=getSetup();
    for(const rider of locals){
      const special=fixedRig(rider);
      if(special)setSetup(special);
      const s=makeRide(false,rider);
      const {gear,launch}=special??wing;
      assert.equal(s.gear,gear);
      assert.equal(s.launchMode,launch);
      assert.deepEqual(getSetup(site,true),remembered,'restore the board after a fixed rig');
      setSetup(remembered);
    }
    const boards=site.open?['tow']:['paddle','tow'];
    const legal={body:['swim'],boogie:['paddle'],float:['paddle'],surf:boards,wing:['sail','tow'],foil:boards,invalid:[]};
    for(const [gear,choices] of Object.entries(legal)){
      assert.deepEqual(allowedLaunches(site,gear),choices);
      for(const launch of ['swim','tow','paddle','sail']){
        const accepted=choices.includes(launch);
        setSetup({gear,launch,time:'day'},true);
        const s=getSetup(),expected=accepted?{gear,launch}:defaultSetup(site);
        assert.deepEqual([s.gear,s.launch],[expected.gear,expected.launch]);
        cases++;
      }
    }
    setSetup(remembered);
    if(site.open){
      setSetup({...wing,weather:{wind:99,waves:-1,period:1,current:-10,angle:190}});
      assert.deepEqual(getSetup().weather,{wind:40,waves:0,period:4,current:-4,angle:180});
    }
  }
  console.log('Saved settings and launch combinations passed',cases);
}finally{
  if(original)Object.defineProperty(globalThis,'localStorage',original);
  else delete globalThis.localStorage;
}
