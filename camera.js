import * as T from './vendor/three.module.min.js';
import {clamp,mix} from './math.js';
import {activeBreak} from './breaks.js';
import {seaHeight,primarySwell} from './conditions.js';
import {smooth,section,slopeAt,reflectionX,runAt} from './shape.js';

// A spring for each boom coordinate. Solve a critically damped step
// analytically for a fixed target so the response also works at low FPS.
function followAxis(rate,limit=Infinity){
  let value=0,v=0;
  return (target,dt,cut)=>{
    if(cut){v=0;return value=target}
    const error=value-target,decay=Math.exp(-rate*dt),j=v+rate*error;
    v=clamp((v-rate*j*dt)*decay,-limit,limit);
    const next=target+(error+j*dt)*decay;
    if(dt>0)value+=clamp(next-value,-limit*dt,limit*dt);
    return value;
  };
}

// Leave room for the result card. The active game canvas is mirrored
// on right-hand breaks, including the view into the underwater camera.
export function frameResult(camera,hand){
  if(typeof innerWidth==='undefined')return;
  const w=innerWidth,h=innerHeight,portrait=h>=w;
  // On a short phone the result actions move beside the stats. Keep
  // the resting rider in the middle of the remaining view.
  const panel=h<=300?clamp(410/w,.50,.65):h<=380?Math.max(.50,278/w):.50;
  const offset=.23+.5*(panel-.50);
  camera.setViewOffset(w,h,portrait?0:-offset*w*hand,portrait?.27*h:0,w,h);
}
// Two distances along the same sailing line. A small windward offset
// leaves the patch of water straight ahead beside the sail. Follow yaw
// independently of tack, so changing hands never turns the horizon.
function wingCamera(camera,waterAt){
  const track=followAxis(11,2.6),side=followAxis(6.5,2.3);
  const vertical=followAxis(13),bank=followAxis(15,2.6);
  const look=new T.Vector3();
  let prior,turn;
  return (s,mode,dt,p,windSide)=>{
    const cut=s!==prior,wide=mode===0,profile=mode===2,reverse=mode===3;
    prior=s;
    const narrow=clamp((1.1-camera.aspect)/.66);
    if(cut)turn=s.turn;
    turn+=Math.atan2(Math.sin(s.turn-turn),Math.cos(s.turn-turn));
    const course=track(turn,dt,cut);
    const tack=side(windSide??1,dt,cut);
    const range=(profile?5.55:wide?9.1:5.9)*(1+.48*narrow);
    // Reverse chase leads the nose at mast height. Mirror only the
    // fore-aft offset, so the sail stays on the far side of the rider.
    const bearing=course+(reverse?Math.PI:0)+tack*(profile?1.15:reverse?-.23:.19-.062*narrow);
    const ahead=profile?.46:reverse?-.66:range*.59;
    const y=s.open?vertical(p.y,dt,cut):p.y;
    const eye=camera.position;
    eye.set(-range*Math.cos(bearing),range*(profile?.065:wide?.16:reverse?.067:.095),range*Math.sin(bearing));
    look.set(ahead*Math.cos(course),profile||reverse?.95:range*.14,-ahead*Math.sin(course));
    if(!s.open){
      // Rotate the boom up the face when descending. Fade back to a
      // level reference over the crest, where the deck is free in air.
      const r=section(0,s,true,true);
      const slope=s.kick||s.backside?0:Math.asin(slopeAt(s.a,r).sine);
      const angle=bank(slope,dt,cut);
      const c=Math.cos(angle),b=Math.sin(angle);
      eye.set(eye.x,eye.y*c-eye.z*b,eye.y*b+eye.z*c);
      look.set(look.x,look.y*c-look.z*b,look.y*b+look.z*c);
    }
    // The nose camera can dip into the trough as the face curves away
    // from its tangent. Sample the lower sheet under the boom, leaving
    // the overhanging lip out of this clearance test.
    if(s.open||reverse){
      let floor=-Infinity;
      for(let i=2;i<=10;i++){
        const u=i/10;
        const h=s.open?seaHeight(s.position.x+eye.x*u,s.position.z+eye.z*u,s.elapsed,s.weather):
          waterAt(eye.x*u,p.z+eye.z*u);
        floor=Math.max(floor,p.y+(h-p.y)/u+.34-y);
      }
      eye.y+=.5*(floor-eye.y+Math.hypot(eye.y-floor,.18));
    }
    eye.z+=p.z;look.z+=p.z;
    eye.y+=y;look.y+=y;
    camera.fov=(wide?57:profile?56:60)+10*narrow;
    camera.lookAt(look);
    camera.updateProjectionMatrix();
  };
}

