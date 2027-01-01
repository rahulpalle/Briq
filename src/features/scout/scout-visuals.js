// Read-only call visuals. Only typed data crosses into a pane. The diagram
// vocabulary, geometry, playback and calculations all belong to Briq.
const scoutVisuals=(()=>{
  const slots=['Visual 1','Visual 2','Visual 3','Visual 4'];
  function requested(input,active=false){
    const s=input.trim().toLowerCase().replaceAll('’',"'").replace(/\s+/g,' ');
    if(scoutLiveWorkflows.noScreens(s) ||
       /\b(?:send|forward|publish|schedule|delete|archive|save|export|download|write to|rename|edit|add to|attach|share|invite|open|close|pin|unpin|upload|import|move|switch to|in a file|draft|compose|remind|set up|mark as|generate (?:an? )?(?:image|video))\b/.test(s) ||
       /\b(?:my |our |the |this |a |an |new )?(?:inbox|emails?|messages?|gmail|calendar|tasks?|meetings?|crm|files?|workbooks?|spreadsheets?|sheets?|docs?|slides?|documents?|presentations?|folders?|notes?|pdfs?|pptx|csv|plugins?|bots?|workspace|connected apps?|my (?:contacts|customers|projects|chats|dashboard|messages|deals|leads|schedule|day|week))\b/.test(s) ||
       /^(?:(?:hey )?scout,? |please |can you )*(?:go back|back|return|stop|pause|resume|undo|redo|cancel|repeat|start over|remove|hide|clear|replace|swap|focus|expand|minimize|maximize|add (?:a )?(?:screen|view|pane))\b/.test(s))return false;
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
    return {duration,motions};
  }
  function panel(raw){
    if(!raw || typeof raw!=='object')return;
    const type=raw.type;
    const base={type,name:text(raw.name,32) || 'Visual',title:text(raw.title,90) || 'Overview',note:text(raw.note,300)};
    if(type==='text' && text(raw.text))return {...base,text:text(raw.text,6000)};
    if(type==='diagram' && Array.isArray(raw.shapes) && raw.shapes.length && raw.shapes.length<=80 && raw.shapes.every(shape))
      return {...base,shapes:raw.shapes.map(row=>row.slice(0,5)),...motion(raw)};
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
    const body=p.text || p.rows?.map(row=>row.filter(v=>v!=='').join(' · ')).join('\n') ||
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
            const panels=spec.slice(0,count(prompt) || 4).map(panel);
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
    return {play,stop,listen,seek:time=>{stop();seek(time);}};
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
   <radialGradient id="ball" cx=".3" cy=".23" r=".8"><stop stop-color="#effbff"/><stop offset=".23" stop-color="#88ceff"/><stop offset=".7" stop-color="#3384f7"/><stop offset="1" stop-color="#1747a1"/></radialGradient>
   <radialGradient id="bloom"><stop stop-color="#439fff" stop-opacity=".44"/><stop offset="1" stop-color="#3894ff" stop-opacity="0"/></radialGradient>
   <linearGradient id="trail" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4e9aff" stop-opacity="0"/><stop offset="1" stop-color="#509aff" stop-opacity=".4"/></linearGradient>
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

  function graph(host,p,clock){
    const {fall,points}=p;
    const wrap=node('div','visual-plot');
    const width=694;
    const height=innerHeight>=540 && innerWidth<920?500:306;
    const plot=svg('svg',{width:'100%',height:'100%',viewBox:'0 0 694 '+height,role:'img','aria-label':p.title});
    wrap.append(plot);host.append(wrap);
    const start=fall?0:points[0][0],end=fall?fall.duration:points.at(-1)[0];
    const values=fall?[0,fall.h]:points.map(pair=>pair[1]);
    const min=Math.min(...values),max=Math.max(...values);
    const span=max-min || Math.max(1,Math.abs(max)*.1);
    const scale=10**Math.floor(Math.log10(span/4));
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
    for(const [offset,opacity] of [[0,.22],[1,.015]])grad.append(svg('stop',{offset,'stop-color':'var(--blue)','stop-opacity':opacity}));
    const defs=svg('defs');defs.append(grad);plot.append(defs);
    const d=fall?'M'+margin+' '+Y(fall.h)+' Q'+(margin+right)/2+' '+Y(fall.h)+' '+right+' '+Y(0):
      points.map(([x,y],i)=>(i?'L':'M')+X(x)+' '+Y(y)).join(' ');
    plot.append(svg('path',{d:d+' V'+bottom+' H'+margin+' Z',fill:'url(#curve)'}),
      svg('path',{d,stroke:'var(--blue)','stroke-width':3,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'}));
    const dot=svg('g'),guide=svg('path',{stroke:'var(--blue)','stroke-width':1.4,'stroke-dasharray':'4 4'});
    const bubble=svg('rect',{height:28,rx:14,fill:'var(--accent-bg)'});
    const reading=label(0,0,'',{fill:'var(--blue)','font-weight':600,'font-size':14});
    dot.append(guide,svg('circle',{r:13,fill:'var(--blue)',opacity:.22}),
      svg('circle',{r:6.5,fill:'var(--blue)',stroke:'var(--bg)','stroke-width':2,'data-focus':''}),bubble,reading);
    plot.append(dot);
    let current;
    function update(t){
      current=t;
      const h=fall?(t===end?0:Math.max(0,fall.h-fall.g*t*t/2)):points[t][1];
      const x=fall?t:points[t][0],px=X(x),py=Y(h);
      dot.setAttribute('transform','translate('+px+' '+py+')');
      guide.setAttribute('d','M0 0V'+(bottom-py));
      const value=fall?fmt(h)+' m':fmt(x)+' · '+fmt(h);
      const w=Math.max(74,value.length*8+20),dx=Math.max(margin+w/2+4-px,Math.min(0,width-5-w/2-px));
      const dy=py<64?22:-51;
      bubble.setAttribute('width',w);bubble.setAttribute('x',dx-w/2);bubble.setAttribute('y',dy);
      reading.textContent=value;reading.setAttribute('x',dx);reading.setAttribute('y',dy+18.5);
      wrap.setAttribute('aria-valuenow',t);wrap.setAttribute('aria-valuetext',fmt(x)+', '+value);
      for(const [v,tick] of ticks){
        const selected=Math.abs(v-x)<1e-7;
        tick.setAttribute('fill',selected?'var(--blue)':'var(--soft)');
        tick.setAttribute('font-weight',selected?650:420);
      }
    }
    wrap.tabIndex=0;wrap.setAttribute('role','slider');wrap.ariaLabel=p.title;
    const maxIndex=fall?end:points.length-1;
    wrap.setAttribute('aria-valuemin',0);wrap.setAttribute('aria-valuemax',maxIndex);
    const seek=t=>fall?clock.seek(t):update(Math.max(0,Math.min(t,maxIndex)));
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
    update(Math.floor(points.length/2));
  }
  function sketch(host,p){
    const art=svg('svg',{class:'sketch',viewBox:'0 0 640 260',role:'img','aria-label':p.title});
    const defs=svg('defs'),marker=svg('marker',{id:'tip',markerWidth:8,markerHeight:8,refX:7,refY:4,orient:'auto'});
    marker.append(svg('path',{d:'M0 0L8 4L0 8Z',fill:'var(--blue)'}));defs.append(marker);art.append(defs);
    const style={fill:'var(--accent-bg)',stroke:'var(--blue)','stroke-width':2};
    for(const [kind,x,y,a,b] of p.shapes){
      if(kind==='text'){
        const label=svg('text',{x,y,'text-anchor':'middle','dominant-baseline':'middle',fill:'var(--hi)','font-size':15},a);
        art.append(label);
      }else if(kind==='circle')art.append(svg('circle',{cx:x,cy:y,r:a,...style}));
      else if(kind==='box')art.append(svg('rect',{x,y,width:a,height:b,rx:12,...style}));
      else art.append(svg('line',{x1:x,y1:y,x2:a,y2:b,...style,'marker-end':kind==='arrow'?'url(#tip)':'none'}));
    }
    if(!p.motions){host.append(art);return;}
    const timer=clock({duration:p.duration,t:0});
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
  function render(host,p,clock){
    let cleanup;
    host.classList.add('scout-visual','scout-output-inline');
    switch(p.type){
      case 'fall':return simulation(host,p.fall,clock);
      case 'laws':host.innerHTML=equations(p.fall.g);return;
      case 'worked':return worked(host,p.fall,clock);
      case 'plot':case 'curve':return graph(host,p,clock);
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
  return {requested,slots,prepare,render,clock};
})();
