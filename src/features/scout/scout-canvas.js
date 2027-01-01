// Call-only interactive surfaces. Expressions, media and components cross a
// typed boundary. Only the existing isolated QuickJS worker can run a snippet.
const scoutCanvas=(()=>{
  const types=['canvas','prototype','lab','film','evidence','explorer','app','board'];
  const str=(s,n=80)=>typeof s==='string' && s.trim() && s.length<=n;
  const bounded=n=>Number.isFinite(n)&&Math.abs(n)<=1e12;
  const list=(a,max,min=1)=>Array.isArray(a)&&a.length>=min&&a.length<=max;
  const ok=b=>{if(!b)throw Error('Invalid canvas data');};
  const fmt=n=>Number.isFinite(n)?Number(n.toPrecision(7)).toLocaleString('en-US',{maximumSignificantDigits:7}):'—';
  const display=(v,unit)=>Number.isFinite(v)&&money(unit)&&!Number.isInteger(v)?
    v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:Math.abs(v)<.01?6:2}):
    unit==='%'&&Number.isFinite(v)?fmt(Number(v.toFixed(2)))+'%':
    Number.isFinite(v)&&/^(?:radians?|rad)$/i.test(unit)?fmt(Number(v.toPrecision(4))):fmt(v);
  const tone=i=>'var(--series-'+(i%6)+')';
  const currency={__proto__:null,USD:'$',EUR:'€',GBP:'£',JPY:'¥','$':'$','€':'€','£':'£','¥':'¥'};
  const money=unit=>currency[unit]||'';
  const amount=(v,unit)=>Number.isFinite(v)&&money(unit)?
    (v<0?'−':'')+money(unit)+display(Math.abs(v),unit):display(v,unit);
  const formatted=(v,u)=>amount(v,u)+(u&&u!=='%'&&!money(u)&&Number.isFinite(v)?' '+u:'');
  // Older saved models have labels but no explicit axis or target bindings.
  // Infer only unambiguous numeric fields in compatible units.
  function binding(inputs,id,label,unit=''){
    const candidates=inputs.filter(f=>!f.options && (id?f.id===id:
      (money(f.unit)||f.unit)===(money(unit)||unit) && f.label.toLowerCase()===label.toLowerCase()));
    return candidates.length===1?candidates[0].id:undefined;
  }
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
  function panel(raw,base,validShape){
    try{
      if(raw.type==='film')return scoutFilm.validate(raw,base,validShape);
      if(raw.type==='board'){
        const {lanes,items=[]}=raw;
        ok(list(lanes,6,2) && lanes.every(l=>str(l,36)) && new Set(lanes.map(s=>s.trim().toLowerCase())).size===lanes.length);
        ok(list(items,80,0));
        return {...base,lanes:lanes.map(s=>s.trim()),items:items.map(({title,detail='',lane=1})=>{
          ok(str(title,96) && (detail===''||str(detail,240)) && Number.isInteger(lane) && lane>=1 && lane<=lanes.length);
          return {title:title.trim(),detail:detail.trim(),lane};
        })};
      }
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
      const {inputs=[],outputs=[],group='',plot,scene,space}=raw;
      ok(list(inputs,12,0)&&list(outputs,12,0)&&(outputs.length||plot||scene||space)&&(!group||str(group,32)));
      const names=[],p={...base,group,inputs:inputs.map(r=>field(r,names))};
      p.outputs=outputs.map(({label,expr,unit='',id,targetFor})=>{
        ok(str(label,54)&&(!unit||str(unit,18)));compile(expr,names);
        if(id!==undefined)field({id,label:'Value',min:0,max:1,value:0},names);
        const goal=/^(.+?) (?:required|needed|target)$/i.exec(label);
        const key=(targetFor || goal) && binding(p.inputs,targetFor,goal?.[1]||'',unit);
        // Legacy break-even models sometimes used 0 as the sentinel when
        // price cannot cover unit cost. A missing threshold is not zero sales.
        if(key && /\bbreak[ -]?even\b/i.test(base.name+' '+base.title) &&
          /^if\(gt\([^,()]+,[^,()]+\),ceil\(.+\/.+\),0\)$/.test(expr.replace(/\s/g,'')))
          expr=expr.replace(/,\s*0\s*\)\s*$/,',0/0)');
        return {label,expr,unit,id,...(key?{targetFor:key}:{})};
      });
      if(plot){
        const {min,max,xLabel,curves}=plot;
        ok(bounded(min)&&bounded(max)&&min<max&&str(xLabel,60)&&list(curves,6));
        p.plot={min,max,xLabel,curves:curves.map(({label,expr})=>{
          ok(str(label,48));compile(expr,[...names,'x']);return {label,expr};
        })};
        const key=binding(p.inputs,plot.xInput,xLabel.replace(/\s+(?:sold|used|completed)$/i,''));
        if(key)p.plot.xInput=key;
        if(str(plot.yUnit,18))p.plot.yUnit=plot.yUnit;
        else if(key && money(p.outputs[0]?.unit) && p.outputs.every(o=>o.unit===p.outputs[0].unit) &&
          curves.every(c=>/^(?:sales|revenue|costs?|profit|expenses?)$/i.test(c.label)))p.plot.yUnit=p.outputs[0].unit;
      }
      if(space){
        const {radius,points,edges=[],faces=[]}=space;
        ok(!scene && bounded(radius) && radius>0 && list(points,64,2) && list(edges,120,0));
        ok(list(faces,64,0));
        p.space={radius,faces:faces.map(face=>{
          ok(list(face,12,3) && new Set(face).size===face.length && face.every(i=>Number.isInteger(i)&&i>=0&&i<points.length));
          return face.slice();
        }),points:points.map(row=>{
          ok(list(row,4,3) && (row[3]===undefined||row[3]===''||str(row[3],36)));
          const xyz=row.slice(0,3).map(v=>{ok(bounded(v)||str(v,200));compile(String(v),names);return String(v);});
          return [...xyz,row[3]||''];
        }),edges:edges.map(pair=>{
          ok(list(pair,2,2)&&pair[0]!==pair[1]&&pair.every(i=>Number.isInteger(i)&&i>=0&&i<points.length));
          return pair.slice();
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
  // The chat receipt and the editor use the same validated expressions.
  // Never echo program text, hidden answers or whole datasets into chat.
  function evaluateOutputs(p,env,compiled){
    return p.outputs.map((o,i)=>{
      const v=(compiled?.[i] || compile(o.expr,Object.keys(env))).at(env);
      if(o.id)env[o.id]=v;
      return v;
    });
  }
  function totals(p){
    const results=evaluateOutputs(p,Object.fromEntries(p.inputs.map(i=>[i.id,i.value])));
    return p.outputs.flatMap((o,i)=>Number.isFinite(results[i])?[{label:o.label,value:formatted(results[i],o.unit)}]:[]);
  }
  function describe(p){
    switch(p.type){
      case 'board':return p.lanes.map((l,i)=>l+' · '+p.items.filter(v=>v.lane===i+1).length).join('\n');
      case 'app':return p.initial.heading+' · '+p.initial.text+' · '+p.initial.buttons.join(', ');
      case 'prototype':return p.pages.map(v=>v.label+' · '+v.title+' — '+v.body).join('\n');
      case 'film':return p.scenes.map(s=>s.title+' · '+s.caption).join('\n');
      case 'evidence':return p.claims.map(c=>c.claim+' — '+c.finding+' ['+c.sources.join(', ')+']').join('\n');
      case 'lab':return p.entry+' · '+p.tests.length+' example tests. Run them in the call to check the result.';
      case 'explorer':return p.columns.join(' · ');
      default:{
        return totals(p).map(t=>t.label+' · '+t.value).join('\n') ||
          (p.plot?'Interactive graph':p.space?'Interactive 3D model':p.scene?'Interactive diagram':'Interactive calculator');
      }
    }
  }
  // Match each control by its complete validated definition within a group.
  // A different order or an extra private slider needn't break a link.
  function sessions(panels){
    const groups=new Map();
    return panels.map(p=>{
      if(p.type!=='canvas')return {};
      const group=p.group || Symbol();
      if(!groups.has(group))groups.set(group,{models:new Map(),cells:new Map(),paint:new Set()});
      const {models,cells,paint}=groups.get(group),key=JSON.stringify(p.inputs);
      if(!models.has(key)){
        const values=[],links=p.inputs.map((f,i)=>{
          const id=JSON.stringify(f);
          if(!cells.has(id))cells.set(id,{value:f.value});
          const cell=cells.get(id);
          Object.defineProperty(values,i,{enumerable:true,get:()=>cell.value,set:v=>{cell.value=v;}});
          return cell;
        });
        models.set(key,{values,links,paint});
      }
      const model=models.get(key);
      if(!p.plot)for(const link of model.links)link.hasControls=true;
      return {model};
    });
  }
  // Resolve against the controls that are actually on screen. A shared
  // slider is one cell even when multiple panels render it in different orders.
  const normal=s=>s.trim().toLowerCase().replace(/[-_ ]+/g,' ');
  function matchesField(f,text){
    return [f.label,f.id,f.id?.replace(/([a-z])([A-Z])/g,'$1 $2')].some(s=>s && normal(s)===normal(text));
  }
  function changeValue(f,current,verb,mode,raw){
    if(f.options){
      if(mode==='by'||mode==='scale')return;
      const selected=f.options.filter(s=>s.toLowerCase()===raw);
      return selected.length===1?f.options.indexOf(selected[0]):'Choose one of the listed options for '+f.label+'.';
    }
    const quantity=/^([$€£¥]?)(-?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))\s*(.*)$/.exec(raw);
    if(!quantity)return;
    const [,sign,number,suffix]=quantity,v=Number(number.replaceAll(',',''));
    const percent=/^(?:%|percent)$/.test(suffix),points=/^percentage points?$/.test(suffix);
    const coin=({__proto__:null,dollar:'$',dollars:'$',euro:'€',euros:'€',pound:'£',pounds:'£',yen:'¥'})[suffix]||money(suffix.toUpperCase());
    const scale=({__proto__:null,double:2,triple:3,halve:.5,multiply:v,divide:1/v})[verb];
    if(scale!==undefined && (sign || suffix || !Number.isFinite(scale)))return 'Choose a valid multiplier or divisor.';
    if(suffix && !coin && !percent && !points && suffix!==(f.unit||'').toLowerCase() && !/^units?$/.test(suffix))return;
    if((sign && sign!==money(f.unit)) || (coin && coin!==money(f.unit)) ||
      ((points || percent && mode!=='by') && f.unit!=='%'))return 'Check the units for '+f.label+'.';
    const delta=percent?current*v/100:v;
    const direction=/^(decrease|lower|drop|reduce|cut)$/.test(verb)?-1:1;
    const next=scale!==undefined?current*scale:mode==='by'?current+direction*delta:v;
    const value=Number(next.toPrecision(12));
    return Number.isFinite(value)&&value>=f.min&&value<=f.max?value:
      f.label+' must be between '+formatted(f.min,f.unit)+' and '+formatted(f.max,f.unit)+'.';
  }
  function adjust(cmd,panels,history={},planOnly=false){
    if(!panels.length || cmd.length>600)return;
    cmd=cmd.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/\s+/g,' ')
      .replace(/^(?:(?:please|now|can you|could you|would you|what if(?: we| i)?)[, ]+)+/,'');
    // Spoken units and alternate word order still refer to the mounted fields.
    cmd=cmd.replace(/^use (\d[\d,]*) tickets? at ([$€£¥]?\d+(?:\.\d+)?)(?: each)?(?=$| and |[.,] )/,'set tickets to $1 and price to $2')
      .replace(/^(?:move|set|jump|take) (?:that |the |this )?(?:same )?(?:simulation|animation|time slider) (?:back )?to /,'set time to ')
      .replace(/(\d) (?:seconds?|secs?)\b/g,'$1 s')
      .replace(/(?:[.,] | and )(?:what(?:'s| is)|tell me) (?:the )?height(?: above (?:the )?ground)?(?: now)?(?:\? keep the graph visible)?$/,' and tell me height');
    const scope=/^(?:in|on) (?:the )?([^,]+?)(?: (?:pane|panel|screen|view))?(?:, | (?=set |change |double |halve |what |tell me |raise |lower ))(.+)$/.exec(cmd);
    const targets=scope?panels.filter(({p})=>[p.name,p.title].some(s=>s && normal(s)===normal(scope[1]))):panels;
    if(!targets.length)return;
    if(scope)cmd=scope[2];
    cmd=cmd.replace(/\. keep (?:it|this) on[- ]screen only$/,'')
      .replace(/[.,] (?:update (?:both|all|the)(?: [a-z-]+)? (?:views|panels|screens) and )?(?=(?:tell|give|show) me )/,' and ');
    const staged=new Map(),fields=new Map();
    // Preview a hypothetical using exactly the formulas behind the displayed
    // numbers. An explicit "what would ... be if" must leave sliders alone.
    const preview=/^(?:(?:what|how much) would (.+?) be|what happens to (.+?)) if (?:we |i |you )?(.+)$/.exec(cmd);
    const read=/^(?:(.+?),? (?:and |then )+)?(?:what is|what's|what’s|how much is|tell me|read out|give me|show me) (.+)$/.exec(cmd);
    const ask=(preview?.[1]||preview?.[2]||read?.[2])?.replace(/^(?:the |my |our )?(?:new |current |updated )?/,'').replace(/ (?:now|right now)$/,'');
    const changes=preview?preview[3]:read?(read[1]||''):cmd;
    // Resolve every requested value before applying any part of a compound turn.
    const metrics=[];
    for(const term of ask?ask.split(/,\s*(?:and )?| (?:and|&) /):[]){
      const found=[];
      const name=term.replace(/^the /,'').replace(/^break[- ]even (?:ticket count|tickets?)$/,'tickets needed');
      for(const {p,model} of targets)p.outputs.forEach((o,i)=>{
        if(matchesField(o,name))found.push({p,model,o,i});
      });
      if(!found.length)return;
      if(found.length>1)return 'Which pane should I use for '+found[0].o.label+'?';
      metrics.push(found[0]);
    }
    const undo=!scope && /^undo (?:the )?(?:last )?(?:canvas|slider|calculator) (?:edit|change|update)s?$/.test(changes);
    if(undo){
      if(!history.last || history.last.some(({cell,value})=>cell.value!==value || !panels.some(c=>c.model.links.includes(cell))))
        return 'There’s no matching canvas change to undo in this view.';
      for(const {cell,before} of history.last)staged.set(cell,before);
    }else if(changes){
      const parts=changes.split(/,\s+(?:(?:and |then )+)?| (?:and |then )+/);
      if(parts.length>12)return;
      for(const [index,clause] of parts.entries()){
        const part=preview?clause.replace(/^(.+?) (?:was|were|went to|is) (.+)$/,'set $1 to $2'):clause;
        const factor=/^(double|triple|halve) (.+)$/.exec(part);
        const edit=factor?[part,factor[1],factor[2],'scale','1']:
          /^(?:(set|change|make|adjust|increase|decrease|raise|lower|drop|reduce|cut|boost|multiply|divide) )?(.+?) (to|by|=) (.+)$/.exec(part);
        if(!edit || (!edit[1] && ((!index && !preview) || edit[3]==='by')))return;
        const [,verb,label,mode,raw]=edit;
        const cells=new Map();
        for(const {p,model} of targets)p.inputs.forEach((f,i)=>{
          if(matchesField(f,label.replace(/^(?:the |my |our )/,'')))cells.set(model.links[i],f);
        });
        if(!cells.size)return;
        if(cells.size>1)return 'Which pane should I use for '+label+'?';
        const [[cell,f]]=cells;
        const value=changeValue(f,staged.get(cell)??cell.value,verb,mode,raw);
        if(typeof value!=='number')return value;
        fields.set(cell,f);
        staged.set(cell,value);
      }
    }
    const answers=[];
    for(const {p,model,o,i} of metrics){
      const reading=values=>{
        const env=Object.fromEntries(p.inputs.map((f,j)=>[f.id,values.get(model.links[j])??model.values[j]]));
        const value=evaluateOutputs(p,env)[i];
        return Number.isFinite(value)?formatted(value,o.unit):'unavailable';
      };
      const result=reading(staged);
      answers.push(preview?o.label+' would be '+result+' (currently '+reading(new Map())+').':o.label+' '+result+'.');
    }
    const answer=answers.join(' ');
    if(answer && !planOnly)history.reply={outputs:metrics.map(m=>m.o),text:answer};
    if(preview)return answer;
    if(!staged.size)return answer || undefined;
    // Only write after every clause and requested result has resolved.
    const groups=new Set(panels.filter(c=>c.model.links.some(cell=>staged.has(cell))).map(c=>c.model.paint));
    if(planOnly){
      if(undo)return;
      const edits=Array.from(staged,([cell,value])=>({cell,value,before:cell.value,field:fields.get(cell)}));
      const affected=panels.filter(c=>groups.has(c.model.paint));
      const readings=affected.flatMap(({p,model})=>{
        const env=Object.fromEntries(p.inputs.map((f,i)=>[f.id,staged.get(model.links[i])??model.values[i]]));
        const values=evaluateOutputs(p,env);
        return p.outputs.map((o,i)=>({label:o.label,value:formatted(values[i],o.unit)}));
      });
      const previous=history.last;
      let record;
      return {edits,readings,affected,restore(){
        if(!record || !this.apply(0))return false;
        history.last=previous;
        return true;
      },apply(fraction){
        if(!Number.isFinite(fraction) || fraction<0 || fraction>1 ||
           record && history.last!==record || edits.some(({cell,before},i)=>cell.value!==(record?.[i].value??before)))return false;
        if(!record){
          for(const c of affected)c.prepare?.();
          record=history.last=edits.map(({cell,before})=>({cell,before,value:before}));
          history.reply=null;
        }
        for(const [i,{cell,field:f,before,value}] of edits.entries()){
          const v=before+(value-before)*fraction;
          const step=f.step||1;
          const quantized=Number((f.min+Math.round((v-f.min)/step)*step).toPrecision(12));
          cell.value=fraction>=1?value:!fraction || f.options?before:Math.max(f.min,Math.min(f.max,quantized));
          record[i].value=cell.value;
        }
        for(const group of groups)for(const paint of group)paint();
        return true;
      }};
    }
    for(const c of panels)if(groups.has(c.model.paint))c.prepare?.();
    if(!answer)history.reply=null;
    history.last=undo?null:Array.from(staged,([cell,value])=>({cell,value,before:cell.value}));
    for(const [cell,value] of staged)cell.value=value;
    for(const set of groups)for(const paint of set)paint();
    return answer;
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
    if(p.type==='film')return scoutFilm.render(root,p,host,state,{el,button,menu,tool});
    if(p.type==='prototype')prototype(root,p,host,state);
    if(p.type==='board')board(root,p,host,state);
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
  function tool(node,label,path){
    node.ariaLabel=label;node.title=label;
    const icon=svg('svg',{viewBox:'0 0 24 24','aria-hidden':true,fill:'none',stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':1.7});
    icon.append(svg('path',{d:path}));node.append(icon);
    return node;
  }
  function goalView(p,root){
    const index=p.outputs.findIndex(o=>o.targetFor);
    if(index<0)return;
    const output=p.outputs[index],input=p.inputs.find(f=>f.id===output.targetFor);
    const group=el('div','canvas-goal'),heading=el('div'),current=el('strong'),delta=el('span');
    const targetLabel=/\bbreak[ -]?even\b/i.test(p.name+' '+p.title)?'break-even':'target';
    const rail=el('div','goal-track'),target=el('i'),progress=el('b');
    rail.ariaHidden='true';rail.append(progress,target);
    heading.append(current,delta);group.append(heading,rail);root.append(group);
    return (values,results)=>{
      const value=values[input.id],goal=results[index],gap=Number((value-goal).toPrecision(10));
      const lo=Math.min(0,input.min,goal),hi=Math.max(input.max,goal);
      const valid=Number.isFinite(goal)&&hi>lo;
      rail.hidden=!valid;
      current.textContent=input.label+' · '+amount(value,input.unit);
      delta.textContent=valid?(gap?amount(Math.abs(gap),input.unit)+(gap>0?' above ':' below ')+targetLabel:'On target'):
        (targetLabel==='break-even'?'No break-even at this price':'Target unavailable');
      group.classList.toggle('under',!valid||gap<0);
      if(valid){
        const position=v=>100*(v-lo)/(hi-lo)+'%';
        target.style.left=position(goal);progress.style.width=position(value);
      }
    };
  }
  // Evaluate nearby settings with the panel's own expressions. A row changes
  // the shared input, so every linked view uses the same assumptions.
  function scenarios(p,root,fields,outputs){
    if(p.plot||p.scene||!p.outputs.length||p.outputs.length>3)return;
    const goal=p.outputs.find(o=>o.targetFor);
    const i=p.inputs.findIndex(f=>!f.options&&f.id!==goal?.targetFor&&f.id!=='time'&&
      p.outputs.some(o=>o.expr.split(/\W+/).includes(f.id)));
    if(i<0)return;
    const field=p.inputs[i],grid=el('div','scenario-list'),header=el('div');
    const size=Math.max(1,Math.round((field.max-field.min)/field.step/14))*field.step;
    grid.style.setProperty('--results',p.outputs.length);
    header.append(el('span','',field.label),...p.outputs.map(o=>el('span','',o.label)));
    const rows=[-2,-1,1,2].map(()=>{
      const b=button('',()=>fields[i].update(+b.value));
      b.append(el('span'),...p.outputs.map(()=>el('span')));return b;
    });
    grid.append(header,...rows);root.append(grid);
    return env=>{
      const now=env[field.id];
      const alternatives=[-4,-3,-2,-1,1,2,3,4].map(n=>Number((now+size*n).toPrecision(12)))
        .filter(v=>v>=field.min&&v<=field.max&&v!==now)
        .sort((a,b)=>Math.abs(a-now)-Math.abs(b-now)).slice(0,4).sort((a,b)=>a-b);
      grid.hidden=!alternatives.length;
      rows.forEach((b,k)=>{
        const v=alternatives[k];
        b.hidden=v===undefined;if(b.hidden)return;
        const data={...env,[field.id]:v};
        b.value=v;
        b.firstChild.textContent=formatted(v,field.unit);
        b.title='Set '+field.label+' to '+b.firstChild.textContent;
        outputs.forEach((fn,j)=>{
          const o=p.outputs[j],value=fn.at(data);if(o.id)data[o.id]=value;
          b.children[j+1].textContent=formatted(value,o.unit);
        });
      });
    };
  }
  // Sample a time-driven scene only when non-time inputs change. Use the
  // actual equations for the path, so scrubbing and playback stay in sync.
  function motionGuides(p,scene,outputs,art){
    const time=p.inputs.find(f=>f.id==='time'&&!f.options);
    const dots=scene.filter(o=>o.shape==='dot');
    if(!time||!dots.length)return;
    const backdrop=svg('g',{'aria-hidden':true});
    let stamp;
    return env=>{
      const key=JSON.stringify(p.inputs.filter(f=>f!==time).map(f=>env[f.id]));
      if(key!==stamp){
        stamp=key;
        const paths=dots.map(()=>[]);
        for(let step=0;step<=120;step++){
          const data={...env,time:time.min+(time.max-time.min)*step/120};
          outputs.forEach((fn,i)=>{const id=p.outputs[i].id;if(id)data[id]=fn.at(data);});
          dots.forEach(({coords},i)=>{
            const x=coords[0].at(data),y=coords[1].at(data);
            if(x>=0&&x<=640&&y>=0&&y<=260)paths[i].push([x,y]);
          });
        }
        const pattern=svg('pattern',{id:'scene-dots',width:16,height:16,patternUnits:'userSpaceOnUse'});
        pattern.append(svg('circle',{cx:1,cy:1,r:.7,fill:'currentColor',opacity:.16}));
        backdrop.replaceChildren(pattern,svg('rect',{width:640,height:260,fill:'url(#scene-dots)'}));
        paths.forEach((path,i)=>{
          if(path.length!==121||path.some(([x,y],j)=>j&&Math.hypot(x-path[j-1][0],y-path[j-1][1])>40))return;
          const ink=tone(dots[i].end);
          const d=path.map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join('L');
          backdrop.append(svg('path',{d:'M'+d,stroke:ink,'stroke-width':1.6,fill:'none',opacity:.48,'stroke-dasharray':'4 5'}));
        });
      }
      art.append(backdrop);
      if(!/\bpendulum\b/i.test(p.title+' '+p.name))return;
      const [cx,cy]=dots[0].coords.map(fn=>fn.at(env));
      const rod=scene.find(o=>o.shape==='line' && o.coords[2].at(env)===cx&&o.coords[3].at(env)===cy);
      if(!rod)return;
      const [x,y]=rod.coords.map(fn=>fn.at(env)),radius=Math.hypot(cx-x,cy-y);
      if(!(radius>50&&radius<260&&cy>y))return;
      const angle=Math.atan2(cx-x,cy-y),ink=tone(dots[0].end),r=radius*.42;
      art.append(svg('line',{x1:x,y1:y,x2:x,y2:y+radius+16,stroke:'var(--soft)','stroke-dasharray':'4 5'}),
        svg('path',{d:'M'+x+' '+y+'v'+r+'A'+r+' '+r+' 0 0 '+(angle>0?0:1)+' '+(x+r*Math.sin(angle))+' '+(y+r*Math.cos(angle))+'Z',fill:ink,'fill-opacity':.13,stroke:ink}),
        svg('circle',{cx:x,cy:y,r:5,fill:'currentColor'}),
        svg('text',{x:x+(angle>0?-14:14),y:y+r,'text-anchor':angle>0?'end':'start',fill:ink,'font-size':14,'font-weight':570},(angle*180/Math.PI).toFixed(1)+'°'));
    };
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
      const value=el('strong'),row=el('div'),number=el('span'),unit=money(o.unit);
      value.append(number);
      const ring=o.unit==='%' && !p.plot && p.outputs.length<=2?el('i','metric-ring'):null;
      if(ring){ring.ariaHidden='true';row.append(ring);row.classList.add('with-ring');}
      row.append(el('small','',o.label),value,el('small','canvas-unit',o.unit==='%'||unit?'':o.unit));metrics.append(row);
      return v=>{
        const priced=unit&&Number.isFinite(v);
        value.dataset.sign=priced?(v<0?'−':'')+unit:'';
        number.textContent=display(priced?Math.abs(v):v,o.unit);
        if(ring){
          ring.hidden=!(v>=0&&v<=100);
          ring.style.setProperty('--ratio',ring.hidden?'0%':v+'%');
        }
      };
    });
    const scene=p.scene?.map(([shape,...args])=>({shape,end:args.pop(),coords:args.map(a=>compile(a,names))}));
    const art=svg('svg',{viewBox:'0 0 640 260',role:'img','aria-label':p.title});
    const dots=scene?.filter(o=>o.shape==='dot');
    if(dots?.length===1)dots[0].end=0;
    const guides=scene&&motionGuides(p,scene,outputs,art);
    const plot=el('div','canvas-plot'),legend=el('div','canvas-line canvas-key');
    const readout=el('div','canvas-readout');
    readout.hidden=true;
    // Keep the chart keyboard focusable across repaints. Data comes from
    // the same compiled expressions as the plotted curves, not a screenshot.
    plot.tabIndex=0;plot.role='slider';plot.ariaLabel=p.plot?.xLabel || 'Inspect graph';
    plot.onkeydown=event=>{
      const n=event.key==='Home'?0:event.key==='End'?160:
        event.key==='ArrowRight'?Math.min(160,(state.sample??80)+1):
        event.key==='ArrowLeft'?Math.max(0,(state.sample??80)-1):null;
      if(n!==null){event.preventDefault();cursor(n);}
    };
    plot.onfocus=()=>cursor(state.sample??80);
    plot.onblur=()=>cursor(null);
    plot.onpointerleave=()=>cursor(null);
    let cursor=()=>{};
    const heading=el('div','calculator-head'),tools=el('div','canvas-line calculator-tools');
    if(labels.length)heading.append(metrics);
    if(p.plot)heading.append(legend);
    heading.append(tools);root.append(heading);
    const updateGoal=goalView(p,root);
    if(scene)root.append(art);
    const vectors=p.space?.points.map(row=>row.slice(0,3).map(expr=>compile(expr,names)));
    const project=p.space && scoutVisuals.spatialView(host,{type:'model',name:p.name,title:p.title,
      vertices:p.space.points.map(row=>[0,0,0,row[3]]),edges:p.space.edges,faces:p.space.faces,radius:p.space.radius},root);
    const spatialError=el('small');
    if(project)root.append(spatialError);
    if(p.plot)root.append(plot);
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
      const field=el('label','canvas-entry');
      if(money(f.unit))field.append(el('span','',money(f.unit)));
      field.append(input);
      title.append(el('span','',f.label+(f.unit&&!money(f.unit)?' · '+f.unit:'')),field);row.append(title);
      if(!f.options)row.append(range);controls.append(row);
      return {input,range,update,row};
    });
    if(fields.length){
      if(p.plot && model.links.some(link=>link.hasControls)){
        const all=model.links.every(link=>link.hasControls);
        const show=visible=>{
          controls.hidden=all&&!visible;
          if(!all)fields.forEach((f,i)=>{f.row.hidden=model.links[i].hasControls&&!visible;});
        };
        const adjust=tool(button('',()=>{
          const visible=adjust.ariaExpanded!=='true';
          show(visible);adjust.ariaExpanded=String(visible);
        }),'Adjust linked inputs','M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0');
        show(false);adjust.ariaExpanded='false';tools.append(adjust);
      }
      root.append(controls);
    }
    root.append(error);
    const compare=scenarios(p,root,fields,outputs);
    const details=el('details'),formulas=el('section','canvas-formulas');
    details.append(tool(el('summary'),'Formulas','M4 9h9m1-5c-3-1-5 0-5.5 3L7 17q-.5 4-4 3M13 14l7 7m-7 0 7-7'));
    details.ontoggle=()=>{formulas.hidden=!details.open;};
    formulas.hidden=true;
    for(const o of p.outputs){
      const line=el('div','output-formula');
      line.append(el('span','',o.label),el('code','',(o.id?o.id+' = ':'')+o.expr));
      formulas.append(line);
    }
    const derivatives=curves.map((c,i)=>{
      const input=el('input'),note=el('small'),line=el('label','canvas-equation');
      input.type='text';input.maxLength=320;input.value=exprs[i];input.ariaLabel=c.label+' formula';
      input.onchange=()=>{
        try{
          const fn=compile(input.value,[...names,'x']);
          exprs[i]=input.value;fns[i]=fn;error.textContent='';paint();
        }catch(e){input.value=exprs[i];error.textContent=e.message;}
      };
      line.append(el('span','',c.label+'(x)'),input,note);formulas.append(line);
      return {note,input};
    });
    if(curves.length || labels.length){tools.append(details);heading.after(formulas);}
    let timer=0;
    const stop=()=>{
      cancelAnimationFrame(timer);
      if(timer)syncReadout();
      timer=0;play.textContent='Play';
    };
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
      stop();p.inputs.forEach((f,i)=>{model.values[i]=f.value;});
      curves.forEach((c,i)=>{derivatives[i].input.value=exprs[i]=c.expr;fns[i]=compile(c.expr,[...names,'x']);});
      error.textContent='';for(const fn of model.paint)fn();
    }
    if(fields.length||curves.length)tools.append(tool(button('',reset),'Reset','M4 10a8 8 0 1 1 1 7M4 4v6h6'));
    let env={},result=[];
    function syncReadout(){
      if(state.readout && labels.length)
        state.readout(p.outputs.slice(0,2).map((o,i)=>o.label+' '+formatted(result[i],o.unit)).join(' · '),result);
    }
    function paint(resizing=false){
      env={};
      fields.forEach(({input,range},i)=>{
        const f=p.inputs[i],v=model.values[i];
        // Opening controls resizes the graph. Leave any uncommitted number
        // alone until its native change event fires.
        if(!resizing && input.value!==String(v))input.value=v;
        range.value=v;env[f.id]=v;
        range.style.setProperty('--level',100*(v-f.min)/(f.max-f.min)+'%');
      });
      result=evaluateOutputs(p,env,outputs);
      result.forEach((v,i)=>labels[i](v));
      updateGoal?.(env,result);
      compare?.(env);
      if(project){
        const points=vectors.map(row=>row.map(fn=>fn.at(env)));
        const valid=points.every(row=>row.every(v=>bounded(v)&&Math.abs(v/p.space.radius)<100));
        project(valid?points:null);
        spatialError.hidden=valid;
        spatialError.textContent=valid?'':'The model is undefined at these settings.';
      }
      if(!timer)syncReadout();
      if(scene){
        art.replaceChildren();
        guides?.(env);
        if(guides){
          const shine=svg('radialGradient',{id:'orb-gloss',cx:'.32',cy:'.26',r:'.8'});
          for(const [offset,color,opacity] of [[0,'#fff',.8],[.35,'#fff',.06],[.8,'#000',.26],[1,'#000',.43]])
            shine.append(svg('stop',{offset,'stop-color':color,'stop-opacity':opacity}));
          art.append(shine);
        }
        for(const {shape,end,coords} of scene){
          const args=coords.map(f=>f.at(env));
          if(args.some(a=>!Number.isFinite(a)||Math.abs(a)>1e5))continue;
          const [x,y,b,c]=args;
          if(shape==='text')art.append(svg('text',{x,y,fill:tone(0),'text-anchor':'middle','font-size':17},end));
          if(shape==='dot'&&b>0){
            art.append(svg('circle',{cx:x,cy:y,r:b,fill:tone(end)}));
            if(guides)art.append(svg('circle',{cx:x,cy:y,r:b,fill:'url(#orb-gloss)',stroke:tone(end)}));
          }
          if(shape==='line')art.append(svg('line',{x1:x,y1:y,x2:b,y2:c,stroke:tone(end),'stroke-width':guides?1.7:3,'stroke-linecap':'round'}));
          if(shape==='box'&&b>0&&c>0)art.append(svg('rect',{x,y,width:b,height:c,rx:4,fill:tone(end)}));
        }
      }
      if(p.plot){
        const {min,max,xLabel,xInput,yUnit}=p.plot;
        const chosen=env[xInput],pinned=Number.isFinite(chosen)&&chosen>=min&&chosen<=max;
        const samples=fns.map(fn=>Array.from({length:161},(_,j)=>fn.at({...env,x:min+(max-min)*j/160})));
        const values=samples.flat().filter(Number.isFinite);
        const width=Math.max(270,plot.clientWidth||600),height=Math.max(104,plot.clientHeight||224);
        const left=width<400?50:62,span=width-left-(width<400?22:32),vertical=height-58;
        const graph=svg('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':p.title});
        plot.replaceChildren(graph);
        cursor=()=>{};
        if(!values.length){legend.replaceChildren();plot.textContent='No defined points in this range.';return;}
        let low=Math.min(...values),high=Math.max(...values);
        if(low===high){low-=1;high+=1;}
        if(!Number.isFinite(high-low)||low===high){plot.textContent='Choose a smaller range.';return;}
        const unit=money(yUnit);
        const scale=(high-low)/(height<145?2:height<192?3:4),base=10**Math.floor(Math.log10(scale));
        const step=base*([1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*base>=scale)||10);
        const lower=Math.floor(low/step),upper=Math.ceil(high/step);
        const nice=Number.isFinite(step)&&step>0&&upper>lower&&upper-lower<=6&&Number.isSafeInteger(lower);
        if(nice){low=lower*step;high=upper*step;}
        const intervals=nice?upper-lower:4;
        const color=i=>i===1 && fns.length===2?'var(--soft)':tone(i);
        const py=v=>12+vertical*((high-v)/(high-low));
        function tick(v,compact=false){
          return Number(v.toPrecision(4)).toLocaleString('en-US',{notation:compact||Math.abs(v)>=100000?'compact':Math.abs(v)<0.001&&v!==0?'scientific':'standard',maximumSignificantDigits:4});
        }
        const label=(x,y,text,anchor='middle',fill='var(--soft)')=>graph.append(svg('text',{x,y,fill,'text-anchor':anchor,'font-size':width<400?10.5:12},text));
        for(let i=0;i<=intervals;i++){
          const y=12+i*vertical/intervals,v=nice?(upper-i)*step:high-(high-low)*i/intervals;
          graph.append(svg('line',{x1:left,x2:left+span,y1:y,y2:y,stroke:'currentColor','stroke-opacity':v===0?.19:.09}));
          label(left-9,y+4,(v<0?'−':'')+unit+tick(Math.abs(v),Math.max(high,-low)>=10000)+(yUnit==='%'?'%':''),'end');
        }
        const pxNow=left+span*(chosen-min)/(max-min);
        const maxTicks=width<400?2:width<650?4:6;
        const divisions=Array.from({length:maxTicks-1},(_,i)=>maxTicks-i)
          .find(d=>Number.isInteger((max-min)/d))||maxTicks;
        for(let i=0;i<=divisions;i++){
          const x=left+i*span/divisions;
          if(!pinned||Math.abs(x-pxNow)>43)label(x,height-26,tick(min+(max-min)*i/divisions));
        }
        if(pinned)label(pxNow,height-26,tick(chosen),'middle',color(0));
        const caption=xLabel+(yUnit && !unit && yUnit!=='%'?' · '+yUnit:'');
        const limit=Math.floor(span/7);
        label(left+span/2,height-4,caption.length>limit?caption.slice(0,limit-1)+'…':caption);legend.replaceChildren();
        const fade=svg('linearGradient',{id:'curve-fade',x1:0,y1:0,x2:0,y2:1});
        for(const [offset,opacity] of [[0,.22],[1,.015]])fade.append(svg('stop',{offset,'stop-color':color(0),'stop-opacity':opacity}));
        graph.append(fade);
        samples.forEach((samples,i)=>{
          let d='',op='M';
          samples.forEach((v,j)=>{
            if(!Number.isFinite(v)){op='M';return;}
            d+=op+(left+span*j/160)+' '+py(v).toFixed(2);op='L';
          });
          if(!i && fns.length<=2 && samples.every(Number.isFinite)){
            const bottom=py(Math.max(low,Math.min(high,0)));
            graph.append(svg('path',{d:d+'L'+(left+span)+' '+bottom+'H'+left+'Z',fill:'url(#curve-fade)'}));
          }
          const secondary=i===1&&fns.length===2;
          graph.append(svg('path',{d,fill:'none',stroke:color(i),'stroke-width':secondary?1.8:2.5,
            'stroke-linejoin':'round','stroke-linecap':'round','stroke-dasharray':secondary?'5 5':'none',opacity:secondary?.68:1}));
          const key=el('span','',curves[i].label);key.style.setProperty('--key',color(i));legend.append(key);
          const derivative=fns[i].derivative(env);
          derivatives[i].note.textContent=derivative?'Derivative · '+derivative:'';
        });
        const marker=svg('g',{'pointer-events':'none'});
        graph.append(marker);plot.append(readout);
        plot.setAttribute('aria-valuemin',min);plot.setAttribute('aria-valuemax',max);
        cursor=n=>{
          marker.replaceChildren();readout.hidden=n===null;
          const resting=n===null;
          if(resting&&!pinned)return;
          if(!resting)state.sample=n;
          const x=resting?chosen:min+(max-min)*n/160,px=resting?pxNow:left+span*n/160;
          const entries=[xLabel+' '+fmt(x)];
          const first=resting?fns[0].at({...env,x}):samples[0][n];
          const pin=resting&&Number.isFinite(first)&&first<=high&&first>=low;
          marker.append(svg('line',{x1:px,x2:px,y1:pin?py(first):12,y2:12+vertical,stroke:color(0),'stroke-dasharray':'3 4'}));
          samples.forEach((v,i)=>{
            const value=resting?fns[i].at({...env,x}):v[n];
            if(!Number.isFinite(value)||value>high||value<low)return;
            if(!i)marker.append(svg('circle',{cx:px,cy:py(value),r:10,fill:color(i),opacity:.19}));
            marker.append(svg('circle',{cx:px,cy:py(value),r:i?4:5.8,fill:color(i),stroke:'var(--bg)','stroke-width':2}));
            entries.push(curves[i].label+' '+fmt(value)+(yUnit?' '+yUnit:''));
          });
          if(pin){
            const text=amount(first,yUnit),w=Math.min(span,Math.max(56,text.length*8+22));
            const cx=Math.max(left+w/2,Math.min(left+span-w/2,px)),cy=py(first)+(py(first)<42?29:-27);
            const tag=svg('g',{class:'plot-value'});
            tag.append(svg('rect',{x:cx-w/2,y:cy-13,rx:13,width:w,height:26,fill:'var(--bg)'}),
              svg('rect',{x:cx-w/2,y:cy-13,rx:13,width:w,height:26,fill:color(0),opacity:.15}),
              svg('text',{x:cx,y:cy+4,fill:color(0),'font-weight':600,'text-anchor':'middle','font-size':13},text));
            marker.append(tag);
          }
          plot.setAttribute('aria-valuenow',x);plot.setAttribute('aria-valuetext',entries.join(', '));
          if(resting)return;
          readout.textContent=entries.join('\n');
          readout.style[n>80?'right':'left']='auto';
          readout.style[n>80?'left':'right']='4%';
        };
        graph.onpointermove=graph.onpointerdown=e=>{
          const m=graph.getScreenCTM();
          if(m)cursor(Math.min(160,Math.max(0,Math.round(((e.clientX-m.e)/m.a-left)*160/span))));
        };
        cursor(state.sample??(pinned?Math.round((chosen-min)*160/(max-min)):80));
        if(plot.ownerDocument.activeElement!==plot)cursor(null);
      }
    }
    model.paint.add(paint);paint();
    const sizing=p.plot && new ResizeObserver(()=>{if(plot.clientWidth)paint(true);});
    sizing?.observe(plot);
    host.scoutContext=()=>({inputs:env,formulas:exprs,results:result,calculation:p.outputs.map(o=>o.expr),
      group:p.group||undefined,
      controls:p.inputs.map(({id,label,unit,min,max,options})=>({id,label,unit,min,max,choice:options?.[env[id]]})),
      metrics:p.outputs.map(({label,unit},i)=>({label,unit,display:Number.isFinite(result[i])?formatted(result[i],unit):null}))});
    host.scoutCalculator={p,model,metrics,fields,plot,prepare(){stop();error.textContent='';}};
    host.scoutModel=model;
    host.scoutCommand=cmd=>{
      if(/^(?:reset|restart) (?:the )?(?:calculator|canvas|controls)$/.test(cmd))return ()=>{reset();return '';};
      if(animate>=0 && /^(?:play|pause) (?:the )?(?:simulation|canvas|animation)$/.test(cmd))return ()=>{if(cmd.startsWith('play')!==!!timer)play.click();return '';};
    };
    return ()=>{stop();sizing?.disconnect();model.paint.delete(paint);};
  }

  // A prototype can move between its own pages. Its links are page indices,
  // never URLs, form submissions, provider actions or model-generated markup.
  function landscape(){
    const art=svg('svg',{viewBox:'0 0 360 260',preserveAspectRatio:'xMidYMid slice','aria-hidden':true,class:'canvas-print'});
    art.append(svg('rect',{width:360,height:260,fill:'#f1e7ce'}),
      svg('circle',{cx:233,cy:79,r:46,fill:'#d68346'}));
    // Screen-printed contours, deterministic so the preview and its saved
    // copy use the same illustration at every size.
    for(const [j,[start,amplitude,fill]] of [[108,26,'#c7c1a2'],[134,30,'#889784'],[164,26,'#496964'],[208,27,'#193c38']].entries()){
      const ridge=(x,y)=>start+y+amplitude*Math.sin(x/65+j*2)+10*Math.sin(x/26+j*5+y/18)+
        2*Math.sin(x/4.2+j+y*.25)+1.3*Math.sin(x*3.3+y);
      for(let y=0;y<108;y+=5){
        const line=Array.from({length:121},(_,i)=>(i?'L':'M')+i*3+' '+ridge(i*3,y).toFixed(1)).join('');
        art.append(svg('path',y?{d:line,stroke:'#fdf5da','stroke-width':.68,opacity:.32,fill:'none'}:
          {d:line+'V260H0Z',fill}));
      }
    }
    for(const [x,y] of [[85,55],[102,46],[118,62]])art.append(svg('path',{d:'M'+x+' '+y+'q6-1 10 4q3-6 9-7',fill:'none',stroke:'#394633','stroke-width':1.6}));
    return art;
  }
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
      const illustrated=!state.edit && /\b(?:observational drawing|sketching|landscapes?|hiking|nature walk|outdoor photography)\b/i.test(current.title+' '+current.body);
      page.classList.toggle('illustrated',illustrated);
      page.replaceChildren(copy('Heading',current,'title','h2',100),copy('Description',current,'body','p',480));
      if(illustrated)page.append(landscape());
      const cards=el('div','canvas-tiles'),links=el('div','canvas-line');
      current.items.forEach((item,i)=>{
        const card=el('article');card.append(copy('Card '+(i+1),item,0,'strong',70),copy('Detail '+(i+1),item,1,'p',160));cards.append(card);
      });
      current.actions.forEach(([text,target])=>{
        const action=button(text,()=>go(target-1),'canvas-cta');
        action.ariaLabel=text;links.append(action);
      });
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
        const tile=el('article');
        if(/^#[a-f0-9]{6}$/i.test(String(value))){
          const swatch=el('span','canvas-swatch');swatch.style.backgroundColor=value;tile.append(swatch);
        }
        tile.append(el('small','',label),el('strong','',String(value)));tiles.append(tile);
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
    const box=el('div','canvas-source'),toolbar=el('div','canvas-line'),keys=el('small','','⌘ / Ctrl + Enter');
    const copy=button('Copy',async()=>{
      try{await navigator.clipboard.writeText(editor.value);copy.textContent='Copied';}
      catch{editor.focus();editor.select();copy.textContent='Selected';}
      setTimeout(()=>{copy.textContent='Copy';},1500);
    });
    toolbar.append(el('b','','JavaScript'),copy);
    box.append(toolbar,editor);
    editor.onkeydown=e=>{
      if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){
        e.preventDefault();e.stopPropagation();run.click();
      }
    };
    report.role='status';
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
          report.append(el('code',pass?'test-pass':'test-fail',(pass?'✓ ':'✕ ')+p.entry+'('+JSON.stringify(t.args).slice(1,-1)+') → '+
            (error||JSON.stringify(actual))+(pass?'':' · Expected '+JSON.stringify(t.expected))));
        });
      }catch(e){if(!task.signal.aborted)report.textContent=e.message;}
      finally{if(state.task===task){run.disabled=false;state.task=null;}}
    },'canvas-cta');
    const actions=el('div','canvas-line');
    actions.append(run,button('Reset',()=>{editor.value=p.source;editor.oninput();}),el('small','','Isolated JavaScript · '+p.tests.length+' examples'));
    actions.append(keys);root.append(box,actions,report);
    host.scoutContext=()=>({entry:p.entry,passed:state.passed,total:p.tests.length});
    host.scoutCommand=cmd=>{if(/^(?:run|rerun) (?:the |these )?(?:code tests|tests|example tests)$/.test(cmd))return ()=>{run.click();return '';};};
  }
  function csv(rows,name){
    const escape=s=>typeof s==='number'?String(s):'"'+String(s??'').replace(/^\s*[=+\-@]/,"'$&").replaceAll('"','""')+'"';
    download(new Blob([rows.map(row=>row.map(escape).join(',')).join('\r\n')],{type:'text/csv'}),name+'.csv');
  }
  // A planning surface is local to this answer. Moving or removing a card
  // cannot mutate a workspace task, calendar event or external integration.
  function board(root,p,host,state){
    const history=state.history??=[];
    state.items??=structuredClone(p.items);
    const top=el('div','canvas-line board-tools'),summary=el('small'),list=el('div','board-lanes');
    const undo=button('Undo',()=>{if(history.length){state.items=history.pop();draw();}});
    top.append(summary,undo,button('Download CSV',()=>csv([['Column','Title','Details'],...state.items.map(x=>[p.lanes[x.lane-1],x.title,x.detail])],'plan')));
    root.append(top,list);
    function commit(change){
      history.push(structuredClone(state.items));
      if(history.length>25)history.shift();
      change();draw();
    }
    function move(item,lane,before){
      if(item===before || (!before && item.lane===lane))return;
      commit(()=>{
        state.items.splice(state.items.indexOf(item),1);
        item.lane=lane;
        state.items.splice(before?state.items.indexOf(before):state.items.length,0,item);
      });
    }
    let dragging;
    function edit(target,lane,item){
      draw();
      const column=list.children[lane-1],form=el('form','board-card');
      const title=el('input'),detail=el('textarea'),actions=el('div','canvas-line');
      title.type='text';title.ariaLabel=title.placeholder='Card title';title.maxLength=96;title.required=true;
      detail.placeholder='Details';detail.ariaLabel='Card details';detail.maxLength=240;
      title.value=item?.title||'';detail.value=item?.detail||'';
      const save=el('button','canvas-cta','Save');save.type='submit';
      actions.append(save,button('Cancel',draw));
      if(item)actions.append(button('Remove',()=>commit(()=>state.items.splice(state.items.indexOf(item),1))));
      form.append(title,detail,actions);
      form.onsubmit=e=>{
        e.preventDefault();
        if(!title.value.trim())return title.focus();
        const next={lane,title:title.value.trim(),detail:detail.value.trim()};
        commit(()=>item?Object.assign(item,next):state.items.push(next));
      };
      form.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();draw();}};
      if(item)column.children[target].replaceWith(form);
      else column.append(form);
      title.focus();
    }
    function draw(){
      dragging=null;list.replaceChildren();undo.disabled=!history.length;
      summary.textContent=state.items.length+' '+(state.items.length===1?'card':'cards')+' · Local plan';
      p.lanes.forEach((label,i)=>{
        const lane=i+1,column=el('section'),head=el('header'),items=state.items.filter(v=>v.lane===lane);
        const add=button('+',()=>edit(0,lane));
        add.ariaLabel='Add card to '+label;add.disabled=state.items.length>=80;
        head.append(el('strong','',label),el('small','',items.length),add);column.append(head);
        column.ondragover=e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='move';column.classList.add('over');}};
        column.ondragleave=e=>{if(!column.contains(e.relatedTarget))column.classList.remove('over');};
        column.ondrop=e=>{
          e.preventDefault();column.classList.remove('over');
          if(dragging)move(dragging,lane,e.target.closest('.board-card')?.item);
        };
        items.forEach((item,j)=>{
          const card=el('article','board-card'),title=button(item.title,()=>edit(j+1,lane,item));
          card.item=item;card.draggable=true;
          card.ondragstart=e=>{dragging=item;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',item.title);};
          card.ondragend=()=>{dragging=null;for(const col of list.children)col.classList.remove('over');};
          title.ariaLabel='Edit '+item.title;
          card.append(title);
          if(item.detail)card.append(el('p','',item.detail));
          card.append(menu('Move '+item.title,p.lanes,i,n=>move(item,n+1)));
          column.append(card);
        });
        list.append(column);
      });
    }
    host.scoutContext=()=>({lanes:p.lanes,items:state.items,local:true});
    host.scoutCommand=(cmd,spoken=cmd)=>{
      if(/^undo (?:the )?(?:last )?(?:board edit|card move|board change)$/.test(cmd))
        return ()=>{undo.click();return '';};
      const text=cmd.replace(/ on (?:the )?board$/,'');
      const destinations=p.lanes.flatMap((l,i)=>[' to ',' into '].map(prefix=>({lane:i+1,end:prefix+l.toLowerCase()})))
        .filter(d=>text.endsWith(d.end)).sort((a,b)=>b.end.length-a.end.length);
      if(!destinations.length)return;
      const {lane,end}=destinations[0],body=text.slice(0,-end.length);
      const add=/^(?:please )?add (?:a )?card (?:called |named )?(.{1,96})$/.exec(body);
      if(add)return ()=>{
        if(state.items.length>=80)return 'This board is full.';
        const title=spoken.slice(body.length-add[1].length,body.length).trim()||add[1];
        commit(()=>state.items.push({title:title[0].toUpperCase()+title.slice(1),detail:'',lane}));
        return '';
      };
      const m=/^(?:please )?move (?:the )?(?:card )?(.+)$/.exec(body);
      if(!m)return;
      const matches=state.items.filter(x=>x.title.toLowerCase()===m[1]);
      if(matches.length)return ()=>{if(matches.length!==1)return 'Select the matching card on the board.';move(matches[0],lane);return '';};
    };
    draw();
  }
  function explorer(root,p,host,state){
    const pick=el('input'),status=el('small'),tools=el('div','canvas-line'),chart=el('div','canvas-bars');
    pick.type='file';pick.accept='.csv,text/csv';pick.hidden=true;pick.ariaLabel='Local CSV';
    tools.classList.add('canvas-filter-bar');
    const methods=['Count','Sum','Average','Min','Max'];
    let group,measure,operation,reader,rows=[];
    const filter=el('input');filter.type='search';filter.placeholder='Filter groups';filter.ariaLabel='Filter groups';
    let page=0;
    function plot(){
      const shown=rows.filter(r=>r[0].toLowerCase().includes(filter.value.toLowerCase()));
      const max=shown.reduce((m,r)=>Math.max(m,Math.abs(r[1]||0)),0)||1;
      chart.replaceChildren();
      if(!shown.length)chart.append(el('small','','No matching groups. Try another filter.'));
      if(page*100>=shown.length)page=0;
      const signed=shown.some(r=>r[1]<0);
      for(const [label,v] of shown.slice(page*100,page*100+100)){
        const row=el('div','canvas-line'),bar=el('div','canvas-bar');
        const width=(signed?50:100)*Math.abs(v||0)/max;
        bar.style.setProperty('--w',width+'%');
        bar.style.setProperty('--offset',(signed?50-(v<0?width:0):0)+'%');
        if(v<0)bar.classList.add('negative');
        row.append(el('span','',label||'(blank)'),bar,el('strong','',fmt(v)));chart.append(row);
      }
      if(shown.length>100){
        const pages=el('nav','canvas-line'),prev=button('Previous',()=>{page--;plot();}),next=button('Next',()=>{page++;plot();});
        prev.disabled=!page;next.disabled=(page+1)*100>=shown.length;
        pages.append(prev,el('small','',(page*100+1)+'–'+Math.min(shown.length,(page+1)*100)+' of '+shown.length),next);
        chart.prepend(pages);
      }
    }
    filter.oninput=()=>{page=0;plot();};
    const exportData=button('Download CSV',()=>{
      if(state.matrix)csv(state.matrix,'summary');
    });
    async function read(file,header=false){
      reader?.abort();const task=reader=new AbortController();
      page=0;
      status.textContent='Reading locally…';exportData.disabled=true;chart.replaceChildren();rows=[];state.matrix=null;
      const limit=64*1024*1024;
      try{
        if(file.size>limit)throw Error('Choose a CSV up to 64 MiB.');
        if(header){
          tools.replaceChildren();filter.value='';filter.hidden=true;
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
      measure.disabled=methods[operation.value]==='Count';
      operation.addEventListener('change',()=>{measure.disabled=methods[operation.value]==='Count';});
      filter.hidden=false;
      tools.replaceChildren(...[group,operation,measure].map(control=>{
        const label=el('label');label.append(el('small','',control.ariaLabel),control);return label;
      }),filter);
    }
    const top=el('div','canvas-line');
    top.append(button('Choose CSV',()=>pick.click(),'canvas-cta'),pick,exportData);
    pick.onchange=()=>{if(pick.files[0])read(pick.files[0],true);};
    status.textContent='Group and compare a local CSV up to 64 MiB. The file stays on this device.';
    filter.hidden=true;
    exportData.disabled=true;root.append(top,status,tools,chart);
    if(state.file){populate();read(state.file);}
    host.scoutCancel=()=>reader?.abort();
  }
  // General requests use the same schema regardless of topic or language.
  function requested(s){
    if(/\b(?:kanban|(?:project|planning|sprint|roadmap|workflow|priorit(?:y|ization)|travel|hiring|production|editorial|story|interactive) board|interactive (?:itinerary|roadmap|tracker|checklist|scorecard|budget|schedule|simulator)|what.if (?:analysis|tool|model)|capacity (?:planner|model)|sensitivity (?:analysis|table)|scenario (?:planner|model|comparison)|break.even (?:analysis|model)|unit economics|adjustable (?:3d|simulation)|drag.and.drop (?:plan|board))\b/i.test(s))return true;
    return /\b(?:interactive canvas|mini[ -]?app|custom tool|interactive tool|working (?:app|demo|prototype)|(?:build|make|create|design|draft) (?:me )?(?:a |an )?(?:web ?site|web ?app|simple app|mock ?site|landing page)|calculator|sliders?|sandbox|playground|adjustable|tweakable|interactive (?:tool|demo|exercise|app|page|model|planner|lesson|prototype|dashboard)|prototype|wireframe|mock[ -]?up|landing page|website preview|practice coding|test cases|coding exercise|code lab|code runner|runnable (?:example|code)|simulate|simulation of|seasonal forecast|backtest|prediction intervals?|data explorer|explore (?:a |my |this )?csv|evidence map|fact.check|claim by claim|storyboard|video editor|narrated video|video with (?:narration|captions)|animate a|motion graphics|video explainer)\b/i.test(s);
  }
  // Offline entry points use locally computed, editable examples. More
  // specific briefs go to the normal model with its source controls.
  function local(input){
    const cmd=input.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/^(?:(?:please|hey scout,?|could you|can you|would you) )+/,'');
    const open=cmd.replace(/^(?:show|open|add|start|launch|give|make|build|create)(?: me)? (?:an? |the )?/,'');
    if(/^(?:empty |blank )?(?:kanban(?: board)?|project board|planning board)$/.test(open))
      return {type:'board',name:'Board',title:'Project plan',lanes:['To do','In progress','Done']};
    if(/^(?:team |project )?(?:capacity planner|staffing calculator|workload calculator)$/.test(open))
      return {type:'canvas',name:'Capacity',title:'Weekly workload · illustrative',inputs:[
        {id:'team',label:'Team size',value:5,min:1,max:50},{id:'hours',label:'Hours per person',value:32,min:1,max:60},
        {id:'work',label:'Planned work',unit:'hours',value:120,min:0,max:1200}],
        outputs:[{id:'total',label:'Available time',expr:'team*hours',unit:'hours'},
          {label:'Time remaining',expr:'total-work',unit:'hours'},{label:'Utilization',expr:'100*work/total',unit:'%'}],
        plot:{min:1,max:50,xLabel:'Team size',xInput:'team',yUnit:'hours',curves:[{label:'Capacity',expr:'x*hours'},{label:'Demand',expr:'work'}]}};
    if(/^(?:project |event |travel |trip )?budget (?:planner|calculator)$/.test(open))
      return {type:'canvas',name:'Budget',title:'Cost plan · illustrative',inputs:[
        {id:'budget',label:'Budget',unit:'USD',min:100,max:50000,value:5000,step:50},
        {id:'cost',label:'Estimated cost',unit:'USD',min:0,max:50000,value:3600,step:50},
        {id:'buffer',label:'Contingency',min:0,max:100,value:10,unit:'%'}],
        outputs:[{id:'total',label:'Cost with contingency',expr:'cost*(1+buffer/100)',unit:'USD'},
          {label:'Remaining budget',expr:'budget-total',unit:'USD'},{label:'Budget used',expr:'100*total/budget',unit:'%'}]};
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
  // Only explicit local saves capture editable fields. Never serialize an
  // iframe, clipboard, network result, media file, running worker or callback.
  function edits(p,state){
    switch(p.type){
      case 'board':return {items:state.items??p.items};
      case 'prototype':return {pages:state.pages??p.pages};
      case 'lab':return {source:state.source??p.source};
      case 'app':return {source:state.source??p.source,initial:state.now??p.initial};
      case 'film':{
        const scenes=state.scenes??p.scenes;
        if(!scenes.some(s=>s.file))return {scenes};
        break;
      }
      case 'canvas':return {inputs:p.inputs.map((f,i)=>({...f,value:state.model.values[i]})),
        ...(p.plot?{plot:{...p.plot,curves:p.plot.curves.map((c,i)=>({...c,expr:state.exprs?.[i]??c.expr}))}}:{})};
    }
  }
  return {types,requested,local,panel,describe,totals,render,sessions,edits,adjust};
})();