// A fixed photographer's side of the peak, just as in the surf wide
// view. Track the refracted dominant wave, independent of board yaw,
// short chop, wing side, and current-induced ground track.
function swellCamera(camera){
  const bearing=followAxis(4,.9),height=followAxis(5),clear=followAxis(8);
  let prior,angle;
  return (s,dt,p,enter)=>{
    const cut=enter||s!==prior;
    prior=s;
    const wave=primarySwell(s.weather,s.position.x,s.position.z);
    const theta=Math.atan2(wave.z,wave.x);
    if(cut)angle=theta;
    else angle+=Math.atan2(Math.sin(theta-angle),Math.cos(theta-angle));
    // Look back towards the incoming swell from a little way down
    // the crest. A stable side angle keeps the next ridge visible.
    const az=bearing(angle,dt,cut)-.53;
    const portrait=clamp((1.14-camera.aspect)/.64);
    const range=((s.wing?10:8.6)+s.weather.waves*.94)*(1+.34*portrait);
    const x=range*Math.cos(az),z=range*Math.sin(az);
    const y=height(p.y,dt,cut),target=y+(s.wing?1.08:.72);
    const base=y+(s.foil?range*.105+.20*s.weather.waves:range*.19+.46*s.weather.waves);
    // Keep a sightline down to the deck when a second crest passes
    // between lens and rider. Release the boom gradually as it passes.
    let floor=base;
    for(let i=2;i<=12;i++){
      const u=i/12;
      const h=seaHeight(s.position.x+x*u,s.position.z+z*u,s.elapsed,s.weather);
      floor=Math.max(floor,p.y+(h-p.y)/u+.34);
    }
    camera.position.set(x,Math.max(floor,clear(floor,dt,cut)),p.z+z);
    camera.fov=49+10*portrait;
    camera.lookAt(0,target,p.z);
    camera.updateProjectionMatrix();
  };
}

