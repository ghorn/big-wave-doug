import {canSurge,surgeChoice,surgeOverride} from './surge-option.js';
import {climate} from './season.js';
import {highFlight,catchesTips,freeDeck,feetOverride,flightOverride,tipOverride} from './conditions.js';
import {showWorkshop} from './workshop.js';
import {hasSets,outerStart} from './arrival.js';
import {designKey,activeDesign} from './design.js';
import {$,buttons} from './dom.js';
import {readSetting,writeSetting,readJSON,writeJSON} from './storage.js';
import {makeLineup,locals} from './lineup.js';
import {getSetup,setSetup,presets,defaultSetup,fixedRig,fixedLaunch,allowedLaunches,weatherBounds} from './conditions.js';
import {rippleMode,rippleRequest} from './ripple-mode.js';
import {rippleAvailable} from './ripple-table.js';
import {canVarySwell} from './swell-selection.js';
import {breaks,activeBreak,setBreak,courseLength} from './breaks.js';
import {wideWingFeedback} from './power.js';
const feet=site=>Math.round(3.28084*site.meters)+' ft';

// Small, original surf travel posters in the same palette as the lineup.
const palm='<path d="M4 69Q12 29 0 0Q17 32 9 69M0 0Q-23 -16 -34 7Q-18 -4 0 0Q-13 0 -14 22Q-7 7 0 0Q-8 -19 -30 -17Q-12 -9 0 0Q8 -24 26 -16Q10 -10 0 0Q22 -12 27 6Q14 -1 0 0Q18 7 18 22Q13 11 0 0"/>';
const bay='M0 93Q28 85 61 94T119 91Q159 85 200 97';
const rider='<g transform="translate(117 54) rotate(-8 21 31)"><path d="M-1 19Q15-13 40 11L42 19Q24 6 2 28Z" fill="#f68736" stroke="#fff3c0" stroke-width="2"/><path d="M1 20Q20 0 41 12" fill="none" stroke="#7f3244" stroke-width="3"/><circle cx="15" cy="20" r="3.2" fill="#062b40"/><path d="M17 23L20 34 14 38 17 43M20 34L26 36 27 42M16 23L26 13M16 24L20 15M7 44L32 42 36 40M19 44V52" fill="none" stroke="#062b40" stroke-width="3"/></g>';
const views={
  jaws:{sky:'#f08d5a',sun:126,ink:'#35596a',
    land:'<path d="M0 22L37 37L59 48L73 42L96 53L121 64L168 57L200 42V88H0Z"/><path fill="#286660" d="M0 39L30 52L50 47L66 53L90 74L131 88H0Z"/><path fill="#153951" d="M0 43L34 55L46 66L85 77L102 88H0Z"/>',
    swell:'M0 37Q65 28 96 50C164 102 155 100 200 105V150H0Z',
    foam:'M0 37Q65 28 96 50C164 102 155 100 200 105',
    front:'<path d="M4 49Q58 36 105 68Q56 46 4 49M5 53Q64 52 110 79Q69 57 5 53" fill="#e1fff8" opacity=".6"/><path d="M47 47Q80 60 109 96" stroke="#fff" stroke-width="1.4"/><path d="M103 94L114 100M108 95L105 91 110 87 108 83" stroke="#112947" stroke-width="2"/>'},
  crissy:{sky:'#8f93b7',sun:108,ink:'#554c75',
    land:'<path d="M0 48L18 41L65 66L123 80L168 48L200 49V89H0Z"/><path d="M0 57L16 53L31 60L42 55L57 63L98 79L150 72L194 65L200 70V88H0Z" fill="#263953"/><path d="M0 69H200M57 24V82M65 24V81M155 24V82M163 24V81" stroke="#c74431" stroke-width="4"/><path d="M0 51Q20 49 57 26H65Q105 86 155 26H163L200 52M57 34H65M57 46H65M57 58H65M155 34H163M155 46H163M155 58H163" fill="none" stroke="#bf372a" stroke-width="2"/><path d="M27 45V68M41 36V68M80 45V68M95 54V68M110 57V68M125 54V68M140 44V68M178 38V68M193 48V68" stroke="#b1372c"/>',
    swell:bay+'V152H0Z',foam:bay,front:rider},
  third:{sky:'#db8073',sun:72,ink:'#755073',
    land:'<path d="M0 64L20 59L42 68L74 53L94 63L111 58L154 39L185 52L200 46V80H0Z"/><path d="M0 74L43 73L71 68L99 71L149 53L182 61L200 53V83H0Z" fill="#45425d"/><path d="M0 66L25 65Q54 64 77 55L89 49Q106 40 131 46L178 61H200M16 66V81M37 64V81M56 61V81M74 57V81M92 49V81M118 45V81M143 50V81M162 56V81M183 61V81" stroke="#272f4f" stroke-width="3" fill="none"/><path d="M0 63L25 62Q54 61 77 52L89 46Q106 37 131 43L178 58H200" stroke="#fff1cd" stroke-width="2" fill="none"/>',
    swell:bay+'V152H0Z',foam:bay,front:rider},
  hookipa:{sky:'#4fb9cf',sun:153,ink:'#287374',
    land:'<path d="M0 32L25 42L36 38L59 51L90 47L142 71L175 65L200 68V84H0Z"/><path d="M0 42L25 54L38 45L60 64L94 54L138 77L172 70L200 74V84H0Z" fill="#83ad67"/><path d="M0 50L65 75L110 79L153 85H0Z" fill="#184255"/><g transform="translate(41 29) scale(.72 .64)">'+palm+'</g><g transform="translate(67 48) scale(-.52 .43)">'+palm+'</g>',
    swell:'M0 98Q30 76 69 95T135 95Q175 79 200 96V152H0Z',foam:'M0 98Q30 76 69 95T135 95Q175 79 200 96',front:rider},
  blacks:{sky:'#e77856',sun:153,ink:'#7f425b',
    land:'<path d="M0 81V22L29 26L45 44L60 42L78 53L102 51L111 65L143 73L157 84Z"/><path d="M0 26L27 29L16 60L38 40L43 50L31 75L61 45L69 54L61 66L82 56L95 56L84 79L109 68L141 78L147 84L0 85Z" fill="#f39451"/><path d="M0 63L42 55L34 66L88 61L74 74L138 77L144 85L0 81Z" fill="#ffc577"/><g fill="#273658" transform="translate(81 19) rotate(-14)"><path d="M0 0Q17 -12 34 1Q17 -3 0 0M14 12l3 -3 5 1 -2 3 -6 1Z"/><path stroke="#273658" stroke-width=".8" fill="none" d="M1 0L17 12L33 1"/></g>',
    swell:'M0 108Q54 111 86 80C108 52 144 72 200 95V152H0Z',foam:'M0 108Q54 111 86 80C108 52 144 72 200 95'},
  swamis:{sky:'#ed9160',sun:140,ink:'#364458',
    land:'<path d="M0 55L31 53L48 57L84 55L96 62L101 75L139 81H0Z"/><path fill="#cf7952" d="M0 65L39 57L87 64L99 78H0Z"/><path fill="#f5bc7f" d="M0 69L47 66L90 71L113 81H0Z"/><g transform="translate(21 8) scale(.69)">'+palm+'</g><g transform="translate(74 20) scale(.55)">'+palm+'</g><g transform="translate(101 13) scale(-.58 .68)">'+palm+'</g><path fill="none" stroke="#43364a" stroke-width="2" d="M97 58L72 68H68L51 78H43V82M83 64V82M64 71V82"/><path d="M30 45H57V55H30Z" fill="#fffae2"/><path d="M39 45Q33 39 43 33Q53 39 47 45Z" fill="#edab26"/>',
    swell:'M0 79Q54 68 103 94T200 103V151H0Z',foam:'M0 79Q54 68 103 94T200 103'},
  teahupoo:{sky:'#6bafca',sun:119,ink:'#22526a',
    land:'<path d="M0 37L18 48L34 24L44 35L51 29L74 55L95 39L107 57L149 79L181 59L200 62V86H0Z"/><path fill="#549988" d="M34 25L41 55L24 74L51 30L58 61L88 81H0Z"/><path fill="#18445a" d="M0 53L16 44L50 70L68 49L99 76L123 81H0Z"/><g transform="translate(17 50) scale(.53)">'+palm+'</g><g transform="translate(33 58) scale(-.36 .4)">'+palm+'</g>',
    swell:'M0 107Q66 109 95 98C138 81 95 52 74 80C83 45 141 49 200 47V151H0Z',foam:'M0 107Q66 109 95 98C138 81 95 52 74 80C83 45 141 49 200 47',
    front:'<path fill="#63e5dba8" d="M106 57Q136 61 181 57L200 55V77Q178 68 137 76Q125 61 106 57Z"/><path d="M107 55Q135 63 200 55" fill="none" stroke="#cfefeb" stroke-width="1.8"/>'},
  nazare:{sky:'#e48455',sun:73,ink:'#663e37',
    land:'<path d="M124 88L130 80L137 65L134 58L155 49L200 51V88ZM142 56V39H194V57Z"/><path fill="#fff4ce" d="M161 40V21H172V40ZM149 45H152V50H149ZM159 45H162V50H159ZM169 45H172V50H169Z"/><path fill="#c64128" d="M158 26V23H160V17L166 13L173 17V23H175V26Z"/>',
    swell:'M0 48Q34 37 67 80Q109 127 200 94V152H0Z',foam:'M0 48Q34 37 67 80Q109 127 200 94'},
  mavericks:{sky:'#7296b3',sun:116,ink:'#464f64',
    land:'<path d="M0 86V38L23 42L28 55L57 63L67 80H119L127 76L133 56L145 45L150 57L153 65L162 68L170 81L188 65L200 70V90Z"/><path fill="#fff7e0" opacity=".52" d="M0 45Q25 36 43 47Q58 41 121 53H0ZM88 26Q143 16 167 21L200 13V31Z"/>',
    swell:'M0 101Q19 119 60 83C101 51 128 111 200 92V152H0Z',foam:'M0 101Q19 119 60 83C101 51 128 111 200 92'},
  wedge:{sky:'#f1746b',sun:114,ink:'#623853',
    land:'<path d="M0 81V68L25 60L40 70L63 67L94 81L119 78L138 68L188 69L200 56V84Z"/><g transform="translate(166 30) scale(.7)">'+palm+'</g><g transform="translate(145 42) scale(.5)">'+palm+'</g>',
    swell:'M0 87Q40 102 99 66Q157 112 200 95V152H0Z',foam:'M0 87Q40 102 99 66Q157 112 200 95',
    front:'<path fill="#213156" d="M0 109L11 102L20 102L31 97L41 102L47 99L57 104L62 100L80 108L119 111L0 116Z"/>'},
  pipeline:{sky:'#59cfc7',sun:58,ink:'#185855',
    land:'<path d="M0 51Q23 58 30 70Q51 66 78 81L200 85V94H0Z"/><g transform="translate(32 18) scale(-.96 .96)">'+palm+'</g>',
    swell:'M0 100Q86 118 106 89C125 62 89 54 81 75C86 40 149 41 200 51V152H0Z',
    foam:'M0 100Q86 118 106 89C125 62 89 54 81 75C86 40 149 41 200 51'}
};
function poster({id,color},prefix=''){
  const {sky,sun,ink,land,swell,foam,front=''}=views[id]||views.blacks;
  return `<svg viewBox="0 0 200 140" aria-hidden="true" preserveAspectRatio="xMidYMid slice" stroke="none">
    <defs>
      <linearGradient id="sky-${prefix}${id}" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="#ffe794"/></linearGradient>
      <linearGradient id="sea-${prefix}${id}" x2="0" y2="1"><stop stop-color="${color}"/><stop offset="1" stop-color="#08406a"/></linearGradient>
    </defs>
    <rect width="200" height="95" fill="url(#sky-${prefix}${id})"/>
    <circle cx="${sun}" cy="58" r="20" fill="#fff9c8"/>
    <g fill="${ink}">${land}</g>
    <path fill="#398299" d="M0 81H200V141H0Z"/>
    <path fill="#fff0b7" opacity=".85" transform="translate(${sun} 81)" d="M-19 0H17L3 2H-19ZM-7 4H25L1 6H-12ZM-28 8H20L-7 11H-24Z"/>
    <path d="${swell}" fill="url(#sea-${prefix}${id})"/>
    <path d="${foam}" fill="none" stroke="#edfff0" stroke-width="5"/>
    <path d="${foam}" transform="translate(0 10)" fill="none" stroke="#d3ffff" opacity=".4" stroke-width="2"/>
    <path d="M0 120Q29 129 88 114T200 113V140H0" fill="#043e5e" opacity=".65"/>
    <path d="M-4 115Q39 130 106 108Q41 132 -4 117M112 128Q144 110 210 119Q141 116 112 128" fill="#feffed"/>
    ${front}
  </svg>`;
}

