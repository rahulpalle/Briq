// Call-only interactive surfaces. Expressions, media and components cross a
// typed boundary. Only the existing isolated QuickJS worker can run a snippet.
const scoutCanvas=(()=>{
  const types=['canvas','prototype','lab','film','evidence','explorer','app'];
  const str=(s,n=80)=>typeof s==='string' && s.trim() && s.length<=n;
  const bounded=n=>Number.isFinite(n)&&Math.abs(n)<=1e12;
  const list=(a,max,min=1)=>Array.isArray(a)&&a.length>=min&&a.length<=max;
  const ok=b=>{if(!b)throw Error('Invalid canvas data');};
  const fmt=n=>Number.isFinite(n)?Number(n.toPrecision(7)).toLocaleString('en-US',{maximumSignificantDigits:7}):'—';
  const display=(v,unit)=>unit==='%'&&Number.isFinite(v)?fmt(Number(v.toFixed(2)))+'%':fmt(v);
  const tone=i=>'var(--series-'+(i%6)+')';
  const compile=scoutCanvasMath.compile;
  function field(row,names){
    const {id,label,min,max,value,step=1,unit='',options}=row;
    ok(str(id,24) && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(id) && !['pi','e','x'].includes(id) &&
      !(id in Object.prototype) && !names.includes(id) && str(label,45) && (unit===''||str(unit,16)));
    names.push(id);
    if(options){
      ok(list(options,20)&&options.every(s=>str(s,40)) && new Set(options).size===options.length &&
        Number.isInteger(value)&&value>=0&&value<options.length);
      return {id,label,value,options:options.slice(),min:0,max:options.length-1,step:1,unit};
    }
    ok([min,max,value,step].every(bounded)&&min<max&&value>=min&&value<=max&&step>0&&step<=max-min);
    return {id,label,min,max,step,value,unit};
  }
  function panel(raw,base){
    try{
      if(raw.type==='film')return scoutFilm.validate(raw,base);
      if(raw.type==='evidence'){
        ok(list(raw.claims,24));
        return {...base,claims:raw.claims.map(({claim,finding,sources})=>{
          ok(str(claim,220)&&str(finding,800)&&list(sources,8)&&sources.every(n=>Number.isInteger(n)&&n>0&&n<=100));
          return {claim,finding,sources:[...new Set(sources)]};
        })};
      }
      if(raw.type==='explorer'){
        ok(list(raw.columns,32,2) && raw.columns.every(c=>str(c,64))&&new Set(raw.columns).size===raw.columns.length);
        return {...base,columns:[...raw.columns]};
      }
      if(raw.type==='app'){
        ok(str(raw.source,12000)&&/\bfunction\s+update\s*\(/.test(raw.source));
        return {...base,initial:appResult(raw.initial),source:raw.source};
      }
      if(raw.type==='lab'){
        const {source,entry,tests}=raw;
        ok(str(source,12000) && str(entry) && /^[A-Za-z_$][\w$]*$/.test(entry)&&list(tests,12));
        return {...base,source,entry,tests:tests.map(({args,expected})=>{
          ok(Array.isArray(args) && JSON.stringify(args).length<=4000 && expected!==undefined && JSON.stringify(expected).length<=2000);
          return {args,expected};
        })};
      }
      if(raw.type==='prototype'){
        ok(list(raw.pages,10));
        const pages=raw.pages.map(({label,title,body,items=[],actions=[]})=>{
          ok(str(label,36)&&str(title,100)&&str(body,480)&&list(items,12,0)&&list(actions,6,0));
          return {label,title,body,items:items.map(([key,value])=>{ok(str(key,70)&&str(value,160));return [key,value];}),
            actions:actions.map(([text,target])=>{ok(str(text,56)&&Number.isInteger(target)&&target>=1&&target<=raw.pages.length);return [text,target];})};
        });
        return {...base,pages};
      }
      if(raw.type!=='canvas')return;
      const {inputs=[],outputs=[],group='',plot,scene}=raw;
      ok(list(inputs,12,0)&&list(outputs,12,0)&&(outputs.length||plot||scene)&&(!group||str(group,32)));
      const names=[],p={...base,group,inputs:inputs.map(r=>field(r,names))};
      p.outputs=outputs.map(({label,expr,unit='',id})=>{
        ok(str(label,54)&&(!unit||str(unit,18)));compile(expr,names);
        if(id!==undefined)field({id,label:'Value',min:0,max:1,value:0},names);
        return {label,expr,unit,id};
      });
      if(plot){
        const {min,max,xLabel,curves}=plot;
        ok(bounded(min)&&bounded(max)&&min<max&&str(xLabel,60)&&list(curves,6));
        p.plot={min,max,xLabel,curves:curves.map(({label,expr})=>{
          ok(str(label,48));compile(expr,[...names,'x']);return {label,expr};
        })};
      }
      if(scene){
        ok(list(scene,64));
        p.scene=scene.map(([type,...parts])=>{
          const len=({dot:3,line:4,box:4,text:2})[type];
          ok(typeof len==='number'&&parts.length===len+1);
          for(const part of parts.slice(0,len))compile(String(part),names);
          const end=parts[len];
          ok(type==='text'?str(end,40):Number.isInteger(end)&&end>=0&&end<6);
          return [type,...parts.slice(0,len).map(String),end];
        });
      }
      return p;
    }catch{return;}
  }
  function describe(p){
    switch(p.type){
      case 'app':return p.initial.heading+' · '+p.initial.text+' · '+p.initial.buttons.join(', ');
      case 'prototype':return p.pages.map(v=>v.label+' · '+v.title+' — '+v.body).join('\n');
      case 'film':return p.scenes.map(s=>s.title+' · '+s.caption).join('\n');
      case 'evidence':return p.claims.map(c=>c.claim+' — '+c.finding+' ['+c.sources.join(', ')+']').join('\n');
      case 'lab':return p.entry+' · '+p.tests.length+' example tests. Run them in the call to check the result.';
      case 'explorer':return p.columns.join(' · ');
      default:{
        const values=Object.fromEntries(p.inputs.map(i=>[i.id,i.value]));
        const lines=p.outputs.map(o=>{
          const v=compile(o.expr,Object.keys(values)).at(values);
          if(o.id)values[o.id]=v;
          return o.label+' · '+display(v,o.unit)+(o.unit && o.unit!=='%'?' '+o.unit:'');
        });
        return [...lines,...p.inputs.map(i=>i.label+' · '+(i.options?.[i.value]??fmt(i.value))+(i.unit?' '+i.unit:'')),
          ...(p.plot?.curves||[]).map(c=>c.label+'(x) = '+c.expr)].join('\n') || 'Interactive drawing';
      }
    }
  }
  // Share only identically defined controls in an explicitly named group.
  function sessions(panels){
    const groups=new Map();
    return panels.map(p=>{
      if(p.type!=='canvas')return {};
      const key=p.group&&JSON.stringify([p.group,p.inputs]);
      const model=key && groups.get(key) || {values:p.inputs.map(f=>f.value),paint:new Set()};
      if(key)groups.set(key,model);
      return {model};
    });
  }
  function el(tag,cls='',value){
    const n=document.createElement(tag);if(cls)n.className=cls;
    if(value!==undefined)n.textContent=value;return n;
  }
  function button(text,fn,cls=''){
    const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;
  }
  function svg(tag,attrs,label){
    const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,v] of Object.entries(attrs))n.setAttribute(key,String(v));
    if(label!==undefined)n.textContent=label;
    return n;
  }
  function download(blob,name){
    const url=URL.createObjectURL(blob),a=el('a');
    a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function menu(label,items,initial,change){
    const select=el('select');select.ariaLabel=label;
    items.forEach((opt,i)=>{const n=el('option','',opt);n.value=i;select.append(n);});
    select.value=initial;select.onchange=()=>change(+select.value);return select;
  }
  function render(host,p,state){
    const root=el('section','canvas-body canvas-'+p.type);host.append(root);
    const signal=new AbortController();
    if(p.type==='canvas')return calculator(root,p,host,state);
    if(p.type==='film')return scoutFilm.render(root,p,host,state,{el,button,download,menu});
    if(p.type==='prototype')prototype(root,p,host,state);
    if(p.type==='app')app(root,p,host,state,signal);
    if(p.type==='lab')lab(root,p,host,state,signal);
    if(p.type==='explorer')explorer(root,p,host,state);
    if(p.type==='evidence'){
      const refs=scoutInline.callSources(state.sources).querySelectorAll('a');
      p.claims.forEach(({claim,finding,sources})=>{
        const item=el('article','canvas-claim'),links=el('div','canvas-line');
        item.append(el('strong','',claim),el('p','',finding));
        for(const i of sources){
          const a=refs[i-1]?.cloneNode(true);
          if(a){a.textContent=new URL(a.href).hostname.replace(/^www\./,'');links.append(a);}
          else links.append(el('small','','Source '+i+' unavailable'));
        }
        item.append(links);root.append(item);
      });
    }
    return ()=>{signal.abort();host.scoutCancel?.();};
  }
  function calculator(root,p,host,state){
    const model=state.model??=sessions([p])[0].model;
    const names=p.inputs.map(f=>f.id);
    const outputs=p.outputs.map(o=>{const fn=compile(o.expr,names);if(o.id)names.push(o.id);return fn;});
    const curves=p.plot?.curves||[];
    const exprs=state.exprs??=curves.map(c=>c.expr);
    let fns=exprs.map(expr=>compile(expr,[...names,'x']));
    const metrics=el('div','canvas-metrics'),controls=el('div','canvas-controls'),error=el('div','canvas-warning');
    error.role='status';
    const labels=p.outputs.map(o=>{
      const value=el('strong'),row=el('div');
      row.append(el('small','',o.label),value,el('small','',o.unit==='%'?'':o.unit));metrics.append(row);return value;
    });
    const scene=p.scene?.map(([shape,...args])=>({shape,end:args.pop(),coords:args.map(a=>compile(a,names))}));
    const art=svg('svg',{viewBox:'0 0 640 260',role:'img','aria-label':p.title});
    const plot=el('div','canvas-plot'),legend=el('div','canvas-line canvas-key');
    if(labels.length)root.append(metrics);
    if(scene)root.append(art);
    if(p.plot)root.append(legend,plot);
    const fields=p.inputs.map((f,i)=>{
      const row=el('div','canvas-field'),title=el('div','canvas-line');
      const update=v=>{
        if(!Number.isFinite(v)||v<f.min||v>f.max||f.options&&!Number.isInteger(v)){error.textContent=f.label+' must be between '+f.min+' and '+f.max+'.';return paint();}
        error.textContent='';model.values[i]=v;
        for(const fn of model.paint)fn();
      };
      const input=f.options?menu(f.label,f.options,model.values[i],update):el('input');
      const range=el('input');
      if(!f.options){
        for(const n of [input,range]){n.min=f.min;n.max=f.max;n.step=f.step;}
        input.type='number';input.ariaLabel=f.label;input.onchange=()=>update(input.valueAsNumber);
        range.type='range';range.ariaLabel=f.label+' slider';range.oninput=()=>update(range.valueAsNumber);
      }
      title.append(el('span','',f.label+(f.unit?' · '+f.unit:'')),input);row.append(title);
      if(!f.options)row.append(range);controls.append(row);
      return {input,range,update};
    });
    if(fields.length)root.append(controls);
    root.append(error);
    const details=el('details'),tools=el('div','canvas-line');
    details.append(el('summary','','Formulas'));
    for(const [i,o] of p.outputs.entries())details.append(el('code','',(o.id||o.label)+' = '+o.expr));
    const derivatives=curves.map((c,i)=>{
      const input=el('input'),note=el('small'),line=el('label','canvas-equation');
      input.type='text';input.maxLength=320;input.value=exprs[i];input.ariaLabel=c.label+' formula';
      input.onchange=()=>{
        try{
          const fn=compile(input.value,[...names,'x']);
          exprs[i]=input.value;fns[i]=fn;error.textContent='';paint();
        }catch(e){input.value=exprs[i];error.textContent=e.message;}
      };
      line.append(el('span','',c.label+'(x)'),input,note);details.append(line);
      return {note,input};
    });
    if(curves.length || labels.length)tools.append(details);
    let timer=0;
    const stop=()=>{cancelAnimationFrame(timer);timer=0;play.textContent='Play';};
    const animate=p.inputs.findIndex(f=>f.id==='time'&&!f.options);
    const play=button('Play',()=>{
      if(timer){stop();return;}
      const f=p.inputs[animate],start=performance.now(),delta=f.max-f.min;
      const at=model.values[animate]===f.max?f.min:model.values[animate];
      const tick=t=>{
        if(!host.isConnected || host.ownerDocument.defaultView?.frameElement?.hidden)return stop();
        const v=Math.min(f.max,at+delta*(t-start)/8000);
        fields[animate].update(Number(v.toPrecision(5)));
        if(v===f.max)return stop();
        timer=requestAnimationFrame(tick);
      };
      play.textContent='Pause';timer=requestAnimationFrame(tick);
    });
    if(animate>=0)tools.append(play);
    function reset(){
      stop();model.values=p.inputs.map(f=>f.value);
      curves.forEach((c,i)=>{derivatives[i].input.value=exprs[i]=c.expr;fns[i]=compile(c.expr,[...names,'x']);});
      error.textContent='';for(const fn of model.paint)fn();
    }
    if(fields.length||curves.length)tools.append(button('Reset',reset));
    root.append(tools);
    let env={},result=[];
    function paint(){
      env={};
      fields.forEach(({input,range},i)=>{input.value=range.value=model.values[i];env[p.inputs[i].id]=model.values[i];});
      result=outputs.map((fn,i)=>{
        const v=fn.at(env),o=p.outputs[i];if(o.id)env[o.id]=v;
        labels[i].textContent=display(v,o.unit);return v;
      });
      if(scene){
        art.replaceChildren();
        for(const {shape,end,coords} of scene){
          const args=coords.map(f=>f.at(env));
          if(args.some(a=>!Number.isFinite(a)||Math.abs(a)>1e5))continue;
          const [x,y,b,c]=args;
          if(shape==='text')art.append(svg('text',{x,y,fill:tone(0),'text-anchor':'middle','font-size':17},end));
          if(shape==='dot'&&b>0)art.append(svg('circle',{cx:x,cy:y,r:b,fill:tone(end)}));
          if(shape==='line')art.append(svg('line',{x1:x,y1:y,x2:b,y2:c,stroke:tone(end),'stroke-width':3}));
          if(shape==='box'&&b>0&&c>0)art.append(svg('rect',{x,y,width:b,height:c,rx:4,fill:tone(end)}));
        }
      }
      if(p.plot){
        const {min,max,xLabel}=p.plot;
        const samples=fns.map(fn=>Array.from({length:161},(_,j)=>fn.at({...env,x:min+(max-min)*j/160})));
        const values=samples.flat().filter(Number.isFinite);
        const graph=svg('svg',{viewBox:'0 0 600 224',role:'img','aria-label':p.title});
        plot.replaceChildren(graph);
        if(!values.length){legend.replaceChildren();plot.textContent='No defined points in this range.';return;}
        let low=Math.min(...values),high=Math.max(...values);
        if(low===high){low-=1;high+=1;}
        if(!Number.isFinite(high-low)||low===high){plot.textContent='Choose a smaller range.';return;}
        const label=(x,y,text,anchor='middle')=>graph.append(svg('text',{x,y,fill:'var(--soft)','text-anchor':anchor,'font-size':14},text));
        for(let i=0;i<=4;i++){
          const y=14+i*40;
          graph.append(svg('line',{x1:78,x2:576,y1:y,y2:y,stroke:'var(--border)'}));
          label(70,y+5,Number((high-(high-low)*i/4).toPrecision(4)),'end');
          label(78+i*124.5,196,Number((min+(max-min)*i/4).toPrecision(4)));
        }
        label(323,220,xLabel);legend.replaceChildren();
        samples.forEach((samples,i)=>{
          let d='',op='M';
          samples.forEach((v,j)=>{
            if(!Number.isFinite(v)){op='M';return;}
            d+=op+(78+498*j/160)+' '+(14+160*((high-v)/(high-low))).toFixed(2);op='L';
          });
          graph.append(svg('path',{d,fill:'none',stroke:tone(i),'stroke-width':2.8,'stroke-linejoin':'round'}));
          const key=el('span','',curves[i].label);key.style.setProperty('--key',tone(i));legend.append(key);
          const derivative=fns[i].derivative(env);
          derivatives[i].note.textContent=derivative?'Derivative · '+derivative:'';
        });
      }
    }
    model.paint.add(paint);paint();
    host.scoutContext=()=>({inputs:env,formulas:exprs,results:result,calculation:p.outputs.map(o=>o.expr)});
    host.scoutModel=model;
    host.scoutCommand=cmd=>{
      if(/^(?:reset|restart) (?:the )?(?:calculator|canvas|controls)$/.test(cmd))return ()=>{reset();return '';};
      if(animate>=0 && /^(?:play|pause) (?:the )?(?:simulation|canvas|animation)$/.test(cmd))return ()=>{if(cmd.startsWith('play')!==!!timer)play.click();return '';};
      const m=/^(?:(?:please|now|can you|could you|what if (?:we|i)) )*(set|change|make|adjust|increase|decrease|raise|lower|drop|reduce|cut|boost) (?:the |my |our )?(.+?) (to|by|=) (.+?)$/.exec(cmd);
      if(!m)return;
      const [,verb,label,mode,raw]=m;
      const i=p.inputs.findIndex(f=>[f.label.toLowerCase(),f.id.toLowerCase()].includes(label));
      if(i<0)return;
      const f=p.inputs[i],quantity=raw.replace(/^[$€£]/,'').replaceAll(',','').match(/^(-?\d*\.?\d+)(?: (?:dollars?|euros?|units?|percentage points?)|( ?%| percent))?$/);
      if(!f.options && !quantity)return;
      if(f.options && mode==='by')return;
      const v=f.options?f.options.findIndex(o=>o.toLowerCase()===raw):Number(quantity[1]);
      return ()=>{
        stop();
        const delta=quantity?.[2]?model.values[i]*v/100:v;
        const direction=/^(decrease|lower|drop|reduce|cut)$/.test(verb)?-1:1;
        fields[i].update(mode==='by'?Number((model.values[i]+direction*delta).toPrecision(12)):v);
        return error.textContent;
      };
    };
    return ()=>{stop();model.paint.delete(paint);};
  }

  // A prototype can move between its own pages. Its links are page indices,
  // never URLs, form submissions, provider actions or model-generated markup.
  function prototype(root,p,host,state){
    const pages=state.pages??=structuredClone(p.pages);
    const nav=el('div','canvas-line canvas-nav'),page=el('div','canvas-site');
    root.append(nav,page);
    function go(index){
      state.at=index;
      const current=pages[index];
      nav.replaceChildren();
      pages.forEach(({label},i)=>{
        const b=button(label,()=>go(i));b.ariaPressed=i===index;nav.append(b);
      });
      const edit=button(state.edit?'Done':'Edit copy',()=>{state.edit=!state.edit;go(index);});
      nav.append(edit);
      function copy(label,source,key,tag,max){
        const n=el(state.edit?(max>120?'textarea':'input'):tag);
        if(state.edit){
          n.value=source[key];n.maxLength=max;n.ariaLabel=label;
          n.oninput=()=>{source[key]=n.value;};
        }else n.textContent=source[key];
        return n;
      }
      page.replaceChildren(copy('Heading',current,'title','h2',100),copy('Description',current,'body','p',480));
      const cards=el('div','canvas-tiles'),links=el('div','canvas-line');
      current.items.forEach((item,i)=>{
        const card=el('article');card.append(copy('Card '+(i+1),item,0,'strong',70),copy('Detail '+(i+1),item,1,'p',160));cards.append(card);
      });
      current.actions.forEach(([text,target])=>links.append(button(text,()=>go(target-1),'canvas-cta')));
      page.append(cards,links);
    }
    host.scoutContext=()=>({page:pages[state.at].label,title:pages[state.at].title,preview:true});
    host.scoutCommand=cmd=>{
      const target=pages.findIndex(v=>['preview '+v.label.toLowerCase(),'show prototype page '+v.label.toLowerCase()].includes(cmd));
      if(target>=0)return ()=>{go(target);return '';};
    };
    go(state.at??0);
  }
  // An open-ended local app is a pure reducer. QuickJS sees only its own
  // small state and a single local action, never workspace or DOM handles.
  function appResult(data){
    ok(data && typeof data==='object' && data.state!==undefined && JSON.stringify(data).length<=2000);
    const {state,heading,text='',metrics=[],buttons=[],fields=[]}=data;
    ok(list(fields,6,0)&&fields.every(label=>str(label,48)) && new Set(fields).size===fields.length);
    ok(str(heading,96)&&(text===''||str(text,400))&&list(metrics,12,0)&&list(buttons,16,0));
    ok(buttons.every(b=>str(b,44))&&new Set(buttons).size===buttons.length);
    ok(metrics.every(r=>list(r,2,2)&&str(r[0],60)&&(str(r[1],120)||bounded(r[1]))));
    return {state,heading,text,metrics,buttons,fields};
  }
  function app(root,p,host,state,lifetime){
    const content=el('div','canvas-site'),actions=el('div','canvas-line'),feedback=el('small');
    const details=el('details'),editor=el('textarea','canvas-code');
    editor.maxLength=12000;editor.ariaLabel='App function';editor.value=state.source??p.source;
    editor.spellcheck=false;
    details.append(el('summary','','Edit logic'),editor);
    const stack=state.stack??=[];
    const undo=button('Undo',()=>{if(stack.length){state.now=stack.pop();draw();}});
    const reset=button('Reset',()=>{state.now=null;stack.length=0;draw();});
    function draw(){
      const now=state.now||p.initial;
      feedback.textContent=now.fields.length?'Local preview · Use sample data only':'Local preview';
      const controls=el('div','canvas-line'),tiles=el('div','canvas-tiles');
      for(const [label,value] of now.metrics){
        const tile=el('article');tile.append(el('small','',label),el('strong','',String(value)));tiles.append(tile);
      }
      const fields=now.fields.map(label=>{
        const input=el('input');
        input.type='text';input.autocomplete='off';input.ariaLabel=input.placeholder=label;
        input.maxLength=160;input.spellcheck=false;return input;
      });
      for(const label of now.buttons)controls.append(button(label,()=>run(label),'canvas-cta'));
      content.replaceChildren(el('h2','',now.heading),el('p','',now.text),tiles,...fields,controls);
      undo.disabled=!stack.length;
    }
    async function run(label){
      if(state.pending)return;
      const previous=state.now||p.initial;
      const token=state.pending={};
      feedback.textContent='Calculating…';content.inert=true;undo.disabled=reset.disabled=editor.disabled=true;
      try{
        const {results}=await scoutTestSnippet({type:'Snippet',content:editor.value},{
          entry:'update',tests:[{args:JSON.stringify([previous.state,label,Array.from(content.querySelectorAll('input'),n=>n.value)]),expected:'null'}]
        },lifetime.signal);
        lifetime.signal.throwIfAborted();
        const next=appResult(results[0]?.actual);
        stack.push(previous);if(stack.length>30)stack.shift();
        state.now=next;draw();
      }catch{feedback.textContent='This step could not run. Check the function or reset the preview.';}
      finally{
        if(state.pending===token)state.pending=null;
        content.inert=false;undo.disabled=!stack.length;editor.disabled=reset.disabled=false;
      }
    }
    editor.oninput=()=>{state.source=editor.value;};
    actions.append(undo,reset,feedback);root.append(content,actions,details);draw();
    host.scoutContext=()=>({preview:true,steps:stack.length});
    host.scoutCommand=cmd=>{
      const target=/^(?:press|tap|click|choose) (?:the )?(.+?)(?: button)? (?:in|on) (?:the )?(?:app|preview)$/.exec(cmd);
      const label=target && (state.now||p.initial).buttons.find(b=>b.toLowerCase()===target[1]);
      if(label)return ()=>{void run(label);return '';};
    };
  }
  function lab(root,p,host,state,lifetime){
    const editor=el('textarea','canvas-code'),report=el('div','canvas-results');
    editor.ariaLabel='JavaScript source';editor.maxLength=12000;editor.spellcheck=false;editor.value=state.source??p.source;
    const stop=()=>{state.task?.abort();state.task=null;};
    editor.oninput=()=>{stop();state.source=editor.value;report.replaceChildren();state.passed=null;run.disabled=false;};
    const run=button('Run tests',async()=>{
      stop();
      const task=state.task=new AbortController();
      run.disabled=true;report.textContent='Running in isolation…';
      try{
        const result=await scoutTestSnippet({type:'Snippet',content:editor.value},{
          entry:p.entry,tests:p.tests.map(t=>({args:JSON.stringify(t.args),expected:JSON.stringify(t.expected)}))
        },AbortSignal.any([task.signal,lifetime.signal]));
        if(task.signal.aborted||lifetime.signal.aborted)return;
        state.passed=result.passed;
        report.replaceChildren(el('strong','',result.passed+' of '+result.total+' passed'));
        result.results.forEach(({pass,actual,error},i)=>{
          const t=p.tests[i];
          report.append(el('code','',(pass?'✓ ':'✕ ')+p.entry+'('+JSON.stringify(t.args).slice(1,-1)+') → '+
            (error||JSON.stringify(actual))+(pass?'':' · Expected '+JSON.stringify(t.expected))));
        });
      }catch(e){if(!task.signal.aborted)report.textContent=e.message;}
      finally{if(state.task===task){run.disabled=false;state.task=null;}}
    },'canvas-cta');
    const actions=el('div','canvas-line');
    actions.append(run,button('Reset',()=>{editor.value=p.source;editor.oninput();}),el('small','','Isolated JavaScript · '+p.tests.length+' examples'));
    root.append(editor,actions,report);
    host.scoutContext=()=>({entry:p.entry,passed:state.passed,total:p.tests.length});
    host.scoutCommand=cmd=>{if(/^(?:run|rerun) (?:the |these )?(?:code tests|tests|example tests)$/.test(cmd))return ()=>{run.click();return '';};};
  }
  function explorer(root,p,host,state){
    const pick=el('input'),status=el('small'),tools=el('div','canvas-line'),chart=el('div','canvas-bars');
    pick.type='file';pick.accept='.csv,text/csv';pick.hidden=true;pick.ariaLabel='Local CSV';
    const methods=['Count','Sum','Average','Min','Max'];
    let group,measure,operation,reader,rows=[];
    const filter=el('input');filter.type='search';filter.placeholder='Filter groups';filter.ariaLabel='Filter groups';
    function plot(){
      const shown=rows.filter(r=>r[0].toLowerCase().includes(filter.value.toLowerCase()));
      const max=shown.reduce((m,r)=>Math.max(m,Math.abs(r[1]||0)),0)||1;
      chart.replaceChildren();
      for(const [label,v] of shown.slice(0,100)){
        const row=el('div','canvas-line'),bar=el('div','canvas-bar');
        bar.style.setProperty('--w',100*Math.abs(v||0)/max+'%');
        row.append(el('span','',label||'(blank)'),bar,el('strong','',fmt(v)));chart.append(row);
      }
      if(shown.length>100)chart.append(el('small','','Showing 100 of '+shown.length+' groups. Filter to narrow the results.'));
    }
    filter.oninput=plot;
    const exportData=button('Download CSV',()=>{
      const escape=s=>typeof s==='number'?String(s):'"'+String(s??'').replace(/^\s*[=+\-@]/,"'$&").replaceAll('"','""')+'"';
      if(state.matrix)download(new Blob([state.matrix.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv'}),'summary.csv');
    });
    async function read(file,header=false){
      reader?.abort();const task=reader=new AbortController();
      status.textContent='Reading locally…';exportData.disabled=true;chart.replaceChildren();rows=[];state.matrix=null;
      const limit=64*1024*1024;
      try{
        if(file.size>limit)throw Error('Choose a CSV up to 64 MiB.');
        if(header){
          tools.replaceChildren();
          const cols=await readGroupedCSV(file,null,task.signal,limit);
          task.signal.throwIfAborted();state.columns=cols;state.file=file;
          state.options=[0,Math.min(1,cols.length-1),0];populate();
        }
        const cols=state.columns;
        const result=await readGroupedCSV(file,{group:cols[group.value],measure:cols[measure.value],operation:methods[operation.value]},task.signal,limit);
        task.signal.throwIfAborted();
        state.matrix=result.matrix;rows=result.matrix.slice(1).sort((a,b)=>(b[1]??-Infinity)-(a[1]??-Infinity));
        status.textContent=result.count.toLocaleString('en-US')+' records · '+rows.length+' groups · Local only';
        exportData.disabled=false;plot();
      }catch(e){if(!task.signal.aborted)status.textContent=e.message;}
    }
    function populate(){
      const change=()=>{state.options=[+group.value,+measure.value,+operation.value];read(state.file);};
      const cols=state.columns;
      group=menu('Group by',cols,state.options[0],change);measure=menu('Measure',cols,state.options[1],change);
      operation=menu('Calculate',methods,state.options[2],change);
      tools.replaceChildren(group,operation,measure);
    }
    const top=el('div','canvas-line');
    top.append(button('Choose CSV',()=>pick.click(),'canvas-cta'),pick,exportData);
    pick.onchange=()=>{if(pick.files[0])read(pick.files[0],true);};
    status.textContent='Group and compare a local CSV up to 64 MiB. The file stays on this device.';
    exportData.disabled=true;root.append(top,status,tools,filter,chart);
    if(state.file){populate();read(state.file);}
    host.scoutCancel=()=>reader?.abort();
  }
  // General requests use the same schema regardless of topic or language.
  function requested(s){
    return /\b(?:interactive canvas|mini[ -]?app|custom tool|interactive tool|working (?:app|demo|prototype)|(?:build|make|create|design|draft) (?:me )?(?:a |an )?(?:web ?site|web ?app|simple app|mock ?site|landing page)|calculator|sliders?|sandbox|playground|adjustable|tweakable|interactive (?:tool|demo|exercise|app|page|model|planner|lesson|prototype|dashboard)|prototype|wireframe|mock[ -]?up|landing page|website preview|practice coding|test cases|coding exercise|code lab|code runner|runnable (?:example|code)|simulate|simulation of|seasonal forecast|backtest|prediction intervals?|data explorer|explore (?:a |my |this )?csv|evidence map|fact.check|claim by claim|storyboard|video editor|narrated video|video with (?:narration|captions)|animate a|motion graphics|video explainer)\b/i.test(s);
  }
  // Offline entry points use locally computed, editable examples. More
  // specific briefs go to the normal model with its source controls.
  function local(input){
    const cmd=input.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/^(?:(?:please|hey scout,?|could you|can you|would you) )+/,'');
    const open=cmd.replace(/^(?:show|open|start|launch|give|make|create)(?: me)? (?:an? |the )?/,'');
    if(/^(?:csv (?:data )?explorer|data explorer|explore (?:my |a )?csv)$/.test(open))
      return {type:'explorer',name:'Data',title:'Explore a CSV',columns:['Category','Value']};
    if(/^(?:video editor|storyboard|movie editor)$/.test(open))
      return {type:'film',name:'Video',title:'Edit scenes',scenes:[{title:'Opening scene',caption:'',seconds:4}]};
    const eq=/^(?:graph|plot|draw|show)(?: me)? (?:y|f\(x\))\s*=\s*([^=]+?)(?: from (-?\d+(?:\.\d+)?) to (-?\d+(?:\.\d+)?))?$/.exec(cmd);
    if(eq){
      const formula=eq[1].replace(/(\d)(?=x\b)/g,'$1*');
      try{compile(formula,['x']);}catch{return;}
      if(eq[2] && +eq[2]>=+eq[3])return;
      return {type:'canvas',name:'Function',title:'y = '+eq[1],plot:{xLabel:'x',min:+(eq[2]??-10),max:+(eq[3]??10),curves:[{label:'f',expr:formula}]}};
    }
    if(/^(?:interactive canvas|graphing calculator|formula editor)$/.test(open))
      return {type:'canvas',name:'Canvas',title:'Explore a function',inputs:[{id:'a',label:'Scale',min:-5,max:5,step:.1,value:1}],
        plot:{xLabel:'x',min:-5,max:5,curves:[{label:'f',expr:'a*x^2'}]}};
  }
  return {types,requested,local,panel,describe,render,sessions};
})();