export function ridingCamera(camera,waterAt){
  const sail=wingCamera(camera,waterAt),swell=swellCamera(camera);
  let watchingSwell=false;
  // Translate with the board. Swing around the tracking point without
  // copying short steering, lip and turbulence transients to the lens.
  const yaw=followAxis(4.3,1.2),pitch=followAxis(4.5,.94),shoulder=followAxis(6,1.5);
  const zoom=followAxis(13),radius=followAxis(15),boom=new T.Vector3();
  const liftOff=followAxis(16,3.8),crown=followAxis(15,4),squeeze=followAxis(19,5);
  let priorMode;
  const anchor=new T.Vector3(),aim=new T.Vector3();
  const inside=new T.Vector3();
  let previous=null,tube=0,wall=0,member=0;
  return function follow(s,mode,dt,p,windSide=s.wingSide){
    const wasSwell=watchingSwell;
    watchingSwell=s.open&&s.stage!=='preview'&&mode===(s.wing?4:3);
    if(watchingSwell)return swell(s,dt,p,!wasSwell);
    if(s.wing&&s.stage!=='preview')return sail(s,mode,dt,p,windSide);
    if(s.open){
      const cut=previous!==s;
      previous=s;
      const preview=s.stage==='preview',narrow=clamp((1.1-camera.aspect)/.66);
      // Look over the windward shoulder so the rider stays between
      // the lens and the hand wing. Ease across the tail on a jibe.
      const course=yaw(s.turn,dt,cut);
      const low=s.foil&&!preview;
      const angle=mode===2?1.3:mode===1?.46:.76;
      const side=s.wing?shoulder((windSide??1)*angle,dt,cut):
        low?angle:mode===2?1.3:mode===1?.17:.39;
      // The float sits low. The shoulder view looks back over the
      // drink side to show her expression and the sip.
      const portrait=s.float&&mode===2&&!preview;
      const range=(portrait?3.65:preview?6.3:mode===0?8.3:5.6)*(1+.45*narrow);
      const bearing=course+(portrait?-s.handedness*2.28:side+(preview?3.5:0));
      const y=pitch(p.y,dt,cut);
      camera.position.set(-range*Math.cos(bearing),y+range*(preview?.28:mode===1?.32:.41),range*Math.sin(bearing));
      if(low){
        // Sight along the foil board instead of down through its deck.
        // Use the same boom afloat or flying, with no switch at takeoff.
        const eye=camera.position;
        const raised=y+range*(mode===0?.105:mode===1?.070:.065);
        // A crest between us and the board needs a steeper sightline.
        // Project its height back up the ray to the lens. The clearance
        // allowance tapers down to zero at the board, not at the eye.
        let floor=-Infinity;
        for(let i=2;i<=10;i++){
          const u=i/10;
          const h=seaHeight(s.position.x+eye.x*u,s.position.z+eye.z*u,s.elapsed,s.weather);
          floor=Math.max(floor,p.y+(h-p.y)/u+.34);
        }
        eye.y=.5*(raised+floor+Math.hypot(raised-floor,.18));
      }
      const look=preview||portrait?0:low?.8:1.1;
      // Include the overhead wing without lifting the lens off the mast.
      camera.fov=51+10*narrow+(low&&s.wing&&mode!==0?5:0);
      camera.lookAt(look*Math.cos(course),y+(portrait?.52:preview?1.24:low?(s.wing?.99:.77):1.03),-look*Math.sin(course));
      camera.updateProjectionMatrix();
      return;
    }
    let clearance=0;
    const wide=mode===0,front=mode!==1,waterline=mode===3,aerial=mode===4;
    const reset=previous!==s;
    const portrait=clamp((1.14-camera.aspect)/.64);
    // Use ground track in wave axes. Leave the board free to yaw
    // around the rider during a slide or a spin without panning with it.
    const vx=s.velocity?.x||0,vz=s.velocity?.z||0;
    const speed=Math.hypot(vx,vz),moving=smooth(speed/5);
    const downTrack=vz/Math.max(speed,.001);
    const downhill=front?-Math.sin(s.turn):mix(-Math.sin(s.turn),downTrack,moving);
    const descent=smooth((Math.asin(clamp(downhill,-1,1))-.07)/1.08)*(1-s.developed*.94);
    // During free flight track the board, not the rapid change in
    // body height on a grab. Resume posture framing after touchdown.
    const air=s.kick?1:s.landedAt?1-smooth((s.elapsed-s.landedAt)/.52):0;
    const framingStand=mix(s.stand,1,air);
    const landing=1-framingStand;
    const over=descent*.83+.17*landing;
    const dist=1+portrait*.34;
    const eyeY=mix(1.26,2.43,over)+.32*portrait;
    const eyeZ=front?mix(4,3,over):mix(2.67,-.62,over);
    const targetZ=front?0:mix(1.18,.18,portrait);
    const targetY=mix(1.2,.45,over);
    // The new trough is a wavelength away, not a camera move.
    if(reset||member!==s.series)anchor.copy(p);
    member=s.series;
    anchor.lerp(p,1-Math.exp(-19*dt));
    previous=s;
    camera.fov=65+portrait*11+1.2*(s.trim||0);
    camera.position.set((front?5:-4.1-over*.56)*dist,anchor.y+eyeY*dist,anchor.z+eyeZ*dist);
    aim.set(0,anchor.y+targetY,anchor.z+targetZ);
    const site=activeBreak();
    const r=section(0,s,true);
    // Keep the framing steady as short reflected peaks pass under Doug.
    if(reset)wall=2*r.h;
    else wall=mix(wall,2*r.h,1-Math.exp(-1.9*dt));
    const altitude=clamp(anchor.y/Math.max(1,wall));
    if(aerial){
      // Fixed azimuth over the shoulder keeps shore and the wake in
      // view. Scale the boom with the set instead of individual chops.
      const range=(10+.38*wall)*dist;
      camera.position.set(-.26*range,anchor.y+range,anchor.z+.54*range);
      aim.set(site.shoreward?0:1.65,anchor.y+.3,anchor.z);
      camera.fov=54+8*portrait;
    }else if(waterline){
      // A photographer low on the shoulder looking along the pocket.
      // Follow the rider up the wall but let them rise above the lens.
      camera.position.set(4.45*dist,anchor.y+.37-1.85*altitude,anchor.z+2.08*dist);
      aim.set(0,anchor.y+.86*framingStand+.12,anchor.z);
      camera.fov=54+9*portrait;
    }else if(wide&&site.id==='nazare'){
      // Start with both shoulders and the full peak above the drop.
      // Track the rider closer as the whitewater chases onto the flats.
      // Once over the back, the camera and its aim follow that water.
      const reveal=1-smooth((s.elapsed-(s.lead||0)-8)/5);
      const behind=smooth((s.a-1.68)/1.47)*(1-reveal);
      const approach=1-Math.exp(-s.elapsed*site.advance/83);
      const range=161-83*approach+Math.max(0,anchor.z-r.rz);
      const eye=mix(r.rz+range,anchor.z+45,behind);
      const y=11+.17*wall-4*behind;
      const crown=section(-s.pocket,s,true);
      const crestZ=r.rz-runAt(Math.PI,r);
      // Leave space above the incoming ridge. Continuously zooming to
      // its instantaneous height hides the build and pushes the rider
      // into the top-left controls, especially from a tow start.
      const framing=Math.max(wall,2*crown.h*reveal);
      const headroom=.57*reveal*Math.max(0,site.meters-framing);
      const top=Math.atan2(framing+headroom+4.4-y,range+r.rz-crestZ);
      const base=Math.atan2(-5.2-y,range);
      const rider=Math.atan2(anchor.y+.85-y,eye-anchor.z);
      const track=mix(mix(.22,.85,1-smooth(altitude/.56)),.06,reveal);
      const center=mix((top+base)/2,rider,mix(track,1,behind));
      const angle=Math.max(center,rider-.136*(top-base));
      const lead=mix(3.6*Math.tanh((s.vx||0)/12),-clamp(s.pocket,-23,23)*.5,reveal)*(1-.82*portrait);
      const margin=3.7*Math.abs(rider-angle);
      camera.position.set(0,y,eye);
      aim.set(lead,y+Math.tan(angle)*(eye-anchor.z),anchor.z);
      const runout=smooth((anchor.z-r.rz+7)/39);
      camera.fov=mix(Math.max(11,margin*180/Math.PI,(top-base)*180/Math.PI*(1.02+.12*portrait)*(1-.29*runout)*(1+.13*reveal)),17+7*portrait,behind);
    }else if(wide&&site.width){
      // Stand clear of the trough. Keep the sightline close to the
      // waterline near the bottom so a high crest towers over the rider.
      // Frame a large wave in metres, with room for the breaking peak.
      const big=smooth((wall-11)/13),mature=s.developed;
      const range=(12+.82*wall+portrait*2.2)*(1-.09*smooth(-s.a/.9));
      const azimuth=mix(.94,.59,mature)+big*.12+portrait*.16;
      const y=mix(.67,.32,mature)*wall+1.4+altitude*2+portrait;
      camera.position.set(range*Math.cos(azimuth),y,anchor.z+range*Math.sin(azimuth));
      aim.set(0,mix(anchor.y+.75,wall*.48+.6,.61-.085*big*(1-altitude)),anchor.z+range*(.093-.05*portrait));
      camera.fov=50+portrait*11;
    }else if(wide){
      // Start outside the lip. Frame the crest and trough together,
      // and let the descent move the surfer through the frame.
      const mature=s.developed, d=portrait*5;
      const farOut=smooth(-s.a/1.1);
      const y=s.height*(.376+.05*mature)+anchor.y*.175-1.3*farOut;
      camera.position.set(16.6+d+4.2*mature, mix(9.4,4.62,mature)+d*.5, 8.4+5.1*mature+anchor.z*.365+d+farOut*(3+.26*anchor.z));
      aim.set(-.15,y,anchor.z*.79+1.1);
      // A long unpowered glide can now carry the board well beyond the
      // trough. Follow that excess travel, especially on narrow screens.
      const beyond=Math.max(0,anchor.z-mix(20,10,portrait));
      camera.position.z+=.375*beyond;
      aim.z+=.21*beyond;
      camera.fov=52+portrait*10;
    }

    if(!aerial&&s.stage!=='preview'&&!(wide&&site.id==='nazare')){
      const barrel=site.width?smooth((r.shape-.38)/.33):1;
      if(!front&&site.width){
        // Chase down the slope, lifting the lens over the high shoulder
        // and aiming toward the trough while a full drop lies ahead.
        const down=smooth((downhill-.12)/.68);
        const along=down*smooth(altitude/.78)*(1-smooth((s.a-2.44)/.55));
        const steep=slopeAt(s.a,r).sine;
        camera.position.lerp(inside.set(-2.8*dist,
          anchor.y+(3.05+2.3*steep)*dist,
          anchor.z+(-3.55+3.15*steep)*dist),along);
        aim.y-=along*.47;
        aim.z+=along*.41;
      }
      // Use the smooth break envelope for the orbit. The ripple phase
      // should never rotate the lens. Stay wide on an unbroken shoulder.
      const depth=barrel*smooth((10.6-s.pocket)/11)*smooth((s.developed-.68)/.31)
        *smooth((s.a+.89)/.51)*smooth((3.05-s.a)/.8);
      if(reset)tube=depth;
      tube+=clamp((depth-tube)*(1-Math.exp(-6*dt)),-1.3*dt,1.3*dt);
      if(tube>.0001){
        const eye=camera.position;
        const radius=Math.hypot(eye.x,eye.z-anchor.z);
        const azimuth=Math.atan2(eye.z-anchor.z,Math.abs(eye.x));
        // First frame the lip beside the rider, then look along the
        // tunnel. Orbit on the selected side so steering stays legible.
        const angle=mix(azimuth,wide ? .36 : front ? .51 : .40,tube)+.20*Math.sin(Math.PI*tube);
        const range=radius*((wide?8.6:front?5.3:5.4)*dist/radius)**(1-(1-tube)**1.45);
        const inZ=range*Math.sin(angle);
        const targetHeight=anchor.y+(wide ? 1.35 : front ? .95 : .8);
        eye.set((front?1:-1)*range*Math.cos(angle),
          mix(eye.y,Math.min(1.26*r.h,targetHeight),tube),
          anchor.z+inZ);
        aim.lerp(inside.set(0,anchor.y+(wide?1.68:1.1),
          anchor.z+(wide ? 1.4 : front ? .47 : 1.06)*(1-.65*portrait)),tube);
        camera.fov=mix(camera.fov,(wide?61:68)+portrait*10,tube);
      }

      // Near the trough the descending curtain lies between the board
      // and an ordinary outside view. Track down the open core instead.
      const jetDistance=s.pocket+(site.width ? .78*Math.min(0,camera.position.x) : 0);
      const bottom=barrel*smooth((s.developed-.74)/.16)*smooth((9-jetDistance)/4)
        *smooth((s.a+(wide?1.25:1.1))/(wide ? .58 : .54));
      // Estimate the landing point from crest setback and the jet's
      // forward reach. Leave a margin before the falling sheet.
      const setback=Math.PI*r.width*(1-r.shape);
      const innerZ=site.width ? clamp(1.58*r.rz-setback,.8*r.rz,1.25*r.rz) : 1.25*r.rz;
      clearance=bottom;
      if(camera.position.z>innerZ)camera.position.z=mix(camera.position.z,innerZ,bottom);
      // On a high line, duck under the lip. The trailing camera must
      // also swing out around the bank on the steeper side of the wave.
      if(front){
        const roof=barrel*smooth((s.a-1.65)/.65)*smooth((18-s.pocket)/6)*smooth((s.developed-.45)/.45);
        camera.position.y-=(wide?2.5*portrait:3.2)*roof;
      }else{
        const high=(site.width?smooth((r.shape-.2)/.35):1)*smooth((s.a-1.2)/.95)*smooth((s.developed-.31)/.43);
        camera.position.x*=1-(site.width ? .64 : .48)*high;
        camera.position.z+=(site.width?Math.min(2.7,r.rz*.31):2.7)*dist*high;
        camera.position.y-=(1.4+.85*portrait)*high;
      }
    }
    // Restrict the camera boom to the open core of smaller curls.
    // A narrow portrait view normally backs up farther to frame Doug,
    // which can put the eye through the roof of a short breaking wave.
    if(!aerial&&s.stage!=='preview'&&!site.shoreward&&!s.backside){
      const small=smooth((8-site.meters)/1.8);
      const compressed=smooth((s.developed-.45)/.36)*smooth((17-s.pocket)/8)
        *smooth((s.a+1.1)/.7)*(1-smooth((s.a-1.52)/.78));
      const keep=compressed*Math.max(small,site.id==='jaws'&&wide ? .72 : 0,(site.id==='mavericks'||site.id==='jaws')&&!front ? .7 : 0);
      if(keep>0){
        const reach=front&&wide?5.5:3.75;
        const side=.54-1.69*smooth((1.5-s.pocket)/5)*smooth((.93-s.a)/.42);
        camera.position.lerp(inside.set((front?1:-1)*reach*(1+portrait*.18),
          anchor.y+1.24,anchor.z+side),keep);
        aim.lerp(inside.set(0,anchor.y+.97,anchor.z+.25),keep);
        camera.fov=mix(camera.fov,66+portrait*13,keep);
        clearance=Math.max(clearance,keep);
      }
    }
    // Keep the closing peak in the frame. The second lip falls
    // from the opposite side, so pass under it looking along the face.
    if(!aerial&&site.id==='wedge'&&front&&s.stage!=='preview'){
      const seam=reflectionX(s);
      const pair=smooth((65-seam)/34)*smooth((seam+18)/20)*s.developed;
      const cover=smooth((36-seam)/21)*smooth((seam+23)/15)*s.developed;
      if(wide){
        camera.position.lerp(inside.set(6,10+portrait,anchor.z+24),pair);
        aim.x+=4.8*pair*(1-portrait*.85);
        aim.y+=.65*pair;
        camera.fov+=pair*4;
      }
      camera.position.lerp(inside.set(wide?6:4.25,anchor.y+1.8,anchor.z+1.4),cover);
      aim.lerp(inside.set(0,anchor.y+1.09,anchor.z+.4),cover);
      camera.fov=mix(camera.fov,68+portrait*9,cover);
      const exit=smooth((s.a-1.55)/1.16)*pair;
      camera.position.lerp(inside.set(7.5*dist,anchor.y+3.6,anchor.z+6.2*dist),exit);
      aim.lerp(inside.set(0,anchor.y+.48,anchor.z+.5),exit);
      camera.fov=mix(camera.fov,58+portrait*9,exit);
    }
    // Arc out over the shoulder in flight. Follow the board onto the
    // offshore slope from above, independent of the curling face below.
    const returnBlend=s.returnAt?1-smooth((s.elapsed-s.returnAt)/.64):0;
    if(!aerial&&(s.kick||s.backside||returnBlend)){
      const blend=(s.kick||s.backside?1:returnBlend)*smooth(s.launch?(s.elapsed-s.launch)/.69:(s.elapsed-s.backAt)/.92);
      const range=dist*(wide?1.15:1);
      camera.position.lerp(inside.set((front?4.85:-4.7)*range,anchor.y+2.62*range,
        anchor.z-2.2*range),blend);
      aim.lerp(inside.set(0,anchor.y+.39+.44*framingStand,anchor.z),blend);
      camera.fov=mix(camera.fov,54+portrait*12,blend);
      clearance*=1-blend;
    }
    if(!front){
      const limitZ=camera.position.z;
      const cut=reset||priorMode!==mode;
      boom.subVectors(camera.position,aim);
      // Blend unit directions instead of angles. Keep a majority share
      // for the wave so a reversal cannot flip the camera. The barrel
      // clearance takes priority when the lens needs the open core.
      const share=.36*moving*(1-clearance)*(1-tube);
      const span=Math.hypot(boom.x,boom.z)/Math.max(speed,.001);
      const bearing=Math.atan2(mix(boom.z,-vz*span,share),mix(-boom.x,vx*span,share));
      const angle=yaw(bearing,dt,cut);
      const tilt=pitch(Math.atan2(boom.y,Math.hypot(boom.x,boom.z)),dt,cut);
      // The last few metres on a trailing boom can cross the
      // falling lip even when the rider is already on the flats.
      // Compress the extra portrait range near the breaking section.
      const curtain=smooth((14-s.pocket)/6)*smooth((s.developed-.52)/.34);
      const narrow=portrait*curtain;
      const length=radius(boom.length()*(1-.22*narrow),dt,cut),flat=length*Math.cos(tilt);
      camera.position.set(-flat*Math.cos(angle),length*Math.sin(tilt),flat*Math.sin(angle)).add(aim);
      // Move the eye and its target together to clear a descending
      // curtain. This keeps the smoothed sight direction unchanged.
      const retreat=Math.min(.35+1.33*curtain,Math.max(0,camera.position.z-limitZ)*clearance);
      camera.position.z-=retreat;aim.z-=retreat;
      // A fast kick-out can take the rider through the crest before
      // the trailing boom clears the lip. Swing in on the upward line,
      // then raise the sightline as the board reaches the crest.
      // The chart changes at release. Carry the boom compression,
      // lift and matching field of view smoothly through that change.
      const climb=s.backside||!s.caughtAt&&!s.tow&&!s.wing?0:smooth((s.a-1.38)/.65)*
        (s.kick?1-smooth((s.elapsed-s.launch-.15)/.37):smooth((s.va-.45)/1.25));
      const rising=liftOff(climb,dt,cut);
      const above=crown(smooth((p.y/Math.max(1,2*r.h)-.775)/.078),dt,cut);
      const headroom=.5*narrow*smooth((s.a-1.5)/.55)*(1-rising);
      camera.position.y-=headroom;aim.y-=headroom;
      if(rising){
        const lift=inside.set(0,-.37+.95*above,above*(.65+.38*portrait)).multiplyScalar(rising);
        camera.position.lerp(aim,(.34+.105*portrait)*rising);
        camera.position.add(lift);aim.add(lift);
      }
      camera.fov=zoom(camera.fov+10*narrow,dt,cut)+20*rising;
      // On small shoulders the rider can stand close to the roof.
      // Shorten the trailing sightline on the climb, before the lens
      // cuts the neighbouring curl. Preserve the camera ray.
      const tight=squeeze(s.shoreward||s.kick||s.backside?0:
        smooth((6.6-site.meters)/1.8)*smooth((s.a-1.62)/.42)
          *smooth((2.75-s.a)/.43)*smooth((14-s.pocket)/4)*s.developed,dt,cut);
      camera.position.lerp(aim,.46*tight);
      camera.fov+=tight*17;
    }
    if(s.foil&&s.stage!=='preview'&&!aerial&&!s.kick&&!s.backside){
      // Drop toward mast height on an open face. Keep the tube framing
      // and waterline camera's existing clearance solve below.
      const room=smooth((1.22-s.a)/.94)*(1-Math.max(clearance,tube))*s.stand;
      const eye=camera.position,regular=eye.y;
      let requested=regular-room*(wide?.78:waterline?.12:.38);
      if(!waterline&&waterAt&&requested<regular){
        // Refuse extra lowering when it would hide the deck behind the
        // lower sheet. The rendered-lip probe still runs after framing.
        for(let i=2;i<=10;i++){
          const u=i/10,h=waterAt(eye.x*u,mix(p.z,eye.z,u));
          if(Number.isFinite(h))requested=Math.max(requested,p.y+(h-p.y)/u+.24);
        }
      }
      eye.y=Math.min(regular,requested);
      aim.y-=.42*(regular-eye.y);
    }
    if(wide&&s.tow&&!s.open&&!s.shoreward){
      const strength=s.rope?1:1-smooth((s.elapsed-s.releasedAt)/.95);
      const range=1.24+.45*portrait;
      camera.position.lerp(inside.set(23*range,anchor.y+7*range,anchor.z+4*range),strength);
      aim.lerp(inside.set(4,anchor.y+Math.min(-1.45,(s.rope?.y??-6)*.47),anchor.z+6),strength);
      camera.fov=mix(camera.fov,58+portrait*12,strength);
    }
    // Keep the existing high-angle drop, tow and tube-clearance geometry.
    // Only relax the close views toward the mast on the open lower face.
    if(s.foil&&!wide&&!aerial&&!waterline&&!s.kick&&!s.backside){
      const low=smooth((1.1-s.a)/.9)*(1-clearance)*s.stand;
      camera.position.y-=.44*low;
      aim.y-=.15*low;
    }
    if(waterline&&waterAt){
      let floor=-Infinity;
      const eye=camera.position;
      for(let i=2;i<=10;i++){
        const u=i/10,x=eye.x*u,z=mix(p.z,eye.z,u);
        let h=waterAt(x,z);
        // The lower mesh lookup stops below the crest. On a spilling
        // peak the upper face is single-valued all the way to the lip.
        if(site.shoreward&&!s.backside){
          const col=section(x,s,true,true),run=col.rz+col.shift-z;
          let lo=0,hi=Math.PI;
          for(let j=0;j<11;j++){
            const mid=(lo+hi)/2;
            if(runAt(mid,col)<run)lo=mid;else hi=mid;
          }
          h=Math.max(h,col.h*(1-Math.cos(lo)));
        }
        floor=Math.max(floor,p.y+(h-p.y)/u+.24);
      }
      eye.y+=.5*(floor-eye.y+Math.hypot(eye.y-floor,.15));
    }
    priorMode=mode;
    camera.updateProjectionMatrix();
    camera.lookAt(aim);
  };
}

