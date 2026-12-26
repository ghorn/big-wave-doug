// Custom lowercase shapes. The outside key, waterline and bubble highlights
// share one outline, so the small result stamp and full-screen word agree.
const face=[
  'M0 1H30V27Q37 21 48 21H54Q72 21 72 39V83Q72 100 55 100H47Q36 100 30 94V100H0Z M30 45H41V77H30Z',
  'M78 49V39Q78 21 97 21H131Q149 21 149 39V100H119V95Q113 101 104 101H96Q77 101 77 84V72Q77 56 96 53L119 50V41H108V49Z M108 69L119 67V81H108Z',
  'M155 1H186V18H155Z M155 23H186V100H155Z',
  'M192 1H223V100H192Z',
  'M229 41Q229 21 249 21H281Q300 21 300 41V67H259V81H270V72H300V83Q300 101 281 101H249Q229 101 229 82Z M259 42H270V52H259Z',
  'M377 1V100H347V95Q341 101 330 101H323Q305 101 305 83V39Q305 21 323 21H331Q340 21 347 27V1Z M336 45H347V77H336Z'
].join(' ');

// Air trapped inside the submerged part of each letter.
const fizz=[[10,84,5],[21,72,2],[53,68,4],[62,83,2.5],[92,73,4],[108,93,2],
  [134,80,6],[143,65,2.4],[167,88,4],[177,73,3],[204,71,6],[216,59,2],[212,91,3],
  [241,87,3],[249,78,5],[286,86,4.3],[319,70,5],[328,85,2],[362,81,7],[370,64,3]];

export function bailMark(svg,compact=false){
  // Local IDs keep the still mark independent of the hidden live title.
  const id=compact?'scoreBail':'liveBail';
  const bubbles=points=>points.map(([x,y,r])=>
    '<use href="#'+id+'Pearl" transform="translate('+x+' '+y+') scale('+r/10+')"/>').join('');
  svg.setAttribute('viewBox','-12 -10 408 130');
  svg.style.aspectRatio='408 / 130';
  // All markup here is static artwork. Never interpolate a user or URL value.
  svg.innerHTML=`
    <defs>
      <path id="${id}Face" fill-rule="evenodd" d="${face}"/>
      <clipPath id="${id}Cut"><path clip-rule="evenodd" d="${face}"/></clipPath>
      <linearGradient id="${id}Wash" x2="0" y2="1">
        <stop stop-color="#f8ffff"/><stop offset=".48" stop-color="#fff"/><stop offset="1" stop-color="#9af1ff"/>
      </linearGradient>
      <linearGradient id="${id}Pool" x2="0" y2="1">
        <stop stop-color="#6de5ff"/><stop offset=".58" stop-color="#27bdff"/><stop offset="1" stop-color="#0b70ee"/>
      </linearGradient>
      <radialGradient id="${id}Film" cx=".4" cy=".28" r=".74">
        <stop stop-color="#fff" stop-opacity=".32"/><stop offset=".62" stop-color="#0082cc" stop-opacity=".34"/>
        <stop offset=".9" stop-color="#83f4ff" stop-opacity=".88"/><stop offset="1" stop-color="#1073cc"/>
      </radialGradient>
      <g id="${id}Pearl">
        <circle r="9.4" fill="url(#${id}Film)" stroke="#c8ffff" stroke-width="1.1"/>
        <path d="M-7 -2Q-6 -6 -2 -7" fill="none" stroke="white" stroke-width="2.7" stroke-linecap="round"/>
        <circle cx="3.6" cy="-5" r="1.1" fill="white"/>
      </g>
    </defs>
    <g stroke-linejoin="round" fill="#020917" stroke="#020917">
      <use href="#${id}Face" transform="translate(7 9)" stroke-width="16"/>
      <use href="#${id}Face" transform="translate(2 4)" stroke-width="17"/>
      <use href="#${id}Face" stroke-width="14"/>
    </g>
    <use href="#${id}Face" transform="translate(1 3)" fill="#157dbd"/>
    <use href="#${id}Face" fill="url(#${id}Wash)"/>
    <g clip-path="url(#${id}Cut)">
      <path fill="#85eeff" d="M-5 61Q30 83 74 64T160 64T246 64T332 64T418 64V110H-5Z"/>
      <path fill="url(#${id}Pool)" d="M-8 79Q27 57 68 74T150 75T228 72T321 75T396 71V112H-8Z"/>
      <path fill="none" stroke="#fff" stroke-opacity=".83" stroke-width="2.3" d="M-8 79Q27 57 68 74T150 75T228 72T321 75T396 71"/>
      <g>${bubbles(fizz)}</g>
    </g>`.trim().replace(/>\s+</g,'><');
}

export function bailHeading(heading){
  const label=document.createElement('span');
  label.textContent=heading.textContent;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');
  svg.classList.add('bailStamp');
  bailMark(svg,true);
  heading.replaceChildren(label,svg);
}
