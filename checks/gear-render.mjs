// Geometry and rig checks using the shipped Three bundle without WebGL.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {gearArt} from '../gear-art.js';
import {stockDesign,foilFields} from '../design.js';

const stub=()=>{};
const context=new Proxy({},{
  get:(target,key)=>key in target?target[key]:key==='createLinearGradient'?()=>({addColorStop:stub}):stub
});
globalThis.Path2D=class {};
globalThis.document={createElement:()=>({getContext:()=>context})};

const V=(...a)=>new T.Vector3(...a);
function makeRig(name='Uncle Doug'){
  const group=new T.Group(),board=new T.Group(),body=new T.Group(),chest=new T.Group();
  const head=new T.Group(),deck=new T.Group(),leash=new T.Group();
  group.name=name;
  group.scale.z=-1;
  group.add(board,body);
  board.add(deck,leash);
  body.add(chest,head);
  head.position.set(0,.54,.02);
  const limbs=[-1,1].map(s=>{
    const upper=new T.Group(),lower=new T.Group(),hand=new T.Group(),skin=new T.Mesh();
    skin.morphTargetInfluences=[0];
    hand.add(skin);body.add(upper,lower,hand);
    return {s,upper,lower,hand};
  });
  return {rig:{group,board,body,chest,head,deck,leash,limbs,hull:{foil:false}}};
}
function fixture(factory=gearArt){
  const scene=new T.Scene(),gear=factory(scene),doug=makeRig();
  scene.add(doug.rig.group);
  const ride={foil:true,wing:true,open:true,stand:1,t:2,elapsed:2,wingTravel:.9,
    handedness:1,footSide:1,flagFraction:0,apparentVector:V(8,0,1),speed:6,board:{},gap:.3};
  function draw(design,props={},other=doug){
    other.rig.body.position.y=0;
    other.rig.chest.quaternion.identity();
    Object.assign(ride,props);
    ride.board={design};
    gear.update(ride,other);
    return {board:other.rig.board.children.find(mesh=>mesh.name.startsWith('Foil board')),
      wing:scene.getObjectByName('Hand wing'),marks:scene.getObjectByName('Wing telltales and tip trails')};
  }
  return {scene,gear,doug,draw};
}
// The stock front and canopy, as well as custom ones, must now match
// their labeled areas. Byte equality against the old oversized front is
// archived separately. Exact geometry restoration is required on reset.
const bench=fixture();
const {board,wing,marks}=bench.draw();
const boardPositions=board.geometry.attributes.position.array.slice();
const boardNormals=board.geometry.attributes.normal.array.slice();
const material=board.material,texture=board.material.map,wingGeometry=wing.children.map(w=>w.geometry);
const vertices=board.geometry.attributes.position;
const spanSteps=48,ringSteps=16,ring=ringSteps+1;
const frontStart=vertices.count-2*(spanSteps+1)*ring;
const tailStart=frontStart+(spanSteps+1)*ring;
const mastStart=frontStart-18-41*ring;
const keel=.07;

function near(value,expected,tolerance=2e-6){
  assert(Math.abs(value-expected)<=tolerance,{value,expected,tolerance});
}
function bladeSize(begin){
  const station=i=>begin+i*ring;
  const chord=k=>vertices.getX(k)-vertices.getX(k+ringSteps/2);
  let area=0;
  for(let i=1;i<=spanSteps;i++){
    const a=station(i-1),b=station(i);
    area+=(chord(a)+chord(b))*.5*(vertices.getZ(b)-vertices.getZ(a));
  }
  return {span:vertices.getZ(station(spanSteps))-vertices.getZ(station(0)),area};
}
const chordAngle=k=>Math.atan2(vertices.getY(k)-vertices.getY(k+ringSteps/2),
  vertices.getX(k)-vertices.getX(k+ringSteps/2));
const stockTail=chordAngle(tailStart+spanSteps/2*ring);
const frontPhysical=design=>{
  const area=(design.frontArea??stockDesign.frontArea)/10000;
  const aspect=design.aspect??stockDesign.aspect;
  const rendered=bladeSize(frontStart);
  near(rendered.area,area);
  near(rendered.span,Math.sqrt(area*aspect));
  near(rendered.span**2/rendered.area,aspect,5e-6);
};
function textileArea(){
  const a=V(),b=V(),c=V();
  let area=0;
  for(const {geometry:{index,attributes:{position}}} of [wing.children[0],wing.children[2]]){
    for(let i=0;i<index.count;i+=3){
      a.fromBufferAttribute(position,index.getX(i));
      b.fromBufferAttribute(position,index.getX(i+1)).sub(a);
      c.fromBufferAttribute(position,index.getX(i+2)).sub(a);
      area+=.5*b.multiply(wing.scale).cross(c.multiply(wing.scale)).length();
    }
  }
  return area;
}