// Import only known Heave records when following an old local bookmark.
// A repeat visit can improve a score, never erase one or change Classic.
function importHeaveScores(url){
  const prefix='#heave-scores:';
  if(!url.hash.startsWith(prefix))return;
  const records=new URLSearchParams(url.hash.slice(prefix.length));
  url.hash='';
  for(const [stat,value] of records){
    if(!/^(best|time)(?:\.nazare\.(?:210|shore)|\.mavericks(?:\.160)?|\.wedge(?:\.60)?|\.pipeline(?:\.100)?)?$/.test(stat))continue;
    const key='doug.heave.'+stat,prior=Number(readSetting(key)),next=Number(value);
    if(!(next>0&&Number.isFinite(next)))continue;
    if(!(prior>0&&Number.isFinite(prior))||(stat.startsWith('time')?next<prior:next>prior))writeSetting(key,String(next));
  }
}

const gearNames={body:'Bodysurf',boogie:'Boogie board',float:'Pool float',surf:'Surfboard',foil:'Hydrofoil',wing:'Wingfoil'};
const launchNames={swim:'Swim in',paddle:'Paddle in',sail:'Wing start',tow:'Tow in'};
const launchLabel=(gear,launch)=>gear==='float'?'Kick in':launchNames[launch];
/** @type {Array<[keyof typeof weatherBounds, string, number, (value:number)=>string]>} */
const sliders=[
  ['wind','Wind',1,n=>n+' kt'],
  ['angle','Blows toward',1,n=>['←','↖','↑','↗','→','↘','↓','↙'][(Math.round(n/45)+8)%8]+' '+n+'°'],
  ['waves','Swell',.05,n=>n+' m'],
  ['period','Period',1,n=>n+' s'],
  ['current','Current',.1,n=>(n>0?'← ':n<0?'→ ':'')+Math.abs(n).toFixed(1)+' kt']
];
function sameWeather(a,b){
  return sliders.every(([key])=>a[key]===b[key]);
}
function update(site){
  const {gear,launch,weather}=getSetup();
  const course=site.shoreward?'Shoreward':site.hand<0?'Right':'Left';
  const length=courseLength(site);
  document.title='Big Wave Doug • '+site.name;
  $('breakName').textContent=site.name;
  $('waveSize').textContent=site.open?weather.wind+' kt':feet(site);
  $('startDistance').textContent=site.open?weather.waves+' m swell':length+' m · '+course;
  $('rideGoal').textContent=String(length??'');
  $('openSetup').title='Set up your ride · '+site.name+' · '+site.place;
  for(const id of ['rigIcon','rideRigIcon'])$(id).setAttribute('href',gear==='float'?'#i-float':'#i-board');
  $('rigName').textContent=$('rideGear').textContent=gearNames[gear];
  $('launchName').textContent=$('rideLaunch').textContent=launchLabel(gear,launch);
  $('scene').setAttribute('aria-label','3D view of '+gearNames[gear].toLowerCase()+' riding at '+site.name);
}

