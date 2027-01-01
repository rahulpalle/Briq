function railPopupWidth(left, constrainToSidebar) {
  const context=document.querySelector('.preview-context')?.getBoundingClientRect();
  const right=constrainToSidebar && context?.width && context.right>left ? context.right : document.documentElement.clientWidth;
  return Math.max(1,Math.floor(right-left-6))+'px';
}
// The same panel serves pointer previews and keyboard navigation in the app rail.
function installRailFlyout(rail, { render, moreContent, newButton, searchButton, logo, openNew }) {
  const panel = document.createElement('section');
  panel.id = 'rail-flyout';
  panel.popover = 'manual';
  panel.setAttribute('aria-labelledby', 'rail-flyout-title');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  title.id = 'rail-flyout-title';
  const actions = document.createElement('div');
  actions.className = 'rail-flyout-actions';
  const content = document.createElement('div');
  content.className = 'rail-flyout-body';
  moreContent.classList.add('rail-flyout-body');
  header.append(title, actions);
  panel.append(header, content, moreContent);
  document.body.append(panel);

  const triggers = new Map([[logo, 'Briq'], [newButton, 'New'], [searchButton, 'Search']]);
  for (const button of rail.querySelectorAll('[data-group]')) triggers.set(button, button.dataset.group);
  let anchor = null;
  let timer;
  let pinned = false;
  let returningFocus = false;
  function cancelTimer() { clearTimeout(timer); }

  function clearAnchor() {
    if (!anchor) return;
    anchor.removeAttribute('data-preview-open');
    anchor.removeAttribute('data-flyout-pinned');
    if (anchor !== searchButton) anchor.setAttribute('aria-expanded', 'false');
    anchor = null;
    pinned = false;
  }
  function close(restoreFocus = false) {
    cancelTimer();
    if (!anchor) return;
    const previous = anchor;
    returningFocus = true;
    clearAnchor();
    panel.hidePopover();
    if (restoreFocus) previous.focus({ preventScroll: true });
    returningFocus = false;
  }
  panel.addEventListener('beforetoggle', event => {
    if (event.newState === 'closed') clearAnchor();
  });

  function position() {
    if (!anchor) return;
    const edge = 8;
    const railBox = rail.getBoundingClientRect();
    const buttonBox = anchor.getBoundingClientRect();
    if (!buttonBox.width || buttonBox.bottom <= 0 || buttonBox.top >= innerHeight) return close();
    const viewport = document.documentElement;
    if (buttonBox.bottom <= railBox.top || buttonBox.top >= railBox.bottom) return close();
    const left=Math.ceil(railBox.right)+4;
    panel.style.left=left+'px';
    panel.style.maxWidth=railPopupWidth(left,!pinned || panel.dataset.section==='More');
    const targetTop=buttonBox.top;
    const top = Math.min(targetTop, viewport.clientHeight - panel.offsetHeight - edge);
    panel.style.top = Math.max(edge, top) + 'px';
  }

  const buttons = () => [...panel.querySelectorAll('summary,button:not(:disabled)')]
    .filter(b => (b.tagName==='SUMMARY' || !b.closest('details:not([open])')) && b.getClientRects().length);
  function open(trigger, pin = false) {
    cancelTimer();
    if (anchor !== trigger || !panel.matches(':popover-open')) {
      close();
      anchor = trigger;
      const name = triggers.get(trigger);
      panel.dataset.section = name;
      title.textContent = name==='Browse'?'Home':name==='Home'?'Chat':name;
      actions.replaceChildren();
      content.replaceChildren();
      moreContent.hidden = name !== 'More';
      content.hidden = name === 'More';
      if (!content.hidden) render(name, content, actions, close, anchor);
      trigger.dataset.previewOpen = '';
      if (trigger !== searchButton) trigger.setAttribute('aria-expanded', 'true');
      panel.showPopover();
      position();
      (content.hidden ? moreContent : content).scrollTop = 0;
    }
    if (pin) {
      pinned = true;
      trigger.setAttribute('data-flyout-pinned','');
      position();
      buttons()[0]?.focus({ preventScroll: true });
    }
  }

  function hoverOut(event) {
    const next = event.relatedTarget;
    if (pinned || panel.contains(next) || anchor?.contains(next) || panel.contains(document.activeElement)) return;
    cancelTimer();
    timer = setTimeout(close, 220);
  }
  for (const [trigger, name] of triggers) {
    trigger.removeAttribute('title');
    // Search opens its existing dialog on activation and keeps its dialog ARIA.
    if (trigger !== searchButton) {
      trigger.setAttribute('aria-controls', panel.id);
      trigger.setAttribute('aria-expanded', 'false');
    }
    trigger.addEventListener('pointerenter', event => {
      if (name === 'New' && !rail.contains(trigger)) return;
      if (event.pointerType === 'touch' || pinned || document.querySelector('dialog[open]')) return;
      cancelTimer();
      if (anchor !== trigger || !panel.matches(':popover-open')) timer = setTimeout(() => open(trigger), 140);
    });
    trigger.addEventListener('pointerleave', hoverOut);
    trigger.addEventListener('focus', event => {
      // Restoring focus after Search closes should not reopen the hover preview.
      if (trigger === searchButton && event.relatedTarget?.closest?.('#search-box')) return;
      if (returningFocus || (name === 'New' && !rail.contains(trigger))) return;
      // Native popovers can restore focus while their top-layer transition is in progress.
      cancelTimer();
      timer = setTimeout(() => {
        if (document.activeElement === trigger && trigger.matches(':focus-visible') &&
            !document.querySelector('dialog[open], :popover-open:not(#rail-flyout)')) open(trigger);
      });
    });
    trigger.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight' || (anchor === trigger && event.key === 'Tab' && !event.shiftKey)) {
        event.preventDefault();
        open(trigger, true);
      }
    });
    if (trigger === newButton) {
      trigger.onclick = () => { close(); openNew(); };
    } else if (trigger === logo) {
      // Keep the hover shortcuts, but a click must not open a pending preview or navigate.
      trigger.addEventListener('click', cancelTimer);
    } else if (name === 'More' || name === 'New') {
      trigger.onclick = () => anchor === trigger && pinned ? close(true) : open(trigger, true);
    } else {
      trigger.addEventListener('click', () => close(), { capture: true });
    }
  }

  panel.addEventListener('pointerenter', cancelTimer);
  panel.addEventListener('pointerleave', hoverOut);
  panel.addEventListener('keydown', event => {
    const items = buttons();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowLeft' || (event.key === 'Tab' && event.shiftKey && index === 0)) {
      event.preventDefault();
      close(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    } else if (event.key === 'Tab' && !event.shiftKey && index === items.length - 1) {
      // Resume the normal tab order at the rail, even though the panel is in the top layer.
      close(true);
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !anchor) return;
    if (panel.contains(event.target) && event.target.closest('details[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    close(panel.contains(document.activeElement));
  }, true);
  document.addEventListener('pointerdown', event => {
    if (!panel.contains(event.target) && !anchor?.contains(event.target)) close();
  }, true);
  document.addEventListener('focusin', event => {
    if (anchor && !anchor.contains(event.target) && !panel.contains(event.target)) close();
  });
  document.addEventListener('beforetoggle', event => {
    if (event.target !== panel && event.newState === 'open') close();
  }, true);
  window.addEventListener('workspace-route-restored', () => close());
  window.addEventListener('blur', () => close());
  window.addEventListener('resize', position);
  const observer=new ResizeObserver(position);observer.observe(panel);observer.observe(document.querySelector('.preview-context'));
  window.addEventListener('section-navigation-changed', event => {
    if (!anchor || content.hidden) return;
    const name = triggers.get(anchor);
    if (event.detail && event.detail !== name) return;
    const focused = panel.contains(document.activeElement) ? document.activeElement.ariaLabel : null;
    const expanded = new Set(Array.from(content.querySelectorAll('.section-disclosure[open]'),item=>item.firstElementChild.ariaLabel));
    const scroll = content.scrollTop;
    actions.replaceChildren();
    content.replaceChildren();
    render(name, content, actions, close, anchor);
    for(const item of content.querySelectorAll('.section-disclosure'))item.open=expanded.has(item.firstElementChild.ariaLabel);
    content.scrollTop = scroll;
    if (focused) buttons().find(button => button.ariaLabel === focused)?.focus({preventScroll:true});
    position();
  });
  rail.addEventListener('scroll', position, { passive: true });
  return close;
}

// Creation, Search, More and account controls stay fixed.
function installSidebarCustomizer(rail, apps, moreContent, changed) {
  const key='briq.sidebarApps';
  const byId=new Map(apps.map(app=>[app.id,app]));
  // Browse is the Home hub, Home is Chat and Agents is Bots.
  const defaults=['Browse','ScoutCall','Home','Agents','Space','Mail','Messages','Calendar','Meetings'];
  const more=rail.querySelector('[data-group="More"]');
  const customize=button('Customize sidebar',open,'customize-sidebar');
  const divider=element('hr');
  moreContent.append(divider,customize);

  function read(){
    const order=new Map();
    try{
      const saved=JSON.parse(workspaceStorage.getItem(key));
      if(Array.isArray(saved))for(const row of saved){
        if(byId.has(row?.id) && typeof row.visible==='boolean')order.set(row.id,row.visible);
      }
    }catch{}
    // Apply the starter order only to a fresh sidebar. New optional shortcuts
    // stay in More for users who already arranged their own rail.
    if(!order.size)for(const id of defaults)if(byId.has(id))order.set(id,true);
    // Older preferences predate the separate Home shortcut.
    const addHome=byId.has('Browse') && !order.has('Browse');
    for(const app of apps)if(!order.has(app.id))order.set(app.id,app.id==='Browse');
    const rows=Array.from(order,([id,visible])=>({id,visible}));
    if(addHome)rows.unshift(...rows.splice(rows.findIndex(row=>row.id==='Browse'),1));
    return rows;
  }

  let rows=read();
  function apply(){
    let count=0;
    for(const {id,visible} of rows){
      const {trigger,entry}=byId.get(id);
      trigger.hidden=!visible;
      rail.insertBefore(trigger,more);
      entry.hidden=visible;
      moreContent.insertBefore(entry,divider);
      if(!visible)count++;
    }
    divider.hidden=!count;
  }
  apply();

  const dialog=element('dialog','','sidebar-customizer');
  dialog.setAttribute('aria-labelledby','sidebar-customizer-title');
  const header=element('header');
  const title=element('h2','Customize sidebar');
  title.id='sidebar-customizer-title';
  const close=button('',()=>dialog.close());
  close.ariaLabel='Close sidebar customizer';
  close.append(outlineIcon('close'));
  header.append(title,close);
  const description=element('p','Choose which pages appear in the sidebar. Drag to reorder them.');
  const status=element('span','','sr-only');
  status.setAttribute('role','status');
  const list=element('div','','sidebar-app-list');
  dialog.append(header,description,list,status);
  document.body.append(dialog);

  function save(){
    try{workspaceStorage.setItem(key,JSON.stringify(rows));}
    catch{
      rows=read();
      render();
      description.textContent='Could not save the sidebar. Check your available storage and try again.';
      return;
    }
    apply();
    changed();
  }
  function commitOrder(item){
    rows=Array.from(list.children,node=>rows.find(row=>row.id===node.dataset.app));
    save();
    status.textContent=byId.get(item.dataset.app).label+' moved to position '+(rows.findIndex(row=>row.id===item.dataset.app)+1);
  }
  function render(){
    list.replaceChildren();
    for(const row of rows){
      const {label,icon}=byId.get(row.id);
      const item=element('div','','sidebar-app-option');
      item.dataset.app=row.id;
      const toggle=element('label');
      const input=element('input');
      input.type='checkbox';
      input.checked=row.visible;
      input.addEventListener('change',()=>{row.visible=input.checked;save();});
      toggle.append(input,outlineIcon(icon),element('span',label));
      const handle=element('button','','sidebar-grip');
      handle.type='button';
      handle.ariaLabel='Reorder '+label;
      handle.title='Drag or use the up and down arrow keys';
      handle.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown');
      handle.addEventListener('keydown',event=>{
        if(!['ArrowUp','ArrowDown'].includes(event.key))return;
        event.preventDefault();
        const up=event.key==='ArrowUp';
        const sibling=up?item.previousElementSibling:item.nextElementSibling;
        if(!sibling)return;
        if(up)sibling.before(item);else sibling.after(item);
        handle.focus({preventScroll:true});
        item.scrollIntoView({block:'nearest'});
        commitOrder(item);
      });
      item.append(toggle,handle);
      list.append(item);
    }
  }
  let drag;
  function place(){
    const bounds=list.getBoundingClientRect();
    const y=drag.y;
    const delta=y<bounds.top+24?-9:y>bounds.bottom-24?9:0;
    const top=list.scrollTop;
    if(delta)list.scrollTop+=delta;
    const before=Array.from(list.children).find(node=>{
      const rect=node.getBoundingClientRect();
      return node!==drag.item && y<rect.top+rect.height/2;
    });
    if((before ?? null)!==drag.item.nextElementSibling)list.insertBefore(drag.item,before ?? null);
    drag.frame=top!==list.scrollTop?requestAnimationFrame(place):null;
  }
  list.addEventListener('pointerdown',event=>{
    const item=event.target.closest('.sidebar-app-option');
    if(!item || drag || event.button!==0 || event.target.matches('input'))return;
    if(event.pointerType==='touch' && !event.target.closest('.sidebar-grip'))return;
    drag={item,pointer:event.pointerId,start:event.clientY,y:event.clientY,moved:false};
  });
  list.addEventListener('pointermove',event=>{
    if(!drag || event.pointerId!==drag.pointer)return;
    drag.y=event.clientY;
    if(!drag.moved){
      if(Math.abs(drag.y-drag.start)<4)return;
      drag.moved=true;
      list.setPointerCapture(event.pointerId);
      drag.item.classList.add('dragging');
    }
    if(!drag.frame)place();
  });
  function endDrag(cancel){
    const current=drag;
    drag=null;
    if(!current?.moved)return;
    cancelAnimationFrame(current.frame);
    current.item.classList.remove('dragging');
    if(cancel)render();else commitOrder(current.item);
  }
  window.addEventListener('pointerup',event=>{if(drag?.pointer===event.pointerId)endDrag(false);});
  window.addEventListener('pointercancel',event=>{if(drag?.pointer===event.pointerId)endDrag(true);});
  dialog.addEventListener('close',()=>endDrag(true));
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const bounds=dialog.getBoundingClientRect();
    if(event.clientX<bounds.left || event.clientX>bounds.right || event.clientY<bounds.top || event.clientY>bounds.bottom)dialog.close();
  });
  function open(){
    render();
    dialog.showModal();
    list.scrollTop=0;
  }
  window.addEventListener('storage',event=>{
    if(event.key!==key && event.key!==null)return;
    endDrag(true);
    rows=read();
    apply();
    if(dialog.open)render();
    changed();
  });
}
