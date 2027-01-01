// Read-only call visuals. Only typed data crosses into a pane. The diagram
// vocabulary, geometry, playback and calculations all belong to Briq.
const scoutVisuals=(()=>{
  const slots=['Visual 1','Visual 2','Visual 3','Visual 4'];
  function requested(input,active=false){
    const s=input.trim().toLowerCase().replaceAll('’',"'").replace(/\s+/g,' ');
    if(typeof scoutMedia!=='undefined' && scoutMedia.intent(input))return false;
    if(scoutLiveWorkflows.noScreens(s) ||
       /\b(?:send|forward|publish|schedule|delete|archive|save|export|download|write to|rename|edit|add to|attach|share|invite|open|close|pin|unpin|upload|import|move|switch to|in a file|draft|compose|remind|set up|mark as|generate (?:an? )?(?:image|video))\b/.test(s))return false;
    if(/\b(?:interactive (?:graph|chart|comparison|visual)|visual explanation|animated diagram|diagram|visuali[sz]e|illustrate)\b/.test(s) &&
       /\b(?:based on|using|from|of|about|in) (?:the |my |this |that |these |our |selected |connected |open |current )*(?:workspace|spreadsheet|sheet|doc|notes?|file|mail|emails?|calendar|tasks?|report|data|results|crm|plugins?)\b/.test(s) &&
       !/\b(?:create (?:a |an |new )?(?:task|event|file|sheet|doc)|add .+ to|update|change|modify|paste|insert)\b/.test(s))return true;
    if(/\b(?:my |our |the |this |a |an |new )?(?:inbox|emails?|messages?|gmail|calendar|tasks?|meetings?|crm|files?|workbooks?|spreadsheets?|sheets?|docs?|slides?|documents?|presentations?|folders?|notes?|pdfs?|pptx|csv|plugins?|bots?|workspace|connected apps?|my (?:contacts|customers|projects|chats|dashboard|messages|deals|leads|schedule|day|week))\b/.test(s) ||
       /^(?:(?:hey )?scout,? |please |can you )*(?:go back|back|return|stop|pause|resume|undo|redo|cancel|repeat|start over|remove|hide|clear|replace|swap|focus|expand|minimize|maximize|add (?:a )?(?:screen|view|pane))\b/.test(s))return false;
    if(/\b(?:3-?d (?:view|model|shape|diagram|structure|plot|scene|drawing|of)|rotat(?:e|able) .+ (?:object|model)|globe|map (?:the |of |a route|these )|interactive (?:graph|chart|model|plot|simulation|comparison)|side.by.side (?:graphs?|plots?)|multi[ -]?(?:line|series) (?:chart|graph|plot)|plot .+ (?:vs\.?|versus|over time|against)|graph .+(?: vs | versus | compared (?:to|with) | and )|visuali[sz]e .+ together|show (?:a |the )?(?:route|anatomy|structure) of)\b/.test(s))return true;
    if(active && /^(?:(?:ok(?:ay)?|please|and|but|now|then|next|instead|so)[, ]+)*(?:add (?:another |one more )?(?:curve|series|line|dimension|scenario|label)|include |compare (?:it|them|that|those)|zoom (?:in|out)|label |recalculate|plot (?:it|that|those)|simplify|what changes|how (?:would|does) (?:this|that|it)|can (?:u|you) (?:add|include|plot|highlight|label|compare|adjust) )\b/.test(s))return true;
    if(active && /^(?:(?:ok(?:ay)?|please|and|but|now|then|next|instead|so)[, ]+)*(?:what (?:about|if|happens)|how about|why|try |change |use |assume |make (?:it|that|this|those|the) |redo |run (?:that|it)|zoom in on|add (?:a |an )?(?:graph|example|diagram|plot|chart|equation|comparison)|show (?:me )?(?:it|that|this|the same|another)|slower|faster|simpler|again|give me another|more detail|do (?:that|it|the same)|can (?:you|u) (?:change|make it|use|do that))\b/.test(s))return true;
    if(/\b(?:walk me through|teach me|help me understand|break (?:it|this|that|.{1,120}?) down|show (?:me )?how|let me see how|map out|break down|help me picture|picture this|help me visualize|show what|can i see how|show me why|demonstrate|explain|illustrate|visual(?:ly|s)?|diagram|infographic|visuali[sz]ation of how|animate|simulate|step.by.step|worked example|in (?:one|two|three|four|[1-4]) (?:panes?|views?|screens?)|what would .+ look like|draw .+ (?:works?|cycle|path)|solve .+ (?:and show|with)|how (?:do|does) .+ work|graph .+ against .+)\b/.test(s) ||
       /\b(?:free[ -]?fall|dropped from|falls? from|plot (?:y|f\(x\))\s*=)/.test(s) ||
       /(?:expl[ií]came|mu[eé]strame c[oó]mo|explica|explique[- ]moi|montre[- ]moi|mostr[aá]me|mu[eé]strame|diagrama|mostrami|visualizza|spiegami|mostre-me|erkläre|zeig mir|解释|演示|説明して|教えて|समझाओ|اشرح|설명해)/u.test(s))return true;
    if(scoutInline.callFormat(s) || /\b(?:checklist|code snippet|watchlist|dashboard|charts?|graphs?|tables?|stock list|web results?|itinerary|brief|report|stock prices?)\b/.test(s))return false;
    return /\b(?:show me|show us|show the|can i see|let me see|put .+ on (?:the )?screen|draw|sketch|visuali[sz]e|compare|map out|display|render|help me see|give me a visual|break down|what makes|give me (?:a |an )?(?:walkthrough|overview|breakdown|demonstration)|how (?:do|does|can|would|is|are) .+|why (?:does|do|is|are))\b/.test(s);
  }
  function count(prompt){
    const words=['one','two','three','four'];
    const part=prompt.toLowerCase().match(/\b(one|two|three|four|[1-4])[\s-]+(?:panes?|screens?|views?|panels?)\b/)?.[1];
    return part && (Number(part) || words.indexOf(part)+1);
  }
  const text=(s,n=160)=>typeof s==='string'?s.trim().slice(0,n):'';
  const number=n=>Number.isFinite(n) && Math.abs(n)<=1e12;
  const fmt=n=>Number(n.toPrecision(6)).toString();
  function shape(row){
    if(!Array.isArray(row))return false;
    const [kind,x,y,a,b]=row;
    const inside=(n,max)=>number(n) && n>=0 && n<=max;
    if(!inside(x,640) || !inside(y,260))return false;
    if(kind==='text')return !!text(a) && a.length<=64;
    if(kind==='circle')return inside(a,130);
    return ['box','line','arrow'].includes(kind) && inside(a,640) && inside(b,260);
  }
  function motion({motions,duration=4,shapes}){
    if(!number(duration) || duration<.25 || duration>30 || !Array.isArray(motions) ||
        !motions.length || motions.length>shapes.length)return;
    const indices=new Set();
    for(const item of motions){
      const i=item?.shape;
      if(!Number.isInteger(i) || !shapes[i] || indices.has(i) || !Array.isArray(item.offsets) ||
        item.offsets.length<2 || item.offsets.length>32)return;
      indices.add(i);
      const [kind,x,y,a,b]=shapes[i];
      for(const pair of item.offsets){
        if(!Array.isArray(pair) || pair.length!==2 || !pair.every(number))return;
        const [dx,dy]=pair;
        if(!shape([kind,x+dx,y+dy,...(['line','arrow'].includes(kind)?[a+dx,b+dy]:[a,b])]))return;
      }
    }
    return {duration,motions:motions.map(({shape,offsets})=>({shape,offsets}))};
  }
  // Geometry and tabular data are bounded before rendering, including on replay.
  function spatial(raw,base){
    const map=raw.type==='map';
    const {vertices,edges=[]}=raw;
    if(!Array.isArray(vertices) || !vertices.length || vertices.length>96 ||
        !Array.isArray(edges) || edges.length>192)return;
    const dims=map?2:3;
    if(!vertices.every(v=>Array.isArray(v) && v.length>=dims && v.slice(0,dims).every(number) &&
        (!map || Math.abs(v[0])<=90 && Math.abs(v[1])<=180)) ||
        !edges.every(e=>Array.isArray(e) && e.length===2 && e[0]!==e[1] &&
          e.every(i=>Number.isInteger(i) && i>=0 && i<vertices.length)))return;
    return {...base,vertices:vertices.map(v=>[...v.slice(0,dims),text(v[dims],32)]),edges};
  }
  function series(raw,base){
    const {columns,rows}=raw;
    if(!Array.isArray(columns) || columns.length<2 || columns.length>7 ||
        !columns.every(c=>text(c,36)) || new Set(columns.map(c=>text(c,36).toLowerCase())).size!==columns.length ||
        !Array.isArray(rows) || rows.length<2 || rows.length>240 ||
        !rows.every((r,i)=>Array.isArray(r) && r.length===columns.length && r.every(number) &&
          (!i || r[0]>rows[i-1][0])))return;
    return {...base,columns:columns.map(c=>text(c,36)),rows,unit:text(raw.unit,22)};
  }
  function wholeSheet(prompt){
    return /^(?:(?:please|(?:can|could|would) (?:you|u)) )*(?:show|give|make|create|draw|build|plot)(?: me)? (?:an? )?(?:interactive|linked) (?:graph|chart|comparison|plot) (?:of|from|for|using) (?:this|the|my|that|current|visible) (?:spreadsheet|worksheet|sheet|workbook)(?: (?:and|with) (?:the |a )?(?:details|values)(?: pane)?)?[.!?]*$/i.test(prompt.trim());
  }
  // Use exact data from the selected tab. Never guess how to impute a
  // missing value, interpret text, aggregate, filter or downsample a sheet.
  function fromSheet(matrix,name){
    if(!Array.isArray(matrix) || matrix.length<3 || matrix.length>241 ||
        !matrix.every(row=>Array.isArray(row) && row.length===matrix[0].length))return;
    const columns=matrix[0].map(v=>String(v??''));
    if(columns.length>7 || columns.some(s=>s.length>36))return;
    const numeric=v=>number(v)?v:typeof v==='string' && /^-?\d+(?:\.\d+)?$/.test(v.trim())?Number(v):NaN;
    const rows=matrix.slice(1).map(r=>r.map(numeric));
    const source=panel({type:'series',name:'Graph',title:name,columns,rows});
    if(!source)return;
    const speech='Showing '+(columns.length-1===1?columns[1]:(columns.length-1)+' series')+' by '+columns[0]+'.';
    return {panels:[source,{...source,type:'values',name:'Details'}],speech,text:speech+'\n\n'+describe(source)};
  }
  function plan(panels){
    if(!Array.isArray(panels) || !panels.length || panels.length>4)return;
    const f=panels[0].fall;
    const spec=f?{height:f.h,gravity:f.g,time:f.t,order:panels.map(p=>p.type)}:{panels};
    if(JSON.stringify(spec).length<48000)return spec;
  }
  function restore(spec){
    if(!spec || JSON.stringify(spec).length>=48000)return;
    if(Array.isArray(spec.order) && spec.order.length && spec.order.length<=4){
      const all=fall(spec,'')?.panels;
      if(!all || new Set(spec.order).size!==spec.order.length)return;
      const list=spec.order.map(type=>all.find(p=>p.type===type));
      if(list.every(Boolean))return list;
    }else if(Array.isArray(spec.panels) && spec.panels.length && spec.panels.length<=4){
      const list=spec.panels.map(panel);
      if(list.every(Boolean))return list;
    }
  }
  // Never infer a relationship between different dimensions. Only join on
  // an exact, explicitly labelled x axis and matching observed x values.
  function link(panels){
    const groups=new Map();
    const channels=panels.map(p=>{
      const axis=p.type==='plot'?p.x:p.columns?.[0];
      if(axis==null)return;
      const values=(p.points || p.rows).map(r=>r[0]);
      const name=axis.trim().toLowerCase() || Symbol();
      if(!groups.has(name))groups.set(name,{listeners:new Set(),x:values[Math.floor(values.length/2)]});
      const state=groups.get(name);
      let selected=values.includes(state.x)?state.x:values[Math.floor(values.length/2)];
      function select(x){
        if(!values.includes(x))return false;
        selected=state.x=x;
        for(const listener of state.listeners)listener(x);
        return true;
      }
      return {select,axis,values,get x(){return selected;},listen(fn){
        const update=x=>{const i=values.indexOf(x);if(i>=0){selected=x;fn(i);}};
        state.listeners.add(update);
        update(values.includes(state.x)?state.x:selected);
        return ()=>state.listeners.delete(update);
      }};
    });
    return channels;
  }
  function panel(raw){
    if(!raw || typeof raw!=='object')return;
    const type=raw.type;
    const base={type,name:text(raw.name,32) || 'Visual',title:text(raw.title,90) || 'Overview',note:text(raw.note,300)};
    if(type==='map' || type==='model')return spatial(raw,base);
    if(type==='series' || type==='values')return series(raw,base);
    if(type==='text' && text(raw.text))return {...base,text:text(raw.text,6000)};
    if(type==='diagram' && Array.isArray(raw.shapes) && raw.shapes.length && raw.shapes.length<=80 && raw.shapes.every(shape))
      return {...base,shapes:raw.shapes.map(row=>row.slice(0,row[0]==='text'||row[0]==='circle'?4:5)),...motion(raw)};
    if(type==='plot' && Array.isArray(raw.points) && raw.points.length>=2 && raw.points.length<=80 &&
        raw.points.every((p,i,list)=>Array.isArray(p) && number(p[0]) && number(p[1]) && (!i || p[0]>list[i-1][0])))
      return {...base,x:text(raw.x,40),y:text(raw.y,40),points:raw.points.map(([x,y])=>[x,y])};
    if(!['flow','timeline','equations','steps','compare','bar'].includes(type) ||
        !Array.isArray(raw.rows) || !raw.rows.length || raw.rows.length>24)return;
    const rows=raw.rows.map(row=>Array.isArray(row) && [text(row[0]),type==='bar'?row[1]:
      (number(row[1])?String(row[1]):text(row[1],600)),text(row[2],300)]);
    if(rows.every(r=>r && r[0] && (type==='bar'?number(r[1]):r[1])))return {...base,rows};
  }
  function fall({height:h,gravity:g=9.8,time},prompt){
    if(!number(h) || h<.001 || h>1e7 || !number(g) || g<.001 || g>1e5)return;
    const duration=Math.sqrt(2*h/g);
    time??=duration*2/3;
    if(!number(time) || time<0 || time>duration+1e-8)return;
    const t=Math.min(time,duration),d=t===duration?h:Math.min(h,g*t*t/2);
    const fall={h,g,duration,t};
    const titles=[['Free fall','Simulation'],['Equations','Motion under gravity'],['Graph','Height over time'],
      ['Worked example','Height after '+fmt(t)+(t===1?' second':' seconds')]];
    const n=count(prompt) || 4;
    const order=n===1?[/graph|plot/i.test(prompt)?2:/equation|formula/i.test(prompt)?1:/calculation|worked example/i.test(prompt)?3:0]:
      n===2?[0,/formula|equation/i.test(prompt)?1:/example|calculation/i.test(prompt)?3:2]:n===3?[0,2,3]:[0,1,2,3];
    return {panels:order.map(i=>({name:titles[i][0],title:titles[i][1],type:['fall','laws','curve','worked'][i],fall})),
      description:'Dropped from rest at '+fmt(h)+' m, with gravity '+fmt(g)+' m/s² and no air resistance. At '+fmt(t)+' s, d = ½gt² = '+fmt(d)+' m. Height above ground = '+fmt(h)+' − '+fmt(d)+' = '+fmt(h-d)+' m.'};
  }
  function describe(p){
    const body=p.text || (p.vertices && p.vertices.map(v=>v.join(' ')).join(', ')) ||
      (p.columns && [p.columns.join(' · ')+(p.unit?' ('+p.unit+')':''),...p.rows.map(r=>r.join(' · '))].join('\n')) ||
      p.rows?.map(row=>row.filter(v=>v!=='').join(' · ')).join('\n') ||
      p.points?.map(([a,b])=>a+' '+p.x+' → '+b+' '+p.y).join(', ') ||
      p.shapes.filter(s=>s[0]==='text').map(s=>s[3]).join(', ');
    return [p.name+' · '+p.title,body,p.note].filter(Boolean).join('\n');
  }
  // Keep markup and wire data out of speech and conversation history. A
  // provider returning regular Markdown still gets a useful readable view.
  function prepare(prompt,answer){
    const fence=/(?:^|\n)\s*\x60{3}(?:scout-views|json(?=\s*\[\s*\{\s*"type"))\s*\n?([\s\S]*?)(?:\x60{3}|$)/i.exec(answer);
    const bare=/^\s*(\[\s*\{\s*"type"\s*:[\s\S]*)$/.exec(answer);
    const block=fence || bare;
    const plain=block?answer.replace(block[0],'').trim():answer.trim();
    let output;
    if(block && block[1].length<48000){
      try{
        const parsed=JSON.parse(block[1]);
        const spec=Array.isArray(parsed)?parsed:parsed?.panels || [parsed];
        if(Array.isArray(spec) && spec.length){
          if(spec.length===1 && spec[0]?.type==='fall')output=fall(spec[0],prompt);
          else{
            const panels=spec.slice(0,count(prompt) || 4).map((raw,i)=>{
              if(raw?.type==='values' && Number.isInteger(raw.source) && raw.source>=1 && raw.source<=i){
                const source=spec[raw.source-1];
                if(source?.type!=='series')return;
                return panel({...raw,columns:source.columns,unit:source.unit,rows:source.rows});
              }
              return panel(raw);
            });
            if(panels.every(Boolean))output={panels,description:panels.map(describe).join('\n\n')};
          }
        }
      }catch{} // No partial JSON or model markup is shown.
    }
    if(output){
      const speech=plain || output.description.split('\n')[0];
      return {...output,speech,text:[plain,output.description].filter(Boolean).join('\n\n')};
    }
    const body=plain || 'I couldn’t draw that view. Please try again with the details you want to see.';
    if(!plain || /^(?:i (?:cannot|can’t|can't|couldn’t|couldn't|need|don’t|don't)|which |could you |what (?:would|do) you )/i.test(plain))return {text:body};
    // Keep the native math work panel and its return control when a
    // provider answers with typeset math instead of a visual plan.
    if(typeof scoutMath!=='undefined' && scoutMath.formulas(body).length)return {text:body};
    const sections=body.split(/\n(?=#{1,3} )/).filter(Boolean);
    // Keep a lead sentence in speech and history, outside the heading grid.
    if(sections.length>2 && !sections[0].startsWith('#') && sections[0].length<300)sections.shift();
    const parts=sections.length>1 && sections.length<=(count(prompt) || 4) && sections.every(s=>s.startsWith('#'))?sections:[body];
    return {text:body,speech:body.split(/\n\n/)[0],panels:parts.map(s=>{
      const heading=/^#{1,3} ([^\n]+)\n+/.exec(s);
      return {type:'text',name:'Explanation',title:heading?text(heading[1],90):'Overview',text:heading?s.slice(heading[0].length):s};
    })};
  }

  // Share one timeline between independent call frames, including while a
  // single panel is expanded. Do not retain a detached iframe on playback.
  function clock({duration,t:initial}){
    let t=initial,raf=0;
    const listeners=new Map();
    const active=()=>listeners.size>0;
    function seek(time){
      t=Math.max(0,Math.min(time,duration));
      for(const [frame,update] of listeners){
        if(!frame.isConnected)listeners.delete(frame);
        else update(t,!!raf);
      }
    }
    function stop(){cancelAnimationFrame(raf);raf=0;seek(t);}
    function play(){
      if(raf){stop();return;}
      if(t>=duration)t=0;
      const start=performance.now()-t*1000;
      const tick=now=>{
        seek((now-start)/1000);
        if(t===duration || !active())stop();
        else raf=requestAnimationFrame(tick);
      };
      raf=requestAnimationFrame(tick);
    }
    function listen(frame,fn){
      listeners.set(frame,fn);
      fn(t,!!raf);
      return ()=>{if(listeners.get(frame)===fn)listeners.delete(frame);};
    }
    return {play,stop,listen,duration,get time(){return t;},get running(){return !!raf;},seek:time=>{stop();seek(time);}};
  }
  const node=(tag,cls,value)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(value!=null)el.textContent=value;
    return el;
  };
  function svg(tag,props={},label){
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const k of Object.keys(props))el.setAttribute(k,String(props[k]));
    if(label!=null)el.textContent=label;
    return el;
  }
  // This illustration is entirely local. The only variable data in the
  // fixed template is derived from validated numbers.
  function picture(light,{h,duration}){
   let seed=1001;
   const rand=()=>((seed=(seed*16807)%2147483647)/2147483647);
   const pick=(l,d)=>light?l:d;
   const blue=pick('#256bce','#78baff'),ink=pick('#294864','#c4d4eb');
   let city='',stars='';
   for(let i=0;i<72;i++){
     let x=rand()*694,y=rand()*146;
     stars+='<circle cx="'+x+'" cy="'+y+'" r="'+(.2+rand()*.76)+'" fill="white" opacity="'+(.15+rand()*.55)+'"/>';
   }
   for(let layer=0;layer<3;layer++){
    let x=-5;
    while(x<694){
     const width=18+Math.floor(rand()*41);
     const scale=(.28+.72*Math.abs(x-312)/380);
     const y=237-(32+rand()*117-layer*16)*scale;
     const fill=pick(['#c2d3e5','#aec7df','#92b2ce'][layer],['#293850','#1c283d','#131d30'][layer]);
     let block='<rect x="'+x+'" y="'+y+'" width="'+width+'" height="250" fill="'+fill+'"/>';
     if(rand()>.6)block+='<rect x="'+(x+width*.18)+'" y="'+(y-6)+'" width="'+(width*.64)+'" height="7" fill="'+fill+'"/>';
     if(rand()>.75)block+='<path d="M'+(x+width/2)+' '+y+'v-23" stroke="'+fill+'" stroke-width="2"/>';
     for(let j=x+5;j<x+width-4;j+=7)for(let i=y+5;i<240;i+=9){
       if(rand()>.7)block+='<rect x="'+j+'" y="'+i+'" width="3" height="4" fill="'+pick('#fafbff',rand()>.88?'#ffc887':'#8baac8')+'" opacity="'+(rand()*.40+.12)+'"/>';
     }
     city+=block;x+=width-1;
    }
   }
   let face='';
   for(let x=4;x<177;x+=28) for(let y=63;y<242;y+=34) {
     face+='<rect x="'+x+'" y="'+y+'" width="19" height="23" rx="1" fill="'+pick('#7797b5',rand()>.22?'#1d3148':'#916e45')+'" opacity="'+(.45+rand()*.47)+'"/><path d="M'+x+' '+(y+7)+'h19" stroke="'+pick('#a8bdd4','#101c2a')+'"/>';
   }
   return `<svg class="diagram" viewBox="0 0 694 260" role="img" aria-label="Free fall from ${fmt(h)} meters" preserveAspectRatio="xMidYMid meet">
   <defs>
   <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${pick('#d5e8fc','#0e1627')}"/><stop offset=".7" stop-color="${pick('#edf4fb','#1f3352')}"/><stop offset="1" stop-color="${pick('#fff4e3','#61556a')}"/></linearGradient>
   <linearGradient id="glass" x1="0" x2="1"><stop stop-color="${pick('#b8cde0','#101925')}"/><stop offset="1" stop-color="${pick('#acbfd4','#1e2c3d')}"/></linearGradient>
   <radialGradient id="ball" cx=".3" cy=".23" r=".8"><stop stop-color="#fffbee"/><stop offset=".23" stop-color="#ffdd9c"/><stop offset=".7" stop-color="#ed9347"/><stop offset="1" stop-color="#924726"/></radialGradient>
   <radialGradient id="bloom"><stop stop-color="#ffc571" stop-opacity=".44"/><stop offset="1" stop-color="#faac6b" stop-opacity="0"/></radialGradient>
   <linearGradient id="trail" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fbd392" stop-opacity="0"/><stop offset="1" stop-color="#ffbd68" stop-opacity=".4"/></linearGradient>
   </defs>
   <rect width="694" height="260" fill="url(#sky)"/>
   ${light?'':stars}
   <circle cx="608" cy="47" r="16" fill="${pick('#fff9e1','#e4edff')}" opacity=".9"/>
   ${city}
   <path d="M0 42H182V248H0Z" fill="url(#glass)"/>${face}
   <path d="M182 41L201 50V245H182Z" fill="${pick('#93aac4','#111e30')}"/>
   <path d="M0 34H186L206 43H0Z" fill="${pick('#e5eef9','#485c73')}"/>
   <path d="M0 43H206V50H0Z" fill="${pick('#8aa3bd','#263649')}"/>
   <g stroke="${pick('#8fa5ba','#597189')}" stroke-width="2" fill="none"><path d="M0 11H147V37M0 23H147M36 11V37M92 11V37"/></g>
   <rect x="0" y="242" width="694" height="18" fill="${pick('#849fb9','#111a25')}"/><path d="M0 242H694" stroke="${pick('#577b99','#758498')}" stroke-width="2"/>
   <g fill="none" stroke="${ink}" opacity=".85"><path d="M235 31V233M229 31H241M229 233H241" /><path d="M235 31H308M235 233H308" opacity=".5" stroke-dasharray="3 4"/></g>
   <rect x="202" y="119" height="26" width="66" rx="13" fill="${pick('#f3f8ff','#172538')}" />
   <text x="235" y="136" font-size="13" text-anchor="middle" font-weight="550" fill="${ink}">${fmt(h)} m</text>
   <path d="M314 31V233" stroke="${blue}" stroke-width="1.65" stroke-dasharray="4 5"/>
   <g fill="${ink}" font-size="13" font-weight="500">
   ${[[31,'0 s'],[31+202/9,fmt(duration/3)+' s'],[233,fmt(duration)+' s']].map(([y,time])=>`<circle cx="314" cy="${y}" r="8.6" fill="${blue}" fill-opacity=".17" stroke="${blue}" stroke-width="1.3"/><text x="339" y="${y+4.5}">${time}</text>`).join('')}
   </g>
   <g data-ball><rect x="304" y="71" width="20" height="49" fill="url(#trail)"/>
   <circle cx="314" cy="120.78" r="41" fill="url(#bloom)"/><circle cx="314" cy="120.78" r="11" stroke="${blue}" stroke-width="1" fill="url(#ball)"/>
   </g><g data-bubble><path d="M334 120.78h34" stroke="${blue}" stroke-width="1.3"/>
   <rect x="367" y="104.8" width="154" height="32" rx="16" fill="${pick('#fafcff','#101b2e')}" stroke="${blue}" stroke-opacity=".6"/>
   <text x="444" y="125.7" fill="${pick('#184679','#dbecff')}" text-anchor="middle" font-size="14" font-weight="550" data-reading></text></g>
   <g data-gravity><g stroke="${blue}" stroke-width="2.25" stroke-linecap="round" fill="none"><path d="M352 145v37l-5 -6m5 6 5-6"/></g>
   <text x="366" y="168" font-size="14" fill="${ink}" font-weight="500">Gravity</text></g>
   </svg>`;
  }

  const half='<span class="frac"><span>1</span><span>2</span></span>';
  const equations=g=>`<div class="part">
  <div><div class="name">Distance fallen<small>The ball starts from rest.</small></div><span class="math"><i>d</i>(<i>t</i>) = ${half} <i>gt</i><sup>2</sup></span></div>
  <div><div class="name">Height above the ground<small>Subtract the drop from the starting height.</small></div><span class="math"><i>h</i>(<i>t</i>) = <i>h</i><sub>0</sub> − <i>d</i>(<i>t</i>)</span></div>
  <div class="note"><span>Assume constant gravity, <b><i>g</i> = ${fmt(g)} m/s²</b>, and ignore air resistance.</span></div>
  </div>`;
  const example=({h,g})=>`<div class="part worked">
  <div><span class="num">1</span><div class="name">Starting values</div><span class="math"><i>h</i><sub>0</sub> = ${fmt(h)} m,&emsp;<i>t</i> = <span data-time></span> s</span></div>
  <div><span class="num">2</span><div class="name">Distance fallen</div><span class="math">${half} × ${fmt(g)} × <span data-time></span><sup>2</sup> = <span data-distance></span> m</span></div>
  <div><span class="num">3</span><div class="name">Height above ground<small>${fmt(h)} m − <span data-distance></span> m</small></div><span class="math"><span data-height></span> m</span></div>
  </div>`;

  function playback(host,clock,{duration},art,paint){
    const box=node('div','playback'),controls=node('div','play');
    const play=node('button'),reset=node('button'),range=node('input'),label=node('span');
    play.type=reset.type='button';
    reset.ariaLabel=reset.title='Restart simulation';
    range.type='range';range.min=0;range.max=duration;range.step='any';
    range.ariaLabel='Time in seconds';
    const icon=d=>svg('path',{d,fill:'currentColor'});
    const glyph=svg('svg',{width:16,height:16,viewBox:'0 0 16 16'});
    play.append(glyph);
    reset.innerHTML='<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9a7 7 0 1 1 1.3 5M3 4v5h5"/></svg>';
    controls.append(play,range,label,reset);box.append(art,controls);host.append(box);
    const display=n=>n===0 || n>=.1 && n<1000?n.toFixed(1):Number(n.toPrecision(3)).toString();
    let playing;
    function update(t,running){
      paint(t,display);
      range.value=t;
      range.style.setProperty('--played',(t/duration*100)+'%');
      label.textContent=display(t)+' s / '+display(duration)+' s';
      if(playing!==running){
        playing=running;
        glyph.replaceChildren(icon(running?'M3 2h4v12H3zM10 2h4v12h-4z':'M3 2Q3 .8 4.4 1.5L14 7.2Q15 8 14 8.8L4.4 14.5Q3 15.2 3 14Z'));
        play.ariaLabel=play.title=running?'Pause simulation':'Play simulation';
      }
    }
    play.onclick=clock.play;
    range.oninput=()=>clock.seek(Number(range.value));
    reset.onclick=()=>clock.seek(0);
    return clock.listen(window.frameElement,update);
  }
  function simulation(host,fall,clock){
    const art=node('div','scene');
    const {duration,h,g}=fall;
    let last;
    const draw=()=>{
      art.innerHTML=picture(document.documentElement.dataset.theme==='light',fall);
      last?.();
    };
    const theme=new MutationObserver(draw);
    theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    draw();
    const unsubscribe=playback(host,clock,fall,art,(t,display)=>{
      last=()=>{
        const y=31+202*(t/duration)**2;
        const translate='translate(0 '+(y-120.78)+')';
        art.querySelector('[data-ball]').setAttribute('transform',translate);
        art.querySelector('[data-bubble]').setAttribute('transform',translate);
        art.querySelector('[data-gravity]').setAttribute('transform',y>126?'translate(175 0)':'');
        art.querySelector('[data-reading]').textContent=display(t)+' s  ·  '+display(t===duration?0:Math.max(0,h-g*t*t/2))+' m';
      };
      last();
    });
    return ()=>{theme.disconnect();unsubscribe();};
  }
  function worked(host,fall,clock){
    host.innerHTML=example(fall);
    const {h,g}=fall,heading=document.querySelector('.scout-output-tools span');
    return clock.listen(window.frameElement,t=>{
      const d=t===fall.duration?h:Math.min(h,g*t*t/2);
      const time=fmt(t);
      if(heading)heading.textContent=heading.title='Height after '+time+(time==='1'?' second':' seconds');
      host.querySelectorAll('[data-time]').forEach(el=>el.textContent=time);
      host.querySelectorAll('[data-distance]').forEach(el=>el.textContent=fmt(d));
      host.querySelector('[data-height]').textContent=fmt(h-d);
    });
  }

  const swatch=i=>'var(--series-'+i+')';
  function comparison(host,p,channel){
    const [axis,...names]=p.columns;
    const {rows}=p;
    const group=node('div','comparison');
    host.append(group);
    if(p.type==='values'){
      const body=node('div','explanation');
      const line=node('div','reading');
      const slider=node('input');
      slider.type='range';slider.min=0;slider.max=rows.length-1;slider.ariaLabel=axis;
      slider.oninput=()=>channel.select(rows[Number(slider.value)][0]);
      body.append(line,slider);
      const stats=names.map((name,i)=>{
        const article=node('article'),key=node('div','label',name);
        key.style.setProperty('--dot',swatch(i));
        const value=node('div','value');
        article.append(key,value);
        body.append(article);
        return value;
      });
      group.append(body);
      return channel.listen(i=>{
        const row=rows[i];
        line.textContent=axis+' · '+row[0];
        slider.value=i;
        stats.forEach((value,j)=>{
          const n=row[j+1],delta=n-rows[0][j+1];
          value.replaceChildren(node('strong','',String(n)+(p.unit?' '+p.unit:'')),
            node('small','',i?(delta>0?'+':'')+fmt(delta)+' since '+axis+' '+rows[0][0]:'Starting value'));
        });
      });
    }
    const key=node('div','series-key');
    const labels=names.map((name,i)=>{
      const label=node('span','',name+' ');
      const n=node('strong');
      label.append(n);label.style.setProperty('--dot',swatch(i));key.append(label);
      return n;
    });
    group.append(key);
    const points=rows.map(([x,y])=>[x,y]);
    return graph(group,{...p,points,x:axis,y:p.unit},null,channel,labels);
  }
  function graph(host,p,clock,channel,labelsBySeries){
    const {fall,points}=p;
    const wrap=node('div','visual-plot');
    const width=694;
    const height=innerHeight>=540 && innerWidth<920?500:306;
    const plot=svg('svg',{width:'100%',height:'100%',viewBox:'0 0 694 '+height,role:'img','aria-label':p.title});
    wrap.append(plot);host.append(wrap);
    const start=fall?0:points[0][0],end=fall?fall.duration:points.at(-1)[0];
    const values=fall?[0,fall.h]:p.columns?p.rows.flatMap(r=>r.slice(1)):points.map(pair=>pair[1]);
    const min=Math.min(...values),max=Math.max(...values);
    const span=max-min || Math.max(1,Math.abs(max)*.1);
    const scale=Math.max(Number.MIN_VALUE,10**Math.floor(Math.log10(span/4)));
    const step=[1,2,2.5,5,10].map(k=>k*scale).find(k=>k>=span/5) || span;
    const low=Math.floor((min-(min===max?span/2:0))/step)*step;
    const high=Math.ceil((max+(min===max?span/2:0))/step)*step;
    const top=38,bottom=height-55,margin=Math.abs(low)>999 || high>999 || step<.01?83:55,right=656;
    const X=t=>margin+(t-start)*(right-margin)/(end-start),Y=h=>bottom-(bottom-top)*(h-low)/(high-low);
    const labels=svg('g',{'font-size':12,fill:'var(--soft)'});
    plot.append(labels);
    const label=(x,y,val,props={})=>svg('text',{x,y,'text-anchor':'middle',...props},val);
    labels.append(label(26,23,fall?'Height (m)':p.y,{'text-anchor':'start','font-size':13}),
      label(356,height-14,fall?'Time (s)':p.x,{'font-size':13}));
    const axis=n=>String(Number(n.toPrecision(5)));
    const ticks=[];
    for(let i=0;i<=Math.min(10,Math.round((high-low)/step));i++){
      const v=low+i*step;
      labels.append(svg('path',{d:'M'+margin+' '+Y(v)+'H'+right,stroke:'var(--border)'}),
        label(margin-13,Y(v)+4,axis(Math.abs(v)<step*1e-6?0:v),{'text-anchor':'end'}));
    }
    const n=fall?6:Math.min(6,points.length-1);
    for(let i=0;i<=n;i++){
      const x=fall?end*i/n:start+(end-start)*i/n;
      const tick=label(X(x),bottom+20,axis(x));
      labels.append(tick);ticks.push([x,tick]);
    }
    const grad=svg('linearGradient',{id:'curve',x1:0,y1:0,x2:0,y2:1});
    for(const [offset,opacity] of [[0,.22],[1,.015]])grad.append(svg('stop',{offset,'stop-color':'var(--visual-ink)','stop-opacity':opacity}));
    const defs=svg('defs');defs.append(grad);plot.append(defs);
    const d=fall?'M'+margin+' '+Y(fall.h)+' Q'+(margin+right)/2+' '+Y(fall.h)+' '+right+' '+Y(0):
      points.map(([x,y],i)=>(i?'L':'M')+X(x)+' '+Y(y)).join(' ');
    const highlights=[];
    if(p.columns){
      p.columns.slice(1).forEach((name,i)=>{
        const path=p.rows.map((r,j)=>(j?'L':'M')+X(r[0])+' '+Y(r[i+1])).join(' ');
        const title=svg('title',{},name),line=svg('path',{d:path,stroke:swatch(i),'stroke-width':3,fill:'none','stroke-linejoin':'round'});
        line.append(title);
        plot.append(line);
        highlights.push(svg('circle',{r:5.5,fill:swatch(i),stroke:'var(--bg)','stroke-width':2}));
      });
    }else plot.append(svg('path',{d:d+' V'+bottom+' H'+margin+' Z',fill:'url(#curve)'}),
      svg('path',{d,stroke:'var(--visual-ink)','stroke-width':3,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'}));
    const dot=svg('g'),guide=svg('path',{stroke:'var(--visual-ink)','stroke-width':1.4,'stroke-dasharray':'4 4'});
    const bubble=svg('rect',{height:28,rx:14,fill:'var(--accent-bg)'});
    const reading=label(0,0,'',{fill:'var(--visual-ink)','font-weight':600,'font-size':14});
    dot.append(guide,svg('circle',{r:13,fill:'var(--visual-ink)',opacity:.22}),
      svg('circle',{r:6.5,fill:'var(--visual-ink)',stroke:'var(--bg)','stroke-width':2,'data-focus':''}),bubble,reading);
    if(p.columns)dot.replaceChildren(guide,bubble,reading);
    plot.append(dot,...highlights);
    let current;
    function update(t){
      current=t;
      const h=fall?(t===end?0:Math.max(0,fall.h-fall.g*t*t/2)):points[t][1];
      const x=fall?t:points[t][0],px=X(x),py=Y(h);
      dot.setAttribute('transform','translate('+px+' '+py+')');
      guide.setAttribute('d','M0 0V'+(bottom-py));
      const value=fall?fmt(h)+' m':p.columns?fmt(x):fmt(x)+' · '+fmt(h);
      highlights.forEach((mark,i)=>{
        mark.setAttribute('cx',px);mark.setAttribute('cy',Y(p.rows[t][i+1]));
        labelsBySeries[i].textContent=p.rows[t][i+1];
      });
      const w=Math.max(74,value.length*8+20),dx=Math.max(margin+w/2+4-px,Math.min(0,width-5-w/2-px));
      const dy=py<64?22:-51;
      bubble.setAttribute('width',w);bubble.setAttribute('x',dx-w/2);bubble.setAttribute('y',dy);
      reading.textContent=value;reading.setAttribute('x',dx);reading.setAttribute('y',dy+18.5);
      wrap.setAttribute('aria-valuenow',t);wrap.setAttribute('aria-valuetext',p.columns?p.columns.map((k,i)=>k+' '+p.rows[t][i]).join(', '):fmt(x)+', '+value);
      for(const [v,tick] of ticks){
        const selected=Math.abs(v-x)<1e-7;
        tick.setAttribute('fill',selected?'var(--visual-ink)':'var(--soft)');
        tick.setAttribute('font-weight',selected?650:420);
      }
    }
    wrap.tabIndex=0;wrap.setAttribute('role','slider');wrap.ariaLabel=p.title;
    const maxIndex=fall?end:points.length-1;
    wrap.setAttribute('aria-valuemin',0);wrap.setAttribute('aria-valuemax',maxIndex);
    const seek=t=>fall?clock.seek(t):channel.select(points[Math.max(0,Math.min(t,maxIndex))][0]);
    wrap.onkeydown=e=>{
      const delta=fall?end/30:1;
      const next={ArrowRight:current+delta,ArrowUp:current+delta,ArrowDown:current-delta,ArrowLeft:current-delta,Home:0,End:maxIndex}[e.key];
      if(next!==undefined){e.preventDefault();seek(next);}
    };
    function inspect(e){
      const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(plot.getScreenCTM().inverse());
      const x=start+(pt.x-margin)*(end-start)/(right-margin);
      if(fall)seek(x);
      else seek(points.reduce((best,p,i)=>Math.abs(p[0]-x)<Math.abs(points[best][0]-x)?i:best,0));
    }
    wrap.onpointerdown=e=>{wrap.setPointerCapture(e.pointerId);inspect(e);};
    wrap.onpointermove=e=>{if(wrap.hasPointerCapture(e.pointerId) || !fall && e.pointerType==='mouse')inspect(e);};
    if(fall)return clock.listen(window.frameElement,update);
    return channel.listen(update);
  }
  function sketch(host,p){
    const art=svg('svg',{class:'sketch',viewBox:'0 0 640 260',role:'img','aria-label':p.title});
    const defs=svg('defs'),marker=svg('marker',{id:'tip',markerWidth:8,markerHeight:8,refX:7,refY:4,orient:'auto'});
    marker.append(svg('path',{d:'M0 0L8 4L0 8Z',fill:'var(--visual-ink)'}));defs.append(marker);art.append(defs);
    const style={fill:'var(--accent-bg)',stroke:'var(--visual-ink)','stroke-width':2};
    for(const [kind,x,y,a,b] of p.shapes){
      if(kind==='text'){
        const label=svg('text',{x,y,'text-anchor':'middle','dominant-baseline':'middle',fill:'var(--hi)','font-size':15},a);
        art.append(label);
      }else if(kind==='circle')art.append(svg('circle',{cx:x,cy:y,r:a,...style}));
      else if(kind==='box')art.append(svg('rect',{x,y,width:a,height:b,rx:12,...style}));
      else art.append(svg('line',{x1:x,y1:y,x2:a,y2:b,...style,'marker-end':kind==='arrow'?'url(#tip)':'none'}));
    }
    if(!p.motions){host.append(art);return;}
    const timer=host.scoutTimeline=clock({duration:p.duration,t:0});
    const unsubscribe=playback(host,timer,p,art,t=>{
      for(const {shape,offsets} of p.motions){
        const progress=t/p.duration*(offsets.length-1);
        const i=Math.min(Math.floor(progress),offsets.length-2);
        const [x,y]=offsets[i].map((v,k)=>v+(offsets[i+1][k]-v)*(progress-i));
        art.children[shape+1].setAttribute('transform','translate('+x+' '+y+')');
      }
    });
    return ()=>{unsubscribe();timer.stop();};
  }
  // Orthographic projection with depth sorting. A map uses the same
  // sphere at unit radius with great-circle segments between waypoints.
  function spatialView(host,p){
    const map=p.type==='map',rad=Math.PI/180;
    host.dataset.spatial=p.type;
    const box=node('div','spatial');
    const art=svg('svg',{viewBox:'0 0 640 320',role:'img','aria-label':p.title});
    const controls=node('div','spatial-controls');
    box.tabIndex=0;box.ariaLabel='Rotate '+p.name+' with arrow keys';
    box.append(art,controls);host.append(box);
    const sphere=(a,b)=>[Math.cos(a*rad)*Math.sin(b*rad),Math.sin(a*rad),Math.cos(a*rad)*Math.cos(b*rad)];
    const center=[0,1,2].map(i=>p.vertices.reduce((s,v)=>s+v[i],0)/p.vertices.length);
    const vectors=p.vertices.map(v=>map?sphere(...v.slice(0,2)):center.map((c,i)=>v[i]-c));
    const scale=map?1:Math.max(...vectors.map(v=>Math.hypot(...v))) || 1;
    const vertices=vectors.map(v=>v.map(n=>n/scale));
    const initial=map?[-p.vertices[0][1],p.vertices[0][0]]:[-26,18];
    let [yaw,pitch]=initial,zoom=1,drag;
    const grid=[];
    let coastline=[];
    const stroke=(fn,n)=>grid.push(Array.from({length:n+1},(_,i)=>fn(i/n)));
    if(map){
      for(let lat=-60;lat<=60;lat+=30)stroke(t=>sphere(lat,t*360),72);
      for(let lon=-180;lon<180;lon+=30)stroke(t=>sphere(t*180-90,lon),36);
    }
    const paths=p.edges.map(([a,b])=>{
      if(!map)return [vertices[a],vertices[b]];
      return Array.from({length:41},(_,i)=>{
        const v=vertices[a].map((n,j)=>n+(vertices[b][j]-n)*i/40);
        const length=Math.hypot(...v);
        return length>1e-9?v.map(n=>n/length):null;
      });
    });
    function draw(){
      const size=(map?140:128)*zoom;
      const c=Math.cos(yaw*rad),s=Math.sin(yaw*rad),d=Math.cos(pitch*rad),f=Math.sin(pitch*rad);
      function project([x,y,z]){
        const depth=c*z-s*x;
        return [320+size*(x*c+z*s),158-size*(y*d-depth*f),y*f+depth*d];
      }
      const scene=svg('g');
      if(map)scene.append(svg('circle',{cx:320,cy:158,r:size,fill:'var(--accent-bg)',stroke:'var(--soft)'}));
      function trace(path,color,width){
        let line='',start=true;
        for(const v of path){
          if(!v){start=true;continue;}
          const [x,y,z]=project(v);
          if(map && z<-.001){start=true;continue;}
          line+=(start?'M':'L')+x.toFixed(2)+' '+y.toFixed(2);
          start=false;
        }
        if(line)scene.append(svg('path',{d:line,stroke:color,'stroke-width':width,fill:'none','stroke-linecap':'round'}));
      }
      grid.forEach(v=>trace(v,'var(--line-strong)',1));
      coastline.forEach(v=>trace(v,'var(--soft)',.85));
      paths.forEach(v=>trace(v,map?swatch(1):'var(--soft)',map?3:2.5));
      const placed=[];
      const items=vertices.map((v,i)=>[...project(v),i]).sort((a,b)=>a[2]-b[2]);
      for(const [x,y,z,i] of items){
        if(map && z<-.001)continue;
        const title=p.vertices[i].at(-1),r=map?6:7+z*3;
        const dot=svg('circle',{cx:x,cy:y,r,fill:map?swatch(2):swatch(0),stroke:'var(--bg)','stroke-width':1.5});
        dot.append(svg('title',{},title));scene.append(dot);
        if(!title)continue;
        const w=title.length*8.4+8,tx=Math.max(w/2,Math.min(640-w/2,x));
        const ty=[y-r-7,y+r+20,y-r-29,y+r+42].find(t=>t>=17 && t<=316 &&
          !placed.some(([a,b,l])=>Math.abs(a-tx)<(l+w)/2 && Math.abs(b-t)<19));
        if(!ty)continue;
        placed.push([tx,ty,w]);
        scene.append(svg('text',{x:tx,y:ty,'text-anchor':'middle','font-size':15,'font-weight':550,
          fill:'var(--text)',stroke:'var(--bg)','paint-order':'stroke','stroke-width':4},title));
      }
      art.replaceChildren(scene);
    }
    const move=(a,b,k=1)=>{
      yaw=(yaw+a)%360;pitch=Math.min(90,Math.max(-90,pitch+b));zoom=Math.min(2,Math.max(.5,zoom*k));draw();
    };
    const reset=()=>{[yaw,pitch]=initial;zoom=1;draw();};
    const actions={ArrowLeft:()=>move(-15,0),ArrowRight:()=>move(15,0),ArrowUp:()=>move(0,10),
      ArrowDown:()=>move(0,-10),'+':()=>move(0,0,1.15),'-':()=>move(0,0,1/1.15),Home:reset};
    for(const [key,label,glyph] of [['ArrowLeft','Rotate left','↶'],['ArrowRight','Rotate right','↷'],['-','Zoom out','−'],['+','Zoom in','+'],['Home','Reset view','Reset']]){
      const button=node('button','',glyph);
      button.type='button';button.ariaLabel=button.title=label;button.onclick=actions[key];controls.append(button);
    }
    host.scoutOrbit=(action,place)=>{
      if(Object.hasOwn(actions,action)){actions[action]();return true;}
      if(!map || !place)return false;
      const matches=p.vertices.filter(v=>v.at(-1).toLowerCase()===place);
      if(matches.length!==1)return false;
      const [[lat,lon]]=matches;
      yaw=-lon;pitch=lat;draw();
      return true;
    };
    box.onkeydown=e=>{if(Object.hasOwn(actions,e.key)){e.preventDefault();actions[e.key]();}};
    art.onpointerdown=e=>{art.setPointerCapture(e.pointerId);drag=e;};
    art.onpointermove=e=>{
      if(!drag || !art.hasPointerCapture(e.pointerId))return;
      move((e.clientX-drag.clientX)*.6,(e.clientY-drag.clientY)*.6);drag=e;
    };
    art.onlostpointercapture=()=>{drag=null;};
    if(map){
      const list=node('div','waypoints');
      p.vertices.forEach(([lat,lon,name])=>{
        const b=node('button','',name || lat+'°, '+lon+'°');
        b.type='button';b.title=lat+'°, '+lon+'°';
        b.onclick=()=>{yaw=-lon;pitch=lat;draw();};
        list.append(b);
      });
      host.append(list);
      // A missing basemap must not disable inspection or route navigation.
      import('/scout-coastlines.js').then(({default:rings})=>{
        if(!box.isConnected)return;
        coastline=rings.map(r=>Array.from({length:r.length/2},(_,i)=>sphere(r[2*i+1]/100,r[2*i]/100)));
        draw();
        art.dataset.coastlines='ready';
      }).catch(()=>{art.dataset.coastlines='unavailable';});
    }
    draw();
  }
  function render(host,p,clock,channel){
    let cleanup;
    host.classList.add('scout-visual','scout-output-inline');
    if(clock)host.scoutTimeline=clock;
    switch(p.type){
      case 'media':{
        // Only local, already-generated attachments reach this path. They
        // cannot be provided by a model plan or an untrusted remote URL.
        const el=node(p.name==='Video'?'video':'img','call-media');
        el.controls=true;el.playsInline=true;el.alt=p.title;
        el.ariaLabel=p.title;
        const url=URL.createObjectURL(p.file);
        el.src=url;host.append(el);
        return ()=>{el.pause?.();el.removeAttribute('src');URL.revokeObjectURL(url);};
      }
      case 'fall':return simulation(host,p.fall,clock);
      case 'laws':host.innerHTML=equations(p.fall.g);return;
      case 'worked':return worked(host,p.fall,clock);
      case 'plot':case 'curve':cleanup=graph(host,p,clock,channel);break;
      case 'values':case 'series':cleanup=comparison(host,p,channel);break;
      case 'map':case 'model':spatialView(host,p);break;
      case 'diagram':cleanup=sketch(host,p);break;
      case 'text':{
        const content=node('div','scout-rich-reply explanation');
        scoutInline.append(content,p.text,'answer',[],{previewOnly:true});
        host.append(content);break;
      }
      default:{
        const group=node('div','explanation visual-'+p.type);
        const numbers=p.type==='bar'?p.rows.map(r=>r[1]):[];
        const low=Math.min(...numbers,0),range=Math.max(0,...numbers)-low || 1;
        for(const [i,[key,val,hint]] of p.rows.entries()){
          const article=node('article');
          if(p.type==='steps')article.append(node('span','num',i+1));
          if(p.type==='flow' || p.type==='timeline')article.append(node('span','step-dot'));
          const name=node('div','label',key);
          if(hint)name.append(node('small','',hint));
          const value=node('div','value'+(p.type==='equations'?' math':''),val);
          if(p.type==='bar'){
            const track=node('div','bar'),bar=node('span');
            bar.style.width=Math.abs(val)/range*100+'%';bar.style.left=(Math.min(0,val)-low)/range*100+'%';
            track.append(bar);value.append(track);
          }
          article.append(name,value);group.append(article);
        }
        host.append(group);
      }
    }
    if(p.note)(host.querySelector('.explanation') || host).append(node('div','visual-note',p.note));
    return cleanup;
  }
  return {requested,slots,prepare,render,clock,plan,restore,link,fromSheet,wholeSheet};
})();
