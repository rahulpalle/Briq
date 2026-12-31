// Render the file itself, not the surrounding workspace or another tab.
async function scoutRenderPage(file,page,signal){
  signal.throwIfAborted();
  if(!Number.isInteger(page) || page<1)throw Error('Choose a page starting at 1.');
  if(scoutEditors().some(({editor})=>editor.routeFile?.id===file.id && (editor.dirty() || editor.busy?.())))
    throw Error('Save the latest edits before reviewing the rendered page.');
  const canvas=document.createElement('canvas');
  let pages=1;
  if(file.type==='Chart'){
    // The report editor uses SVG. Render the same saved data, filters and measures as its image export.
    const report=chartReportView(file.content);
    const plots=report.pages.flatMap(tab=>tab.visuals.map(visual=>({tab,visual})));
    pages=plots.length;
    if(!plots[page-1])throw Error('This report has '+pages+' visuals.');
    const {tab,visual}=plots[page-1],rows=chartFilteredRows(report,tab);
    if(['table','kpi'].includes(visual.kind) || chartFacets(report,visual,rows))
      throw Error('For tables, KPIs and faceted plots, read the report data directly.');
    const measure=report.measures?.find(m=>m.id===visual.measure);
    const shape={...visual,title:chartTitle(visual,report),y:measure?.name || visual.y};
    const rendered=await renderOfficeChartImage({shape,points:chartGroups(report,visual,rows)});
    const image=await createImageBitmap(new Blob([rendered.bytes],{type:'image/png'}));
    try{
      canvas.width=image.width;canvas.height=image.height;
      canvas.getContext('2d').drawImage(image,0,0);
    }finally{image.close();}
  }else{
    if(!['PDF','Doc','Sheet','Slide','Drawing'].includes(file.type))throw Error('Choose a PDF, Office file or open chart.');
    const blob=file.officeBlob?await savedOfficeBlob(file):nativeExport[file.type][3](file);
    const pdf=file.type==='PDF'?blob:await officePreviewPdf(blob,file.officeExtension || officeDefaults[file.type],signal);
    const engine=await pdfEngine();
    const loader=engine.getDocument({data:await pdf.arrayBuffer(),isEvalSupported:false});
    try{
      const doc=await loader.promise;
      pages=doc.numPages;
      if(page>pages)throw Error('This file has '+pages+' pages.');
      const sheet=await doc.getPage(page),bounds=sheet.getViewport({scale:1});
      const viewport=sheet.getViewport({scale:1400/Math.max(bounds.width,bounds.height)});
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      await sheet.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    }finally{await loader.destroy();}
  }
  signal.throwIfAborted();
  const target=document.createElement('canvas');
  for(let size=1280;size>=320;size=Math.floor(size*.75)){
    const scale=Math.min(1,size/Math.max(canvas.width,canvas.height));
    target.width=Math.max(1,Math.round(canvas.width*scale));
    target.height=Math.max(1,Math.round(canvas.height*scale));
    const ctx=target.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,target.width,target.height);ctx.drawImage(canvas,0,0,target.width,target.height);
    const image=target.toDataURL('image/jpeg',.8);
    if(image.length<=65000 && image.startsWith('data:image/jpeg;base64,'))
      return {image,info:{file:file.name,page,pages,width:target.width,height:target.height}};
  }
  throw Error('Could not prepare a readable page preview.');
}