// A third-person boom can cut a curling sheet twice, even while both the
// lens and the rider look dry. Test the rendered triangles after framing.
// Withdraw along the rider ray to preserve the bearing and screen position.
// Leave genuine cover close to the body to the normal transmission pass.
export function clearSight(camera,limit){
  const focus=new T.Vector3(),boom=new T.Vector3(),ray=new T.Vector3(),axis=new T.Vector3();
  const rotation=new T.Quaternion();
  const lift=followAxis(16,1.18);
  let previous=null,lastMode=-1,fraction=1,elevation=0;
  const probe=v=>limit(focus.x,focus.y,focus.z,v.x,v.y,v.z);
  return (s,mode,dt,chest)=>{
    const cut=previous!==s||lastMode!==mode;
    previous=s;lastMode=mode;
    // A released tow never sets caughtAt. Keep the last frame of a
    // crash continuous, as it also seeds the separate wipeout camera.
    const riding=s.caughtAt||(s.tow&&!s.driver);
    if(s.open||s.wing||s.shoreward||mode===4||!riding){
      fraction=1;elevation=lift(0,dt,true);return;
    }
    chest.localToWorld(focus.set(0,.26,0));
    const eye=camera.position;
    boom.subVectors(eye,focus);
    const distance=boom.length();
    let safe=probe(boom),target=0;
    // A close boom can still sit inside the overturning sheet on the
    // offshore slope. Try a higher ray before zooming below usable range.
    // Only lift the chase on this crossing and during its chart return.
    const crossing=s.backside||s.returnAt&&s.elapsed-s.returnAt<.64;
    if(mode===1&&(crossing||elevation)){
      axis.set(0,1,0).cross(boom).normalize();
      // On a descending ridge the water can reach the lower part of
      // the rider before the torso ray is obstructed. Start a small
      // lift there so the lens has time to swing on the falling face.
      if(crossing&&s.velocity?.y<0&&safe>=.99){
        const low=limit(focus.x,focus.y-.55,focus.z,boom.x,boom.y+.55,boom.z);
        target=.17*smooth((2.65-low*distance)/1.25);
      }
      if(crossing&&safe<1&&safe*distance<3.2){
        // Look for the nearest ray that leaves room for the entire boom.
        // The native ray shortcut for nearly transverse eyes cannot
        // establish clearance. Skip those directions.
        for(let i=1;i<=5;i++){
          const angle=i*.14;
          ray.copy(boom).applyAxisAngle(axis,-angle);
          if(Math.abs(ray.x)<1.1)break;
          if(probe(ray)>=.99){target=angle;break}
        }
      }
      elevation=lift(target,dt,cut);
      if(elevation>1e-4){
        rotation.setFromAxisAngle(axis,-elevation);
        boom.applyQuaternion(rotation);
        eye.copy(focus).add(boom);
        // Rotate the shot about the torso. A lookAt reset would shift
        // the rider's position in frame and undo the existing aim lead.
        camera.quaternion.premultiply(rotation);
        safe=probe(boom);
      }
    }else{
      elevation=lift(0,dt,true);
    }
    // Fast approach and damped return to avoid snapping back to the wide view.
    const recovery=cut?1:1-(1-fraction)*Math.exp(-dt*4);
    // Apply minimum range after damping, even when follow() moves closer.
    const closest=Math.min(1,2.25/distance);
    // A sheet can enter the line of sight at the rider end first.
    // Limit the zoom rate in that case and accept brief real cover.
    const approach=cut?0:fraction-2.7*dt;
    fraction=Math.max(closest,approach,Math.min(safe,recovery));
    if(fraction>.999){fraction=1;return}
    eye.lerp(focus,1-fraction);
    camera.fov+=16*(1-fraction);
    camera.updateProjectionMatrix();
  };
}
