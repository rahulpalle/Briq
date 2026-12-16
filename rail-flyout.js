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
      title.textContent = name;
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
    trigger.addEventListener('focus', () => {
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
    } else if (trigger === logo || name === 'More' || name === 'New') {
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
    const expanded = content.querySelector('.section-disclosure[open]');
    const scroll = content.scrollTop;
    actions.replaceChildren();
    content.replaceChildren();
    render(name, content, actions, close, anchor);
    if (expanded) content.querySelector('.section-disclosure')?.setAttribute('open','');
    content.scrollTop = scroll;
    if (focused) buttons().find(button => button.ariaLabel === focused)?.focus({preventScroll:true});
    position();
  });
  rail.addEventListener('scroll', position, { passive: true });
  return close;
}
