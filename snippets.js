// A semicolon at a word boundary offers saved snippets in plain-text composers.
(() => {
  let menu, owner, start, active=0, matches=[];
  const close=()=>{menu?.remove();menu=null;owner=null;matches=[];};
  function choose(index){
    if(!owner || !matches[index])return;
    const input=owner, end=input.selectionStart, value=matches[index].content;
    close();input.setRangeText(value,start,end,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
  }
  function updateSelection(){
    [...menu.children].forEach((button,i)=>button.setAttribute('aria-selected',String(active===i)));
    menu.children[active]?.scrollIntoView({block:'nearest'});
  }
  function position(){
    if(!owner || !menu)return;
    const rect=owner.getBoundingClientRect(), width=Math.min(280,innerWidth-16);
    menu.style.width=width+'px';menu.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left))+'px';
    const below=innerHeight-rect.bottom, above=rect.top;
    const down=below>=150 || below>=above;
    menu.style.maxHeight=Math.max(70,Math.min(215,(down?below:above)-12))+'px';
    menu.style.top=down?Math.min(innerHeight-menu.offsetHeight-4,rect.bottom+4)+'px':Math.max(4,rect.top-menu.offsetHeight-4)+'px';
  }
  document.addEventListener('input',event=>{
    const input=event.target;
    if(!(input instanceof HTMLTextAreaElement) || input.matches('.snippet-editor,[readonly],[disabled]') || event.isComposing || input.selectionStart!==input.selectionEnd){if(owner)close();return;}
    const token=input.value.slice(0,input.selectionStart).match(/(?:^|\s);([^;\s]*)$/u);
    if(!token){close();return;}
    const query=token[1].toLowerCase();
    const found=files.filter(f=>f.type==='Snippet' && !f.trash && f.content && f.name.toLowerCase().includes(query)).sort((a,b)=>a.name.localeCompare(b.name));
    close();if(!found.length)return;
    matches=found;owner=input;start=input.selectionStart-query.length-1;active=0;
    menu=element('div','','snippet-picker');menu.setAttribute('role','listbox');menu.setAttribute('aria-label','Insert snippet');
    for(const [i,snippet] of matches.entries()){
      const item=button(snippet.name,()=>choose(i));item.setAttribute('role','option');item.tabIndex=-1;
      item.addEventListener('mousedown',event=>event.preventDefault());menu.append(item);
    }
    (input.closest('dialog[open]') || document.body).append(menu);position();updateSelection();
  });
  document.addEventListener('keydown',event=>{
    if(event.target!==owner || !menu || event.isComposing)return;
    if(!['Enter','ArrowDown','ArrowUp','Escape'].includes(event.key)){if(['Tab','ArrowLeft','ArrowRight','Home','End'].includes(event.key))close();return;}
    event.preventDefault();event.stopImmediatePropagation();
    if(event.key==='Escape')close();else if(event.key==='Enter')choose(active);
    else {active=(active+(event.key==='ArrowDown'?1:-1)+matches.length)%matches.length;updateSelection();}
  },true);
  document.addEventListener('pointerdown',e=>{if(menu && !menu.contains(e.target))close();},true);
  document.addEventListener('focusin',e=>{if(menu && e.target!==owner && !menu.contains(e.target))close();});
  window.addEventListener('resize',position);
  document.addEventListener('scroll',e=>{if(menu && e.target!==menu)position();},true);
})();
