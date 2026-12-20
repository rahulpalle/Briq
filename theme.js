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
  // Mail routes restore after the static Home markup and deferred shell scripts.
  if(new URLSearchParams(location.search).get('view')==='Email' || location.pathname==='/mail' || location.pathname.startsWith('/mail/')){
    const root=document.documentElement;
    root.dataset.mailStartup='shell';
    document.addEventListener('DOMContentLoaded',()=>{
      const mail=document.querySelector('#local-workspace .comm-connected-mail');
      if(!mail || mail.hasAttribute('data-mail-ready')){
        delete root.dataset.mailStartup;
        return;
      }

      root.dataset.mailStartup='inbox';
      // Keep navigation available even if an account provider stalls.
      setTimeout(()=>delete root.dataset.mailStartup,1500);
    },{once:true});
  }
  media.addEventListener('change',()=>{if(read()==='system')apply('system');});
  window.addEventListener('storage',event=>{
    if(event.key===key || event.key===null)apply(read());
  });
  window.synchronousTheme={preference:read(),theme:resolved(read()),set};
})();
