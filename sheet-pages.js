// Break help and long results into whole rows. Reflow only when opening
// or resizing, preserving the first visible item on a change of orientation.
export function sheetPages(sheet){
  const find=id=>document.getElementById(id);
  const pager=find('infoPages'),prev=find('infoPrev'),next=find('infoNext');
  const info=sheet.querySelector('.sheetInfo');
  let groups=[],index=0;
  function select(n){
    index=n;
    groups.forEach((items,i)=>{
      for(const item of items)item.classList.toggle('folded',i!==n);
    });
    find('infoNumber').textContent=(n+1)+' / '+groups.length;
    prev.disabled=n===0;next.disabled=n===groups.length-1;
  }
  function layout(anchor){
    if(!sheet.open)return;
    sheet.style.height='';
    pager.hidden=true;
    for(const item of info.querySelectorAll('.folded'))item.classList.remove('folded');
    groups=[];
    if(sheet.scrollHeight<=sheet.clientHeight)return;
    const items=[...info.querySelectorAll('#reading,#summary,#aftermath,#guide p,#guide .row,#result,#record')]
      .filter(item=>item.offsetHeight);
    const height=sheet.offsetHeight;
    sheet.style.height=height+'px';
    pager.hidden=false;
    for(const item of items)item.classList.add('folded');
    let page=[];
    for(const item of items){
      item.classList.remove('folded');
      if(page.length&&sheet.scrollHeight>sheet.clientHeight){
        groups.push(page);
        for(const el of page)el.classList.add('folded');
        page=[];
      }
      page.push(item);
    }
    groups.push(page);
    select(Math.max(0,groups.findIndex(g=>g.includes(anchor))));
  }
  prev.onclick=()=>select(index-1);
  next.onclick=()=>select(index+1);
  sheet.addEventListener('keydown',e=>{
    if(pager.hidden)return;
    if(e.key==='ArrowLeft'&&!prev.disabled)prev.click();
    if(e.key==='ArrowRight'&&!next.disabled)next.click();
  });
  const resize=()=>layout(groups[index]?.[0]);
  window.addEventListener('resize',resize);
  document.addEventListener('fullscreenchange',resize);
  return {open(type){sheet.dataset.card=type;layout()}};
}