const measuredStock={front:bladeSize(frontStart),cloth:textileArea()};
function checkTelltales(){
  const roots=[V(-.925,.594,-1.695),V(-.925,.594,1.695),V(-1.175,.171,0)];
  const p=marks.geometry.attributes.position;
  for(let i=0;i<roots.length;i++){
    const point=wing.localToWorld(roots[i]);
    near(V(p.getX(i*30),p.getY(i*30),p.getZ(i*30)).distanceTo(point),0);
  }
}
function gripX(limb){
  return wing.worldToLocal(bench.doug.rig.body.localToWorld(limb.hand.position.clone())).x;
}

near(wing.scale.x,1);frontPhysical(stockDesign);near(textileArea(),stockDesign.wing);checkTelltales();
const custom={frontArea:1650,aspect:9,tailAngle:-2.5,mast:102,wing:6.8};
bench.draw(custom);
frontPhysical(custom);
near(-vertices.getY(mastStart+40*ring)-keel,custom.mast/100);
near((chordAngle(tailStart+spanSteps/2*ring)-stockTail)*180/Math.PI,
  custom.tailAngle-stockDesign.tailAngle,1e-4);
near(bladeSize(tailStart).span,.43);
near(textileArea(),custom.wing);
checkTelltales();
for(const limb of bench.doug.rig.limbs)near(gripX(limb),.248*limb.s);
bench.draw(custom,{flagFraction:1});
near(gripX(bench.doug.rig.limbs.find(l=>l.s===1)),.808);
checkTelltales();
bench.draw(custom,{flagFraction:0,wingTravel:-.9});
for(const limb of bench.doug.rig.limbs)near(gripX(limb),-.248*limb.s);
checkTelltales();

for(const design of [{frontArea:1800},{aspect:5},{frontArea:850,aspect:10}]){
  bench.draw(design);
  frontPhysical(design);
  near(textileArea(),stockDesign.wing);
  near(chordAngle(tailStart+spanSteps/2*ring),stockTail);
  near(-vertices.getY(mastStart+40*ring)-keel,.85);
}
bench.draw({wing:3.5});
near(textileArea(),3.5);
bench.draw({mast:60,tailAngle:1});
near(-vertices.getY(mastStart+40*ring)-keel,.6);
near((chordAngle(tailStart+spanSteps/2*ring)-stockTail)*180/Math.PI,
  1-stockDesign.tailAngle,1e-4);
near(bladeSize(frontStart).area,measuredStock.front.area);
bench.draw({frontArea:2300,aspect:Infinity,mast:NaN});
frontPhysical({frontArea:foilFields.frontArea[1]});

const bounds=board.geometry.boundingSphere.radius;
assert(Number.isFinite(bounds)&&bounds>0);
const alternate=makeRig('Elsa');
bench.scene.add(alternate.rig.group);
let changes=0;
for(let i=0;i<40;i++){
  bench.draw(custom);
  const fresh=bench.draw({frontArea:1650,aspect:9,tailAngle:-2.5,mast:102,wing:6.8});
  assert.equal(fresh.board,board);
  assert.equal(fresh.wing,wing);
  assert.equal(fresh.marks,marks);
  assert.equal(board.material,material);
  assert.equal(board.material.map,texture);
  assert.equal(board.geometry.attributes.position,vertices);
  wing.children.forEach((w,j)=>assert.equal(w.geometry,wingGeometry[j]));
  bench.draw(undefined,{foil:false,wing:false});
  assert.equal(board.parent,null);
  assert.equal(bench.doug.rig.deck.visible,true);
  assert.equal(wing.visible,false);
  assert.equal(marks.visible,false);
  const moved=bench.draw(undefined,{foil:true,wing:true},alternate);
  assert.equal(moved.board,board);
  assert.equal(moved.wing,wing);
  assert.deepEqual(vertices.array,boardPositions);
  assert.deepEqual(board.geometry.attributes.normal.array,boardNormals);
  assert.equal(board.name,'Foil board · 85 cm mast');
  changes++;
}
bench.draw(stockDesign);
assert.deepEqual(vertices.array,boardPositions);
near(textileArea(),stockDesign.wing);
let count=0;
bench.scene.traverse(o=>{if(o.name==='Wing telltales and tip trails')count++});
assert.equal(count,1);
console.log(JSON.stringify({measuredStock,custom,gearChangeCycles:changes,
  stockMatch:true,stocksRestored:true,telltaleAndGripChecks:true},null,2));
