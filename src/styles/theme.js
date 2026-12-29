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
  // Only visual settings are shared with standalone pages and editor frames.
  const visualKey='briq.appearance';
  const contrast=matchMedia('(prefers-contrast: more)');
  const fonts={Default:'',System:'system-ui',Serif:'Georgia, serif',Mono:'monospace'};
  for(const name of ['Instrument Sans','DM Sans','Manrope','Plus Jakarta Sans','Space Grotesk','Work Sans','Nunito','Sora','Roboto','Open Sans','Montserrat','Source Sans 3','Playfair Display','Lora','Source Serif 4','JetBrains Mono','Fira Code']){
    fonts[name]='"Briq '+name+'", system-ui, sans-serif';
  }
  function readVisual(){
    try{return JSON.parse(localStorage.getItem(visualKey))||{}}catch{return {}}
  }
  let visual=readVisual(), hasAccountPreferences=false;
  function renderVisual(){
    const root=document.documentElement;
    const palette=visual[root.dataset.theme]||{};
    function property(name,value){
      if(value)root.style.setProperty('--'+name,value);
      else root.style.removeProperty('--'+name);
    }
    const hex=value=>/^#[0-9a-f]{6}$/i.test(value)?value:null;
    const accent=hex(palette.accent);
    for(const name of ['bg','text','accent'])property(name,hex(palette[name]));
    root.classList.toggle('custom-palette',!!(accent||hex(palette.bg)||hex(palette.text)));
    const paletteId=JSON.stringify([hex(palette.bg),hex(palette.text)]);
    if(renderVisual.paletteId!==paletteId){
      renderVisual.paletteId=paletteId;
      window.dispatchEvent(new Event('briq-palette'));
    }
    if(accent){
      const [r,g,b]=accent.slice(1).match(/../g).map(pair=>{
        const c=parseInt(pair,16)/255;
        return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
      });
      property('accent-ink',0.2126*r+0.7152*g+0.0722*b>0.179?'#000':'#fff');
    }else property('accent-ink',null);
    const font=Object.hasOwn(fonts,visual.font)?fonts[visual.font]:'';
    property('briq-font',font);
    root.classList.toggle('custom-font',!!font);
    for(const id of ['ui','content','code']){
      const size=visual[id+'Size'];
      const valid=Number.isInteger(size)&&size>=10&&size<=24;
      root.classList.toggle('pref-'+id,valid);
      property('pref-'+id,valid?size+'px':null);
    }
    root.classList.toggle('more-contrast',visual.contrast==='On'||((!visual.contrast||visual.contrast==='System')&&contrast.matches));
  }
  function setAppearance({light,dark,font,contrast,uiSize,contentSize,codeSize}){
    hasAccountPreferences=true;
    visual={light,dark,font,contrast,uiSize,contentSize,codeSize};
    renderVisual();
    try{localStorage.setItem(visualKey,JSON.stringify(visual))}catch{}
  }
  contrast.addEventListener('change',renderVisual);
  const resolved=preference=>preference==='system'?(media.matches?'light':'dark'):preference;
  const fadeMs=320;
  let fadeTimer=0;
  const reduceMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  function crossfade(update){
    // The browser can skip the animation on resize, timeout or a newer switch.
    // The theme update still runs even when the snapshot is skipped.
    document.startViewTransition(update).ready.catch(error=>{
      if(!['AbortError','InvalidStateError','TimeoutError'].includes(error.name))throw error;
    });
  }
  const canCrossfade=()=>window===top && typeof document.startViewTransition==='function' && !reduceMotion();
  const fade=()=>{
    if(reduceMotion())return;
    const root=document.documentElement;
    root.classList.add('theme-fade');
    void root.offsetWidth;
    clearTimeout(fadeTimer);
    fadeTimer=setTimeout(()=>root.classList.remove('theme-fade'),fadeMs+40);
  };
  const syncFrames=(preference,instant)=>{
    for(const frame of document.querySelectorAll('iframe')){
      try{
        const peer=frame.contentWindow?.synchronousTheme;
        if(peer && peer.preference!==preference)peer.follow(preference,instant);
      }catch{}
    }
  };
  const apply=(preference,instant)=>{
    const theme=resolved(preference);
    const root=document.documentElement;
    if(!instant && root.dataset.theme && root.dataset.theme!==theme)fade();
    root.dataset.theme=theme;
    root.dataset.themePreference=preference;
    root.style.colorScheme=theme;
    const meta=document.querySelector('meta[name="color-scheme"]');
    if(meta)meta.setAttribute('content',theme);
    window.synchronousTheme={preference,theme,set,follow,fade,fonts,setAppearance};
    renderVisual();
    window.dispatchEvent(new CustomEvent('synchronous-theme',{detail:{preference,theme}}));
    return theme;
  };
  const follow=(preference,instant)=>apply(allowed.has(preference)?preference:'dark',instant);
  const commit=(preference,instant)=>{
    try{localStorage.setItem(key,preference);}catch{}
    const theme=apply(preference,instant);
    syncFrames(preference,instant);
    return theme;
  };
  const set=preference=>{
    const next=allowed.has(preference)?preference:'dark';
    if(canCrossfade() && document.documentElement.dataset.theme!==resolved(next)){
      const theme=resolved(next);
      window.synchronousTheme={preference:next,theme,set,follow,fade,fonts,setAppearance};
      crossfade(()=>commit(next,true));
      return theme;
    }
    return commit(next,false);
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
  media.addEventListener('change',()=>{
    if(read()!=='system')return;
    if(canCrossfade() && document.documentElement.dataset.theme!==resolved('system')){
      crossfade(()=>{apply('system',true);syncFrames('system',true);});
    }else{apply('system');syncFrames('system');}
  });
  window.addEventListener('storage',event=>{
    if(!hasAccountPreferences && (event.key===visualKey || event.key===null)){visual=readVisual();renderVisual()}
    if(event.key===key || event.key===null){
      const instant=window!==top;
      apply(read(),instant);
      syncFrames(read(),instant);
    }
  });
})();
