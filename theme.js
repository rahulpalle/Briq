(()=>{
  const key='synchronous.theme';
  const media=window.matchMedia('(prefers-color-scheme: light)');
  const allowed=new Set(['dark','light','system']);
  const read=()=>{
    try{
      const value=localStorage.getItem(key);
      return allowed.has(value)?value:'dark';
    }catch{return 'dark';}
  };
  const resolved=preference=>preference==='system'?(media.matches?'light':'dark'):preference;
  const apply=preference=>{
    const theme=resolved(preference);
    const root=document.documentElement;
    root.dataset.theme=theme;
    root.dataset.themePreference=preference;
    root.style.colorScheme=theme;
    const meta=document.querySelector('meta[name="color-scheme"]');
    if(meta)meta.setAttribute('content',theme);
    window.synchronousTheme={preference,theme,set};
    window.dispatchEvent(new CustomEvent('synchronous-theme',{detail:{preference,theme}}));
    return theme;
  };
  const set=preference=>{
    const next=allowed.has(preference)?preference:'dark';
    try{localStorage.setItem(key,next);}catch{}
    return apply(next);
  };
  apply(read());
  // Hide static Home markup until navigation and the saved tabs have restored.
  // Keep layout measurable for calendars, editors and scroll restoration.
  if(document.currentScript?.hasAttribute('data-workspace')){
    const root=document.documentElement;
    root.dataset.workspaceStartup='';
    document.addEventListener('DOMContentLoaded',()=>{
      const controller=new AbortController();
      const finish=()=>{
        clearTimeout(fallback);
        controller.abort();
        delete root.dataset.workspaceStartup;
      };
      const fallback=setTimeout(finish,1500);
      const check=()=>{
        if(controller.signal.aborted)return;
        const frames=document.querySelectorAll('iframe.live-tab-body:not([hidden])');
        for(const frame of frames){
          const doc=frame.contentDocument;
          if(!doc || doc.URL==='about:blank' || doc.readyState!=='complete')return;
        }
        if(!frames.length && document.querySelector('#local-workspace .comm-connected-mail:not([data-mail-ready])'))return;
        finish();
      };
      const options={signal:controller.signal};
      document.addEventListener('mail-ready',check,options);
      for(const frame of document.querySelectorAll('iframe.live-tab-body:not([hidden])'))
        frame.addEventListener('load',check,options);
      requestAnimationFrame(check);
    },{once:true});
  }
  media.addEventListener('change',()=>{if(read()==='system')apply('system');});
  window.addEventListener('storage',event=>{
    if(event.key===key || event.key===null)apply(read());
  });
  window.synchronousTheme={preference:read(),theme:resolved(read()),set};
})();
