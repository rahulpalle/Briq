// Shared by the workspace and the standalone meeting client. The host supplies
// its own authenticated loader, viewer and download action.
const attachmentCardsUI=(()=>{
  function node(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  }
  function kind(name,mime=''){
    const ext=name.toLowerCase().split('.').pop();
    if(/^(png|jpe?g|webp|gif|avif|bmp)$/.test(ext) || /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(mime))return 'Image';
    if(ext==='pdf' || mime==='application/pdf')return 'PDF';
    if(/^(xlsx?|ods|csv|tsv)$/.test(ext))return 'Sheet';
    if(/^(docx?|odt)$/.test(ext))return 'Doc';
    if(/^(pptx?|odp)$/.test(ext))return 'Slide';
    if(/^(mov|webm|mp4|m4v)$/.test(ext))return 'Video';
    if(/^(txt|md|log|json|js|css|xml|html|py|sql)$/.test(ext) || /^text\//.test(mime))return 'Text';
    return 'File';
  }
  function describe(item){
    const format={Sheet:'Spreadsheet',Doc:'Document',Slide:'Presentation',PDF:'PDF',Image:item.ext?item.ext.toUpperCase()+' image':'Image',
      Video:'Video',Text:'Text file',Snippet:'Markdown'}[item.type] || item.type;
    const bytes=item.size;
    if(item.missing)return format+' · Preview only';
    if(!Number.isFinite(bytes))return format;
    const size=bytes<1024?bytes+' B':bytes<1048576?Math.round(bytes/1024)+' KB':(bytes/1048576).toFixed(1)+' MB';
    return format+' · '+size;
  }
  // IntersectionObserver registrations are per surface so refreshing a Scout
  // thread cannot cancel thumbnail loads in another pane.
  const pending=new WeakMap(),queue=[];
  let active=0;
  function drain(){
    while(queue.length && active<2){
      const target=queue.shift();
      if(!target.isConnected)continue;
      const {item,detail,render}=pending.get(target);
      active++;
      render(item,target).finally(()=>{
        if(detail)detail.textContent=describe(item);
        active--;
        drain();
      });
    }
  }
  function observe(item,target,render,detail){
    pending.set(target,{item,detail,render});
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      observer.disconnect();
      queue.push(target);
      drain();
    },{rootMargin:'100px'});
    observer.observe(target);
  }
  function card(item,{open,openFile,openTitle='Open in editor',label,icon,expand,download,render}){
    const card=node('div','scout-file-card');
    const control=node('button','scout-file-open');
    control.type='button';
    control.onclick=open;
    control.setAttribute('aria-label',label || 'Preview '+item.name);
    control.title=item.name;
    const target=node('span','scout-file-preview library-card-preview');
    target.dataset.type=item.type;
    target.setAttribute('aria-hidden','true');
    target.append(icon.cloneNode(true));
    const action=node('span','scout-file-expand');
    action.append(expand);
    const footer=node(openFile?'button':'span','scout-file-footer');
    if(openFile){
      footer.type='button';
      footer.onclick=openFile;
      footer.title=openTitle;
      footer.setAttribute('aria-label','Open '+item.name);
    }
    const detail=node('small','',describe(item)),text=node('span');
    text.append(node('strong','',item.name),detail);
    footer.append(icon,text);
    control.append(target,action);
    card.append(control);
    if(openFile)card.append(footer);
    else control.append(footer);
    if(download)card.append(download);
    if(render && item.type!=='File')observe(item,target,render,detail);
    return card;
  }
  // Preview nodes only. Neutral paper and ink inherit the app palette. Keep
  // authored colors where they remain legible, including over tinted cells.
  function rgb(color){
    const match=/^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    return match && match.slice(1).map(Number);
  }
  const neutral=channels=>Math.max(...channels)-Math.min(...channels)<20;
  function luminance(channels){
    return channels.reduce((sum,v,i)=>{
      const n=v/255;
      return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
    },0);
  }
  function previewColors(el,backdrop,cell=false){
    const style=el.style;
    let fill=rgb(style.backgroundColor);
    const ink=rgb(style.color);
    if(fill && !backdrop && neutral(fill)){
      // Keep a shaded cell distinct from the sheet without forcing a fixed gray.
      if(cell && fill[0]<245)style.backgroundColor='var(--hover)';
      else style.removeProperty('background-color');
      fill=null;
    }
    const background=fill || backdrop;
    if(background){
      const light=luminance(background)+.05;
      const text=ink && luminance(ink)+.05;
      if(!text || Math.max(light/text,text/light)<4.5)
        style.color=light>=.23?'#000':'#fff';
    }else if(ink){
      if(neutral(ink))style.removeProperty('color');
      else{
        const light=luminance(ink);
        const accent=style.color;
        style.color='light-dark('+(light<.17?accent:'var(--text-soft)')+', '+(light>.22?accent:'var(--text-soft)')+')';
      }
    }
    return background;
  }
  function themeSlide(page){
    if(!page?.matches('.grid-slide-scene,.mini-slide'))return;
    const background=previewColors(page);
    for(const box of page.children){
      if(box.style.color || box.style.backgroundColor)previewColors(box,background);
    }
  }
  function worksheet({values,grid,range,styles,rows,cols}){
    const cellNode=(tag,text,cls)=>node(tag,cls,text);
    // Previews are capped at 24 columns.
    const columnName=i=>String.fromCharCode(65+i);
    const height=Math.min(rows,Math.max(rows>8?8:6,range?range.r+1:values.length));
    const width=Math.min(cols,Math.max(4,range?range.c+1:Math.max(0,...values.slice(0,rows).map(row=>row?.length || 0))));
    const table=cellNode('span','','scout-worksheet');
    table.style.setProperty('--cols',width);
    table.style.setProperty('--rows',height);
    for(let r=-1;r<height;r++){
      for(let c=-1;c<width;c++){
        if(r<0 || c<0){
          table.append(cellNode('span',c<0?(r<0?'':String(r+1)):columnName(c),'scout-axis'));
          continue;
        }
        const address=columnName(c)+(r+1),cell=grid?.[address],style=styles?.[address];
        const value=grid?cell?.w ?? cell?.v ?? (cell?.f?'='+cell.f:''):values[r]?.[c];
        const node=cellNode('span',String(value ?? '').slice(0,256));
        const fill=style?.fill || (cell?.s?.fgColor?.rgb && '#'+cell.s.fgColor.rgb.slice(-6));
        if(/^#[0-9a-f]{6}$/i.test(fill))node.style.backgroundColor=fill;
        if(/^#[0-9a-f]{6}$/i.test(style?.color))node.style.color=style.color;
        if(fill || style?.color)previewColors(node,null,true);
        if(style?.bold || r===0)node.style.fontWeight='650';
        if(style?.italic)node.style.fontStyle='italic';
        if(style?.align)node.style.textAlign=style.align;
        else if(cell?.t==='n' || /^-?[$€£]?\d[\d.,%]*$/.test(value))node.style.textAlign='right';
        table.append(node);
      }
    }
    return table;
  }
  return {card,kind,worksheet,themeSlide,observe};
})();