// Controls must be visible in the current Briq page or first-party editor.
// Never accept selectors, scripts, URLs or arbitrary key sequences from a model.
function scoutControlTarget(scope){
  const host=scoutHost(),owner=scoutPageOwner();
  const editor=scoutCurrentEditor(),id=editor?.routeFile?.id;
  if(!owner || host.document.querySelector('#settings-dialog[open]') ||
    (editor ? (!id || id!==scope?.item?.id) : !['page','workspace'].includes(scope?.mode)))
    throw Error('Choose This page and open the target in Briq.');
  const root=owner.document.querySelector(editor?'#editor':'#local-workspace');
  if(!root?.getClientRects().length)throw Error('Open a workspace app or file first.');
  return {root,editor,id,url:owner.location.href,owner};
}
function scoutControlInfo(node){
  // The pane header places its native select over a visible text label.
  const picker=node.matches('.pane-location > select') && node.ownerDocument.body.classList.contains('scout-pane');
  if(!node.isConnected || node.disabled || node.readOnly || node.matches(':disabled,[aria-disabled=true],[aria-readonly=true]') ||
    node.closest('[hidden],[inert],[aria-hidden=true],[contenteditable],dialog,form:has(input[type=password])') ||
    !node.checkVisibility({checkOpacity:!picker,checkVisibilityCSS:true}) ||
    (picker && !node.parentElement.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})))return;
  const rect=node.getBoundingClientRect();
  const hit=node.ownerDocument.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
  if(!hit || !node.contains(hit))return;
  const label=(node.getAttribute('aria-label') || node.title || node.labels?.[0]?.innerText ||
    node.placeholder || (node.matches('button,summary')?node.innerText:'') || '').trim().replace(/\s+/g,' ').slice(0,100);
  if(!label || /password|token|secret|api key|credential|sign in|payment|billing|disconnect|send\b|share\b|publish|delete|trash|remove access|invite|upload|download|export|open link|authorize|run script/i.test(label))return;
  const type=node.matches('select')?'choose':node.matches('textarea,input:not([type=checkbox])')?'fill':'click';
  return {label,type,...(type==='choose'?{options:Array.from(node.options,o=>o.text).slice(0,50)}:{}),
    ...(node.hasAttribute('aria-pressed')?{pressed:node.getAttribute('aria-pressed')}:{}),
    ...(node.matches('input[type=checkbox]')?{checked:node.checked}:{})};
}
function scoutListControls(request,scope,targets=[scoutControlTarget(scope)]){
  request.controls=new Map();
  const limit=Math.floor(90/targets.length);
  for(const target of targets){
    let count=0;
    const office=target.root.querySelector('iframe.office-frame')?.contentDocument;
    const roots=office?[target.root,office]:[target.root];
    scan:for(const root of roots){
      for(const node of root.querySelectorAll('button,summary,select,textarea,input:is([type=text],[type=search],[type=number],[type=date],[type=checkbox])')){
        if(node.matches('button[type=submit],button:not([type])') && node.form)continue;
        const info=scoutControlInfo(node);
        if(!info)continue;
        // Keep composers and delivery behind their own typed tools.
        if(target.frame && (node.closest('.compose-sheet,.messages-compose,.mail-inline-compose,.slack-composer,[role=log]') ||
          /^(?:run|start|join|connect|install|purchase|pay|upgrade|erase|execute|archive|restore|subscribe|grant|cancel|discard)\b/i.test(info.label) ||
          (target.name==='Mail' && !/^search mail$/i.test(info.label))))continue;
        const id=crypto.randomUUID();
        request.controls.set(id,{node,info,target});
        if(++count>=limit)break scan;
      }
    }
  }
  return [...request.controls].map(([id,{info,target}])=>({id,...info,...(target.name?{pane:target.name}:{})}));
}
async function scoutControl(action,request,scope){
  const live=request.submission?.voice?.live;
  const all=()=>{
    if(!live)return request.submission?.voice?[]:[scoutControlTarget(scope)];
    if(!live.panes)return [];
    const targets=scope?.mode==='workspace' && assistantActionsEnabled() && live.targets();
    if(!targets?.length)throw Error('Return to the Scout call and select a visible pane.');
    return targets;
  };
  const same=(a,b)=>a && b && a.root===b.root && a.url===b.url && a.editor===b.editor && a.frame===b.frame;
  const unchanged=(a,b)=>a?.length===b.length && b.every((t,i)=>same(t,a[i]));
  scoutCheckRequest(request);
  if(live?.panes && action.operation==='list' && scope?.mode==='workspace' && assistantActionsEnabled()){
    // Allow the native app to mount on a first-turn request from a blank tab.
    for(let attempt=0;attempt<40 && !live.targets().length;attempt++){
      await new Promise(resolve=>setTimeout(resolve,75));
      scoutCheckRequest(request);
    }
  }
  const targets=all();
  if(!targets.length){
    if(action.operation!=='list')throw Error('Select a current control and use its listed action.');
    return {controls:[],notice:'No call screen is selected yet. Use the connected app or workspace tools directly. Ask which Briq screen to show only if the request is ambiguous.'};
  }
  let observation;
  if(action.operation==='list'){
    if(!unchanged(request.approvedTargets,targets)){
      const where=live?.panes?'the visible call panes ('+targets.map(t=>t.name).join(', ')+')':'the current Briq page';
      await scoutApprove(request,'Let Scout see visible control labels in '+where+' for this request?', 'Show controls',{allowAuto:true});
      scoutCheckRequest(request);
      if(!unchanged(targets,all()))throw Error('The active page changed.');
      request.approvedTargets=targets;
    }
  }else{
    const item=request.controls?.get(action.id);
    const sameTarget=()=>item && all().some(current=>same(item.target,current));
    if(!sameTarget() || item.info.type!==action.operation || typeof action.value!=='string' || action.value.length>2000)
      throw Error('Select a current control and use its listed action.');
    const {node,info}=item;
    const previous=node.value;
    const index=info.type==='choose'?info.options.indexOf(action.value):-1;
    const selectable=()=>info.type!=='choose' || (index>=0 && info.options.lastIndexOf(action.value)===index &&
      node.options[index]?.text===action.value && !node.options[index].matches(':disabled'));
    if(!selectable())throw Error('Choose one unambiguous, enabled option.');
    if(info.type==='fill'){
      const probe=node.cloneNode(false);
      probe.value=action.value;
      if(probe.value!==action.value || !probe.validity.valid || (node.maxLength>=0 && action.value.length>node.maxLength))
        throw Error('The proposed value does not fit this field.');
    }
    if(item.target.frame)await live.indicate(item.target,node,false);
    await scoutApprove(request,'In '+(item.target.name || scope?.item?.name || scope?.pageLabel || scope?.label || 'Briq')+', '+info.type+' “'+info.label+'”'+
      (info.type==='click'?'?':' with the following value?\n\n'+action.value),'Apply',{allowAuto:info.type!=='click'});
    scoutCheckRequest(request);
    if(item.target.frame)await live.indicate(item.target,node,true);
    scoutCheckRequest(request);
    if(!sameTarget() || !selectable() || node.value!==previous || JSON.stringify(scoutControlInfo(node))!==JSON.stringify(info))
      throw Error('The page changed before Scout could use this control.');
    request.controls.clear();
    if(info.type==='click')node.click();
    else{
      if(info.type==='choose')node.selectedIndex=index;
      else node.value=action.value;
      const EventType=node.ownerDocument.defaultView.Event;
      for(const kind of ['input','change'])node.dispatchEvent(new EventType(kind,{bubbles:true}));
    }
    request.applied=true;
    await new Promise(resolve=>setTimeout(resolve,200));
    scoutCheckRequest(request);
    if(!sameTarget())return {dispatched:info.label,pageChanged:true,verified:false};
    // Read back the live element after input/change handlers and rendering.
    // A replaced node, a plain button or a route change has no verifiable state.
    const after=scoutControlInfo(node);
    const stable=after && after.label===info.label && after.type===info.type;
    let verified=false;
    if(stable && info.type!=='click'){
      verified=node.validity.valid && (info.type==='choose'?
        selectable() && node.selectedIndex===index : node.value===action.value);
      if(!verified)throw Error('The page rejected or changed that value. Check the field before continuing.');
    }else if(stable && typeof info.checked==='boolean')verified=after.checked===!info.checked;
    else if(stable && ['true','false'].includes(info.pressed))verified=after.pressed===String(info.pressed==='false');
    observation={dispatched:info.label,verified};
  }
  if(!unchanged(targets,all()))throw Error('The active page changed.');
  return {...observation,controls:scoutListControls(request,scope,targets),notice:observation?.verified?'Visible state confirmed. Saving has not been checked.':'Verify the actual result. Dispatch alone does not prove the change was saved.'};
}
