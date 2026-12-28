// Meeting guests have no workspace or saved-file credentials. All preview
// bytes come from the selected file or this participant's meeting session.
const meetingAttachments=(()=>{
  let viewer;
  const scripts=new Map();
  function loadScript(src){
    if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=src;
      script.onload=resolve;
      script.onerror=()=>{scripts.delete(src);reject(Error('Preview engine unavailable'));};
      document.head.append(script);
    }));
    return scripts.get(src);
  }
  function icon(name){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',iconPaths[name]);
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','outline-icon');
    svg.setAttribute('aria-hidden','true');
    svg.append(path);
    return svg;
  }
  function action(label,name,run){
    const button=document.createElement('button');
    button.type='button';
    button.title=label;
    button.className='scout-file-action';
    button.setAttribute('aria-label',label);
    button.append(icon(name));
    button.onclick=run;
    return button;
  }
  async function render(item,target,full=false,page=1){
    try{
      const blob=await item.load();
      if(!target.isConnected)return;
      if(item.type==='PDF'){
        const pdf=await import('./vendor/pdf/pdf.min.mjs');
        pdf.GlobalWorkerOptions.workerSrc=new URL('/vendor/pdf/pdf.worker.min.mjs',location.origin).href;
        const job=pdf.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,stopAtErrors:true});
        try{
          const doc=await job.promise,sheet=await doc.getPage(page);
          const unit=sheet.getViewport({scale:1});
          const viewport=sheet.getViewport({scale:(full?1600:620)/Math.max(unit.width,unit.height)});
          const canvas=document.createElement('canvas');
          canvas.width=viewport.width;
          canvas.height=viewport.height;
          await sheet.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          target.replaceChildren(canvas);
          if(full && doc.numPages>1){
            const nav=document.createElement('span');
            nav.className='meeting-preview-pages';
            for(const delta of [-1,1]){
              const btn=document.createElement('button');
              btn.textContent=delta===1?'Next':'Previous';
              btn.disabled=page+delta<1 || page+delta>doc.numPages;
              btn.onclick=()=>{nav.remove();void render(item,target,true,page+delta);};
              nav.append(btn);
              if(delta<0)nav.append(page+' / '+doc.numPages);
            }
            target.append(nav);
          }
        }finally{await job.destroy();}
      }else if(item.type==='Sheet'){
        const rows=full?100:8,cols=full?24:5;
        let grid,range,values=[];
        if(item.ext==='csv'){
          await loadScript('/query-data.js');
          values=parseCSV(await blob.slice(0,512*1024).text());
        }else{
          await loadScript('/vendor/charts/xlsx-0.20.3.min.js');
          const book=XLSX.read(await blob.arrayBuffer(),{type:'array',sheetRows:rows,cellStyles:true});
          grid=book.Sheets[book.SheetNames.find((_,i)=>!book.Workbook?.Sheets?.[i]?.Hidden)];
          if(!grid)throw Error('No visible worksheet');
          if(grid['!ref'])range=XLSX.utils.decode_range(grid['!ref']).e;
        }
        target.replaceChildren(attachmentCardsUI.worksheet({rows,cols,values,grid,range}));
      }else{
        let text;
        if(item.type==='Text')text=await blob.slice(0,full?512*1024:1800).text();
        else{
          await loadScript('/office-package.js');
          const zip=await readOfficeArchive(blob);
          const path=['word/document.xml','ppt/slides/slide1.xml','content.xml'].find(p=>zip.names.includes(p));
          if(!path)throw Error('No text');
          const xml=await zip.read(path,2000000);
          const doc=new DOMParser().parseFromString(await xml.text(),'application/xml');
          text=Array.from(doc.getElementsByTagNameNS('*','p'),p=>p.textContent).join('\n').trim();
          if(!text)throw Error('No text');
        }
        const pre=document.createElement('pre');
        pre.textContent=text;
        target.replaceChildren(pre);
      }
    }catch{
      const note=document.createElement('span');
      note.className='scout-file-unavailable';
      note.textContent='Preview unavailable';
      target.replaceChildren(note);
    }
  }
  function close(){viewer?.close();}
  function card(asset,load,remove){
    const {name,size}=asset,type=attachmentCardsUI.kind(name),ext=name.split('.').pop().toLowerCase();
    const item={type,name,size,ext,load};
    const fileIcon=type==='PDF'?document.createElement('span'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    if(type==='PDF'){
      fileIcon.className='scout-pdf-icon';
      fileIcon.textContent='PDF';
    }else{
      const use=document.createElementNS(fileIcon.namespaceURI,'use');
      use.setAttribute('href','#home-icon-'+(type==='Sheet'?'sheet':type==='Slide'?'slide':'doc'));
      fileIcon.setAttribute('class','home-app-icon');
      fileIcon.setAttribute('viewBox','0 0 24 24');
      fileIcon.setAttribute('aria-hidden','true');
      fileIcon.append(use);
    }
    const download=()=>action('Download '+name,'export',async event=>{
      const control=event.currentTarget;
      control.disabled=true;
      try{
        const blob=await load();
        if(control.isConnected)downloadMeetingBlob(name,blob);
      }catch{control.title='File unavailable';}
      finally{control.disabled=false;}
    });
    const tool=remove?action('Remove '+name,'close',remove):download();
    tool.classList.add('scout-file-download');
    const open=()=>{
      close();
      const dialog=document.createElement('dialog');
      viewer=dialog;
      dialog.className='scout-file-viewer';
      dialog.setAttribute('aria-label','Preview '+name);
      const head=document.createElement('div'),label=document.createElement('strong');
      head.className='scout-file-head';
      label.textContent=name;
      head.append(fileIcon.cloneNode(true),label);
      if(!remove)head.append(download());
      head.append(action('Close preview','close',close));
      const target=document.createElement('div');
      target.className='scout-file-preview library-card-preview';
      dialog.append(head,target);
      document.body.append(dialog);
      dialog.onclose=()=>{dialog.remove();if(viewer===dialog)viewer=null;};
      dialog.showModal();
      void render(item,target,true);
    };
    return attachmentCardsUI.card(item,{icon:fileIcon,download:tool,expand:icon('expandPreview'),open,render});
  }
  return {card,close};
})();