export function makeBreakPicker({current,audition,onChange,temporaryRider=false,swellOverride=null}){
  const dialog=$('breaks'),confirm=$('confirmBreak'),close=$('cancelBreak');
  const conditions=$('weatherPresets');
  const flight=$('flightLevel'),tips=$('tipDrag'),deckSwitch=$('freeDeck');
  flight.onchange=()=>{draft.deepFlight=flight.value==='deep';refresh()};
  deckSwitch.onchange=()=>{draft.freeDeck=deckSwitch.checked;refresh()};
  tips.onchange=()=>{draft.tipDrag=tips.checked;refresh()};
  const rippleStatus=document.createElement('span');
  rippleStatus.className='rippleStatus';
  rippleStatus.setAttribute('role','status');
  const local=document.createElement('label'),gusts=document.createElement('input');
  local.className='windOption';
  gusts.type='checkbox';gusts.id='localWind';
  const gateOption=document.createElement('label'),field=document.createElement('input');
  gateOption.className='gateOption';
  field.id='gateField';field.type='checkbox';
  gateOption.title='Experimental. Bend the Pacific swell across the Gate using the local depth and current.';
  gateOption.append(field,'2D swell');
  field.onchange=()=>{draft.weather.gateField=field.checked;refresh()};
  const member=$('waveSets'),varied=$('variedSets');
  const swell=$('varySwell'),swellRow=$('swellRow');
  swell.onchange=()=>{draft.varySwell=swell.checked;refresh()};
  const splash=$('highSplash'),splashRow=$('splashRow');
  splash.onchange=()=>{
    if(splash.disabled||splashRow.hidden)return;
    draft.highSplash=splash.checked;refresh();
  };
  const stations=$('startStations'),quick=$('startQuick'),approach=$('startApproach'),outside=$('startOutside');
  for(const station of [quick,approach,outside])station.onchange=()=>{
    draft.startOutside=outside.checked;
    draft.startApproach=approach.checked;
    refresh();
  };
  varied.onchange=()=>{draft.varied=varied.checked;refresh()};
  member.onchange=()=>{draft.sets=member.checked;refresh()};
  const neighbor=$('neighbors');
  neighbor.onchange=()=>{draft.neighbors=neighbor.checked;refresh()};
  const extra=()=>breaks[selected].id==='hookipa'?'reef':'localWind';
  gusts.onchange=()=>{draft.weather[extra()]=gusts.checked;refresh()};
  const gears=buttons(dialog,'[data-gear]'),launches=buttons(dialog,'[data-launch]');
  // Hold a draft for each spot during browsing. Cancel and Escape never
  // change the active ride, settings or persistent records.
  const drafts=new Map();
  let selected,midRide,draft,weatherList=[];
  const times=buttons(dialog,'[data-time]');
  const feedbackModes=buttons(dialog,'[data-feedback]');
  let initialFeedback,feedback;
  for(const b of feedbackModes)b.onclick=()=>{feedback=b.dataset.feedback;refresh()};
  const lineup=makeLineup($('lineup'),(i,activate)=>{audition(i);picked(activate)});
  // Special riders bring their own gear. Keep the underlying rig in
  // the draft so switching back to another rider restores it immediately.
  function withRider(setup,index){
    return {...setup,...fixedRig(locals[index])};
  }
  function changes(fixed){
    const site=activeBreak(),live=getSetup(site),rider=current()!==lineup.index;
    const base=getSetup(site,true);
    const flightChanged=!fixed&&site.open&&(draft.gear==='wing'||draft.gear==='foil')&&
      (highFlight(base)!==highFlight(draft)||freeDeck(base)!==freeDeck(draft)||draft.gear==='wing'&&catchesTips(base)!==catchesTips(draft));
    const options=flightChanged||selected!==site.index||live.time!==draft.time||
      (canVarySwell(site)&&!!live.varySwell!==!!draft.varySwell)||
      surgeChoice(site,live)!==surgeChoice(site,draft)||
      (!fixed&&(base.gear!==draft.gear||base.launch!==draft.launch||base.neighbors!==draft.neighbors||base.sets!==draft.sets||(draft.sets&&base.varied!==draft.varied)||base.startOutside!==draft.startOutside||!!base.startApproach!==!!draft.startApproach||designKey(base.design)!==designKey(draft.design)))||
      (site.open&&(!sameWeather(live.weather,draft.weather)||!!live.weather[extra()]!==!!draft.weather[extra()]||
        !!live.weather.gateField!==!!draft.weather.gateField));
    const meter=!wideWingFeedback.matches&&feedback!==initialFeedback&&draft.gear==='wing'&&!fixed;
    return {rider,options,meter,any:rider||options||meter};
  }
  const cards=breaks.map(site=>{
    const button=document.createElement('button');
    button.className='breakCard';
    button.dataset.site=site.id;
    button.title=climate(site).note;
    const tag=site.open?presets(site)[0].weather.wind+' kt':feet(site);
    button.innerHTML='<div class="vista">'+poster(site)+'<b>'+tag+'</b><span class="check" aria-hidden="true">✓</span></div>'+
      '<div class="locale"><span>'+site.place+'</span><strong>'+site.name+'</strong><small>'+site.tag+' · <span class="courseMeters"></span></small></div>';
    button.onclick=()=>select(site.index,true);
    $(site.open?'openWater':'destinations').append(button);
    return button;
  });

  // Changing a page never commits an unseen rider or break. Keep the
  // current pick visible on entry, with the keyboard or after rotation.
  const menus=Object.fromEntries(buttons(dialog,'[data-menu]').map(b=>[b.dataset.menu,b]));
  const home=$('setupHome'),back=$('setupBack'),footer=dialog.querySelector('footer');
  const modes=buttons(dialog,'[data-mode-choice]');
  const water=site=>site.open?'open':'break';
  // Changes to the other water type stay in the picker until Apply.
  // Keep site settings in their existing per-location drafts.
  // Locations belong to each water type. The current rider travels
  // between them, including selections made since opening this dialog.
  const locations=new Map();
  function remember(site){
    writeJSON('doug.last.'+water(site),site.id);
  }
  for(const button of modes)button.onclick=()=>{
    const mode=button.dataset.modeChoice,from=water(breaks[selected]);
    if(from===mode)return;
    locations.set(from,breaks[selected]);
    select(locations.get(mode).index);
  };
  let page='setup',previewArt,previewSpot;
  function syncHome(rider,site,{gear,launch,time,weather},fixed,lockedLaunch,launchName){
    // Mirror the selected artwork without rendering a second Three.js scene.
    const portrait=page==='setup'||page==='surfer'
      ?lineup.portraits(site,draft.gear,draft.design,page==='surfer'):previewArt;
    if(previewArt!==portrait){
      const art=$('previewSurfer'),ctx=art.querySelector('canvas').getContext('2d');
      ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
      ctx.drawImage(portrait,0,0);
      const styles=getComputedStyle(lineup.card);
      for(const k of ['--tint','--dark'])art.style.setProperty(k,styles.getPropertyValue(k));
      previewArt=portrait;
    }
    if(previewSpot!==site){
      $('previewLocation').innerHTML=poster(site,'preview-');
      for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.modeChoice===water(site)));
      previewSpot=site;
    }
    $('surferDetail').textContent=fixed?gearNames[gear]+' · '+launchLabel(gear,launch):
      site.open?gearNames[gear]+' · '+rider.feel:rider.feel+' · '+(gear==='surf'?rider.board:gearNames[gear]);
    const {month,detail,note}=climate(site);
    $('seasonMonth').textContent=month;
    $('seasonWeather').textContent=detail;
    menus.location.title=site.place+' · '+note;
    $('locationDetail').textContent=site.open?site.place+' · '+weather.waves+' m swell':site.place+' · '+feet(site)+' · '+site.tag;
    menus.gear.hidden=!!fixed;
    menus.launch.hidden=lockedLaunch&&!canVarySwell(site);
    menus.weather.hidden=!site.open;
    menus.feedback.hidden=gear!=='wing'||wideWingFeedback.matches;
    const values={surfer:rider.name,location:site.name,
      gear:gearNames[gear]+(activeDesign(gear,draft.design)?' ✦':'')+(!fixed&&lockedLaunch?' · '+launchLabel(gear,launch):''),
      launch:launchName,time:time[0].toUpperCase()+time.slice(1),
      weather:site.open?weather.wind+' kt':'',
      feedback:feedback[0].toUpperCase()+feedback.slice(1)};
    for(const [id,button] of Object.entries(menus))button.querySelector('strong').textContent=values[id];
  }
  const surf=cards.filter((_,i)=>!breaks[i].open);
  const ocean=cards.filter((_,i)=>breaks[i].open);
  function showSpots(open){
    $('destinations').hidden=open;
    $('openWater').hidden=!open;
  }
  // A card activation returns to the setup overview. Arrow navigation
  // only previews the draft, so consecutive arrows stay in the same list.
  function picked(activate){
    if(activate)panel('setup',true);
    else refresh();
  }
  function panel(name,fromPick=false){
    const previous=dialog.open&&menus[page];
    page=name;
    const root=name==='setup';
    dialog.dataset.page=name;
    $('breakTitle').textContent=root?'Set up your ride':name==='workshop'?'Workshop':menus[name].querySelector('small').textContent;
    back.hidden=root;
    home.hidden=!root;
    $('setupSummary').hidden=root;
    $('lineup').hidden=name!=='surfer';
    $('spots').hidden=name!=='location';
    $('workshop').hidden=name!=='workshop';
    $('shapeBoard').hidden=name!=='gear'||!!fixedRig(locals[lineup.index]);
    $('resetShape').hidden=name!=='workshop';
    if(name==='workshop')showWorkshop(draft,locals[lineup.index],refresh);
    $('weatherBlock').hidden=name!=='weather';
    const singleChoice=['gear','launch','time','feedback'];
    $('gearPanel').hidden=!singleChoice.includes(name);
    for(const part of singleChoice)$(part+'Block').hidden=part!==name;
    if(!$('spots').hidden)showSpots(!!breaks[selected].open);
    refresh();
    const focus=root?(previous&&!previous.hidden?previous:menus.surfer):
      name==='workshop'?$('shapeInputs').querySelector('input'):name==='surfer'?lineup.card:name==='location'?cards[selected]:name==='weather'?
        (conditions.querySelector('[aria-pressed=true]')||conditions.firstElementChild):
      $(name+'Set').querySelector('[aria-pressed=true]');
    if(!dialog.open)dialog.showModal();
    // Keep Enter available to apply the draft after a click. If the
    // choice made no change, restore focus to the originating category.
    const next=fromPick&&!confirm.hidden?confirm:focus||back;
    if(next instanceof HTMLElement)next.focus({preventScroll:true});
  }
  for(const [id,b] of Object.entries(menus))b.onclick=()=>panel(id);
  $('shapeBoard').onclick=()=>panel('workshop');
  back.onclick=()=>panel(page==='workshop'?'gear':'setup');
  // Browser Back and Escape step out of a submenu. Direct S/B picks
  // also support dismissing the picker immediately with Escape.
  dialog.oncancel=e=>{
    if(page==='setup'||dialog.dataset.focus===page)return;
    e.preventDefault();back.click();
  };

  function refresh(){
    const site=breaks[selected],rider=locals[lineup.index];
    const fixed=fixedRig(locals[lineup.index]);
    const selection={...draft,...fixed};
    const {gear,launch,weather,time}=selection;
    const surfPaddle=!site.open&&gear==='surf'&&launch==='paddle';
    const hasStations=surfPaddle&&!!outerStart(site);
    const middle=hasStations&&!draft.sets&&!!draft.startApproach;
    const launchName=middle?'Early paddle':launchLabel(gear,launch);
    const wing=gear==='wing',tow=launch==='tow',body=gear==='body',right=site.hand<0;
    const change=changes(fixed);
    const launchNow=midRide&&(change.rider||change.options);
    // Pending ride changes share one primary action. Escape still
    // discards a draft, and a submenu back arrow only changes pages.
    close.hidden=launchNow;
    const verb=launchNow?'Launch':change.meter&&!change.rider&&!change.options?'Apply feedback':'Apply setup';
    $('rideName').textContent=verb;
    confirm.hidden=!change.any;
    footer.hidden=page==='setup'&&!change.any;
    $('summaryPair').textContent=rider.name+' · '+site.name;
    $('summaryRig').textContent=[(activeDesign(gear,draft.design)?'Custom ':'')+gearNames[gear],launchName,time[0].toUpperCase()+time.slice(1)].join(' · ');
    if(page==='location')$('breakTitle').textContent=site.open?'Open water':'Breaking waves';
    if(page==='surfer')lineup.describe(site.open,draft.gear,gearNames[draft.gear]);
    $('riderMeta').textContent=rider.spot+' · '+(wing||gear==='foil'?'1.95 m foil board':rider.board);
    $('riderQuip').textContent=rider.quip;
    $('setupSpot').textContent=site.name;
    $('setupPlace').textContent=site.place;
    for(const b of feedbackModes)b.setAttribute('aria-pressed',String(b.dataset.feedback===feedback));
    for(const b of times)b.setAttribute('aria-pressed',String(b.dataset.time===time));
    for(const b of gears){
      b.hidden=fixed?b.dataset.gear!==gear:!!fixedLaunch(b.dataset.gear);
      b.setAttribute('aria-pressed',String(b.dataset.gear===gear));
    }
    const allowed=allowedLaunches(site,gear);
    syncHome(rider,site,selection,fixed,allowed.length===1,launchName);
    for(const b of launches){
      b.setAttribute('aria-pressed',String(b.dataset.launch===launch));
      b.hidden=!allowed.includes(b.dataset.launch);
    }
    $('setAdvice').hidden=!!site.open||page==='time'||page==='feedback';
    $('setupLabel').textContent=rider.float?'Pool float':body?'Bodysurfing':rider.bodyboard?'Boogie boarding':wing?'Wing in waves · Experimental':gear==='foil'?'Foil surfing':site.tag;
    const touch=matchMedia('(pointer:coarse)').matches;
    $('startKeys').hidden=touch;
    $('startTaps').hidden=!touch;
    $('paddleHint').hidden=launch!=='paddle'||!!fixed;
    $('rigHint').hidden=!$('paddleHint').hidden;
    $('lineKey').textContent=site.shoreward?'← / →':right?'→':'←';
    $('lineStart').textContent=site.shoreward?'Pick a shoulder. Hold':'On the drop, hold';
    $('lineVerb').textContent=site.shoreward?'to angle':'to carve';
    $('lineTurn').textContent=site.shoreward?'out':right?'right':'left';
    $('rigHint').textContent=rider.float?'Hold ↑ to paddle. Release to lounge. ↓ brakes. Either direction starts a sip.':
      body?'Hold ↑ to swim. Release to extend your arm and glide.':
      rider.bodyboard?'Hold ↑ to kick. Release to grip the rails. ↓ lifts the nose.':
      (tow?'Let the ski build speed. '+(touch?'Tap Release tow. ':'Tap Space to release. '):'')+
      (wing?(touch?'↑ Ease · ↓ Pump · Tap Flag wing to glide.':'↑ Ease · ↓ Pump · Space flags or grabs the wing.'):
        'Turn '+(right?'right':'left')+' down the line.');
    $('neighborRow').hidden=!surfPaddle;
    neighbor.checked=!!draft.neighbors;
    $('setRow').hidden=$('neighborRow').hidden||!hasSets(site);
    member.checked=!!draft.sets;
    $('timingRow').hidden=$('setRow').hidden||!member.checked;
    varied.checked=!!draft.varied;
    swellRow.hidden=!canVarySwell(site);
    swell.disabled=!swellRow.hidden&&swellOverride!==null;
    swell.checked=!swellRow.hidden&&(swell.disabled||!!draft.varySwell);
    swellRow.title=swell.disabled?'A swell code in the link fixes the crest for this visit.':'Choose a different swell on each launch.';
    splashRow.hidden=!canSurge(site);
    splash.disabled=splashRow.hidden||surgeOverride!==null;
    splash.checked=surgeChoice(site,draft);
    splashRow.title=surgeOverride!==null?'Set by the link for this visit.':'Taller impact spray and separate ride records.';
    $('flightOptions').hidden=!site.open||!!fixed||(!wing&&gear!=='foil');
    $('tipDragLabel').hidden=!wing;
    flight.disabled=flightOverride!==null;
    flight.value=highFlight(draft)?'high':'deep';
    deckSwitch.disabled=feetOverride;
    deckSwitch.checked=freeDeck(draft);
    tips.disabled=tipOverride!==null;
    tips.checked=catchesTips(draft);
    stations.hidden=!hasStations;
    approach.disabled=stations.hidden||draft.sets;
    $('approachChoice').hidden=approach.disabled;
    approach.checked=middle;
    outside.checked=!!draft.startOutside;
    quick.checked=!outside.checked&&!approach.checked;
    $('outsideText').textContent='Start farther out';
    $('setupGuide').textContent=gear==='foil'?'Build speed for lift. Ease into turns to keep flying.':
      approach.checked?(site.id==='wedge'?'Paddle from launch. Short exit window.':'Paddle from launch.'):
      !stations.hidden&&outside.checked?
        (draft.sets?'Paddle for the first wave or wait for the next.':site.id==='wedge'?'Long paddle in. A short exit window.':'Start offshore with more time to paddle.'):
      site.shoreward?'Your split is measured toward shore.':'';
    if(site.open){
      field.checked=!!weather.gateField;
      gusts.checked=!!weather[extra()];
      const match=weatherList.findIndex(p=>sameWeather(p.weather,weather));
      if(rippleRequest&&site.id==='third'){
        const mode=rippleMode(site.id,weather);
        rippleStatus.textContent=!rippleAvailable?'Wave comparison unavailable':
          mode?(mode===2?'Periodic ripple comparison':'Coherent mean-bed comparison'):
          'Wave comparison applies to the Light breeze preset';
        conditions.append(rippleStatus);
      }else rippleStatus.remove();
      for(const button of conditions.querySelectorAll('button'))button.setAttribute('aria-pressed',String(+button.dataset.preset===match));
      if(page==='weather')$('breakTitle').textContent=match<0?'Custom weather':'Weather';
      for(const [key,,,format] of sliders){
        const input=$(`weather-${key}`),value=format(weather[key]);
        input.value=String(weather[key]);
        input.setAttribute('aria-valuetext',value);
        $('reading-'+key).textContent=value;
      }
      cards[selected].querySelector('.vista b').textContent=weather.wind+' kt';
    }
  }
  function select(i,activate=false){
    selected=(i+cards.length)%cards.length;
    const site=breaks[selected];
    draft=drafts.get(selected);
    if(site.open){
      weatherList=presets(site);
      conditions.replaceChildren(...weatherList.map(({name,weather},i)=>{
        const button=document.createElement('button'),detail=document.createElement('small');
        button.dataset.preset=String(i);
        button.textContent=name;
        detail.textContent=weather.wind+' kt · '+weather.waves+' m';
        button.append(detail);
        button.onclick=()=>{draft.weather={...weather,[extra()]:!!draft.weather[extra()],...(site.id==='crissy'?{gateField:!!draft.weather.gateField}:{})};refresh()};
        return button;
      }));
      if(['crissy','third','hookipa'].includes(site.id)){
        const gate=site.id==='crissy',reef=site.id==='hookipa';
        gusts.id=reef?'reefTransit':'localWind';
        const text=document.createElement('span');
        text.textContent=reef?'Reef crossing':gate?'Gusts + lee':'Gusts';
        local.title=reef?'Experimental shallow shelf. The foil can strike bottom in a trough.':gate?'Moving gusts and wind shadows behind the headlands and bridge bases':'Moving gusts across the channel';
        local.replaceChildren(gusts,text);
        conditions.append(local);
        if(gate)conditions.append(gateOption);
      }
    }
    cards.forEach((button,n)=>{
      button.setAttribute('aria-pressed',String(n===selected));
      const spot=breaks[n];
      button.querySelector('.courseMeters').textContent=spot.open?'Free ride':courseLength(spot)+' m';
      if(spot.open)button.querySelector('.vista b').textContent=drafts.get(n).weather.wind+' kt';
    });
    picked(activate);
  }
  for(const [key,label,step] of sliders){
    const [min,max]=weatherBounds[key];
    const row=document.createElement('label');
    row.htmlFor='weather-'+key;
    row.innerHTML='<span>'+label+'</span><input type="range" id="weather-'+key+'" min="'+min+'" max="'+max+'" step="'+step+'"><span id="reading-'+key+'"></span>';
    const slider=row.querySelector('input');
    slider.oninput=()=>{draft.weather[key]=slider.valueAsNumber;refresh()};
    $('weatherControls').append(row);
  }
  function selectGear(button,activate){
    if(fixedRig(locals[lineup.index]))return;
    const gear=button.dataset.gear;
    // Reselecting a card confirms it without resetting a custom launch.
    if(draft.gear!==gear){
      draft.gear=gear;
      if(gear==='wing')draft.launch='sail';
      else if(breaks[selected].open)draft.launch='tow';
      else if(draft.launch==='sail')draft.launch=defaultSetup(breaks[selected]).launch;
    }
    picked(activate);
  }
  for(const b of gears)b.onclick=()=>selectGear(b,true);
  for(const b of launches)b.onclick=()=>{if(!fixedRig(locals[lineup.index])){draft.launch=b.dataset.launch;refresh()}};
  for(const b of times)b.onclick=()=>{draft.time=b.dataset.time;refresh()};
  function show(duringRide=false,focus='setup'){
    if(document.activeElement===document.body)$('start').focus({preventScroll:true});
    drafts.clear();
    const saved=readSetting('doug.feedback');
    initialFeedback=feedback=feedbackModes.some(b=>b.dataset.feedback===saved)?saved:'pull';
    for(const site of breaks)drafts.set(site.index,{time:'sunset',...getSetup(site,true)});
    midRide=duringRide;
    locations.clear();
    const other=activeBreak().open?'break':'open';
    const last=readJSON('doug.last.'+other);
    // Existing saves stored [location, rider] independently per type.
    const id=Array.isArray(last)?last[0]:last;
    locations.set(other,breaks.find(b=>water(b)===other&&b.id===id)||breaks.find(b=>water(b)===other));
    dialog.dataset.focus=focus;
    lineup.prepare(current());
    select(activeBreak().index);
    panel(focus);
  }
  wideWingFeedback.addEventListener('change',()=>{
    if(!dialog.open)return;
    if(wideWingFeedback.matches&&page==='feedback')panel('setup');
    else if(page==='setup')refresh();
  });
  function apply(paddle=false){
    const change=changes(fixedRig(locals[lineup.index]));
    dialog.close();
    // A display preference alone must never reset a ride.
    if(change.meter){
      writeSetting('doug.feedback',feedback);
      window.dispatchEvent(new CustomEvent('doug-feedback',{detail:feedback}));
    }
    if(!change.options&&!change.rider&&!paddle){
      if(document.body.dataset.mode==='ready')$('start').focus({preventScroll:true});
      return;
    }
    // Remember only locations that were actually committed.
    if(water(activeBreak())!==water(breaks[selected]))remember(activeBreak());
    const site=setBreak(selected);
    remember(site);
    setSetup(withRider(draft,lineup.index));
    writeSetting('doug.break',site.id);
    update(site);
    const restart=paddle||midRide&&(change.options||change.rider);
    onChange(lineup.index,restart,paddle);
  }
  close.onclick=()=>dialog.close();
  confirm.onclick=()=>apply();
  // Keyboard selection stays in the current group. Sliders retain their keys.
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    const key=e.code,enter=e.key==='Enter'||key==='NumpadEnter';
    const target=e.target;
    if(!(target instanceof HTMLElement))return;
    if(target===$('shapeBoard')||target===$('resetShape')||target.closest('#finLayout'))return;
    if(target===flight)return;
    if(target===tips||target===deckSwitch||target===gusts||target===field||target===neighbor||target===member||target===varied||target===swell||target.closest('#startStations')){
      if(enter){e.preventDefault();if(!e.repeat)target.click()}
      return;
    }
    if(!enter&&target.matches('input[type=range]'))return;
    if(key==='KeyB'||key==='KeyS'){
      e.preventDefault();
      panel(key==='KeyB'?'location':'surfer');
      return;
    }
    if(target===close||target===confirm||target===back)return;
    const dir=({ArrowLeft:-1,KeyA:-1,ArrowRight:1,KeyD:1,ArrowUp:-1,ArrowDown:1})[key];
    const adjacent=list=>list[(list.indexOf(target)+dir+list.length)%list.length];
    if(target.matches('[data-menu],[data-mode-choice]')){
      if(dir||key==='Home'||key==='End'){
        e.preventDefault();
        const list=[...modes,...Object.values(menus)].filter(b=>!b.hidden);
        const next=key==='Home'?list[0]:key==='End'?list.at(-1):adjacent(list);
        next.focus();
      }
      return;
    }
    const rider=target.closest('.rider'),group=target.closest('.segment,#weatherPresets');
    if(rider instanceof HTMLButtonElement&&key==='ArrowUp'){
      e.preventDefault();
      if(!e.repeat){
        if(!rider.matches('[aria-pressed=true]'))lineup.select(+rider.dataset.rider);
        apply(true);
      }
    }else if(dir){
      e.preventDefault();
      if(group){
        const choices=[...group.querySelectorAll('button:not([hidden])')];
        const next=adjacent(choices);
        next.focus();
        if(group.id==='gearSet')selectGear(next,false);
        else next.click();
      }else if(rider){
        lineup.move(dir);lineup.card.focus();
      }else{
        const next=adjacent(breaks[selected].open?ocean:surf);
        select(cards.indexOf(next));next.focus();
      }
    }else if(enter){
      if(group?.id==='gearSet'){
        e.preventDefault();
        if(!e.repeat)selectGear(target,true);
        return;
      }
      if(group&&!target.matches('[aria-pressed=true]'))return;
      e.preventDefault();
      if(e.repeat)return;
      if(rider instanceof HTMLButtonElement&&rider.matches('[aria-pressed=false]'))lineup.select(+rider.dataset.rider);
      if(target instanceof HTMLButtonElement&&target.matches('.breakCard[aria-pressed=false]'))select(cards.indexOf(target));
      apply();
    }
  };
  let saved=readSetting('doug.break');
  // Old bookmarks may include a physics selector and a one-time record export.
  const url=new URL(location.href);
  if(url.searchParams.has('physics')||url.hash.startsWith('#heave-scores:')){
    importHeaveScores(url);
    url.searchParams.delete('physics');
    history.replaceState(history.state,'',url);
  }
  // A shared spot link opens the requested location once. Keep the
  // visitor's gear, weather, scores and last manual selection intact.
  const linked=url.searchParams.get('spot');
  if(breaks.some(site=>site.id===linked)){
    saved=linked;
    url.searchParams.delete('spot');
    history.replaceState(history.state,'',url);
  }
  const site=setBreak(breaks.findIndex(site=>site.id===saved));
  const setup=withRider(getSetup(site,true),current());
  // A shared sea state is a preview. Leave the player's sliders intact.
  const presetId=url.searchParams.get('preset');
  const sample=site.open&&presetId&&presets(site).find(p=>p.id===presetId);
  if(sample){
    setSetup(withRider({...defaultSetup(site),time:setup.time,weather:sample.weather},current()),true);
    url.searchParams.delete('preset');
    history.replaceState(history.state,'',url);
  }else if(getSetup(site).gear!==setup.gear)setSetup(setup,temporaryRider);
  update(site);
  return {show,get open(){return dialog.open}};
}
