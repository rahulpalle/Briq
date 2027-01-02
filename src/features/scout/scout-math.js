// Keep the model's original text for history, copying, citations and exports.
// Only the presentation and speech paths consume these derived expressions.
const scoutMath=(()=>{
  const format=typeof module!=='undefined'&&module.exports?require('./scout-format.js'):scoutFormat;
  const shields=/^[ \t]*(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*\r?$|(?![\s\S]))|\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)|(?<!\x60)(\x60{1,2})(?!\x60)[^\n]*?(?<!\x60)\2(?!\x60)|!?\[[^\[\]\n]*\]\(https?:\/\/[^\s)]+\)|https?:\/\/\S+/gm;
  // Preserve data embedded after a request as well as standalone data. This
  // also applies before a pasted or streamed JSON document is complete.
  const dataStart=/(?:^|[\n:])[ \t]*(?:\{\s*"|\[\s*(?:\{\s*"|"))/;
  const sourceStart=/^[ \t]*(?:(?:const|let|var)\s+(?:[\w$]+\s*(?:=|:|;)|[{\[])|import |def |function |<\?xml)/m;
  const hasFence=/^[ \t]*(?:\x60{3}|~{3})/m;
  function rawData(text){
    return dataStart.test(text)&&!hasFence.test(text);
  }
  function literalPrompt(text){
    // A paste may include instructions above raw data or unfenced source.
    // Do not silently turn a program's XOR or a CSV field into math.
    return format.literal(text)||!hasFence.test(text)&&
      (sourceStart.test(text)||dataStart.test(text)||/[:\n]/.test(text)&&format.exact(text));
  }
  // An escaped currency symbol belongs to the enclosing formula. Only
  // exclude it as a delimiter, otherwise it splits the expression in two.
  const delimiters=/\\\[([\s\S]{1,2048}?)\\\]|(?<!\\)\$\$([\s\S]{1,2048}?)(?<!\\)\$\$|\\\(([\s\S]{1,2048}?)\\\)|(?<![\\\w$])\$(?![\s$])((?:\\\$|[^\n$]){1,512}?)(?<![\\\s])\$(?![\w$])/g;
  // Unmarked prose is intentionally conservative. Dates, routes, prices and
  // identifiers must not become formulas just because they contain a slash.
  const bare=/(?<![\w./\\^])(?:(?:[a-zA-Z]|\d+|\([^()\n]{1,48}\))\^(?:\{[-+\w/ ]{1,20}\}|\([-+\w/ ]{1,20}\)|1\/2|[+-]?\d+|[a-zA-Z])|sqrt\([\dA-Za-z .+-]{1,40}\)|\\(?:sqrt\{[^{}\n]{1,60}\}|(?:[dt]?frac)\{[^{}\n]{1,60}\}\{[^{}\n]{1,60}\}))(?![\w/])/g;
  const line=/^([0-9A-Za-z+\-−*/÷×=±^(). \t]{1,256})$/gm;
  function normalize(input){
    return input.trim().replace(/−/g,'-').replace(/÷/g,'\\div ').replace(/×/g,'\\times ').replace(/±/g,'\\pm ')
      .replace(/(\d)%/g,'$1\\%').replace(/(?<!\\)\$(?=\d)/g,'\\$$')
      .replace(/\bsqrt\(([^()\n]+)\)/g,'\\sqrt{$1}')
      .replace(/(?<![\w\\])([a-zA-Z]|\d+|\([^()\n]+\))\^(?:\{1\/2\}|\(1\/2\)|1\/2(?![\d/]))/g,'\\sqrt{$1}')
      .replace(/\^\(([^()\n]{1,32})\)/g,'^{$1}').replace(/\^([+-]?\d+\.\d+|[+-]?\d{2,}|[+-]\d)/g,'^{$1}')
      .replace(/(?<![\w./^])(\d+)\s*\/\s*(\d+)(?![\w/]|[.]\d)/g,'\\frac{$1}{$2}');
  }
  // These unit and symbol shortcuts are for a draft only. They share the
  // code, URL and delimiter exclusions of the display renderer.
  const shorthand=/(?<![\w./\\])(?:[cmk]?m\/s\^(?:\{[23]\}|[23])|(?:\d+[a-zA-Z]|(?<==)[a-z]{2})\^[+-]?\d+|\d+\s*\^\{?\\circ\}?|(?:[α-ωΑ-Ω]|\\[a-zA-Z]+)(?:_(?:\{[a-z0-9]+\}|[a-z0-9]))?)(?![\w/\\])/g;
  const draftBare=new RegExp(shorthand.source+'|'+bare.source,'g');
  function formulas(text,draft=false,limit=96){
    const items=[];
    function add(start,raw,tex,block=false){
      if(items.length>=limit || !tex.trim())return;
      items.push({start,end:start+raw.length,tex:normalize(tex),block});
    }
    function raw(s,offset){
      for(const m of s.matchAll(draft?draftBare:bare)){
        // A prefix of a decimal exponent must never become a separate power.
        if(/\^\d+$/.test(m[0])&&/^\.\d/.test(s.slice(m.index+m[0].length)))continue;
        add(offset+m.index,m[0],m[0]);
      }
    }
    function prose(s,offset){
      let pos=0;
      for(const m of s.matchAll(line)){
        const equation=m[1].trim();
        if(equation.length>256 || !/[=]/.test(equation) || !/[+*/^÷×±-]/.test(equation) || /[a-z]{2,}/i.test(equation.replace(/\bsqrt\(/g,'(')))continue;
        raw(s.slice(pos,m.index),offset+pos);
        add(offset+m.index,m[0],equation,true);
        pos=m.index+m[0].length;
      }
      raw(s.slice(pos),offset+pos);
    }
    function math(s,offset){
      let pos=0;
      for(const m of s.matchAll(delimiters)){
        if(m[4] && /[a-z]{3,}\s+[a-z]{2,}/i.test(m[4]))continue;
        prose(s.slice(pos,m.index),offset+pos);
        add(offset+m.index,m[0],m[1]||m[2]||m[3]||m[4],!!(m[1]||m[2]));
        pos=m.index+m[0].length;
      }
      prose(s.slice(pos),offset+pos);
    }
    if(!/[\\$^=]|sqrt\(|[α-ωΑ-Ω]_/.test(text))return items;
    let pos=0;
    for(const m of text.matchAll(shields)){
      math(text.slice(pos,m.index),pos);
      pos=m.index+m[0].length;
    }
    math(text.slice(pos),pos);
    return items;
  }

  const words={'+':'plus','-':'minus','=':'equals','*':'times','/':'divided by','<':'less than','>':'greater than',
    div:'divided by',times:'times',cdot:'times',pm:'plus or minus',leq:'less than or equal to',geq:'greater than or equal to',
    neq:'does not equal',approx:'approximately',infty:'infinity',sum:'sum',int:'integral',to:'approaches',circ:'degrees',sin:'sine',cos:'cosine',tan:'tangent'};
  function readable(tex,spoken){
    // TeX allows a single unbraced token as a fraction argument.
    let value=tex.replace(/\\(ne|le|ge)(?![a-z])/gi,'\\$1q')
      .replace(/\\([td]?frac)\s*([0-9a-zA-Z])/g,'\\$1{$2}')
      .replace(/(\\[td]?frac\{[^{}]+\})\s*([0-9a-zA-Z])/g,'$1{$2}');
    if(spoken)value=value
      .replace(/\\(sum|prod|int)_\s*(?:\{([^{}]+)\}|(\w))\s*\^\s*(?:\{([^{}]+)\}|(\w))/g,
        (_,op,lo,a,hi,b)=>({sum:'sum',prod:'product',int:'integral'})[op]+' from '+(lo||a)+' to '+(hi||b)+' of ')
      .replace(/\\lim_\{([^{}]+)\}/g,' limit as $1 of ')
      .replace(/\\sqrt\[([0-9]+)\]\{([^{}]+)\}/g,(_,n,x)=>' '+(n==='3'?'cube root':n==='2'?'square root':'root of order '+n)+' of ('+x+')')
      .replace(/\\begin\{([pbvBV]?matrix)\}([\s\S]*?)\\end\{\1\}/g,(_,type,body)=>
        'matrix '+body.split('\\\\').map((s,i)=>'row '+(i+1)+', '+s.replace(/&/g,', ')).join('. ')+'. ');
    value=value.replace(/\\(?:left|right|big|Big|displaystyle|quad|qquad)\b|\\[,;! ]/g,' ')
      .replace(/\\(?:begin|end)\{[\w*]+\}|\\\\|&/g,' ')
      .replace(/\\%/g,spoken?' percent ':'%');
    // Work inside out so nested fractions and grouped exponents stay intact.
    for(let n=0;n<12;n++){
      const before=value;
      value=value.replace(/\\(?:text|mathrm|operatorname|mathbf|mathit)\{([^{}]*)\}/g,' $1 ')
        .replace(/\\[td]?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,(_,a,b)=>{
          const group=x=>/^[\w.]+$/.test(x)?x:'('+x+')';
          return group(a)+(spoken?' over ':'/')+group(b);
        }).replace(/\\sqrt\{([^{}]+)\}/g,spoken?' square root of ($1)':'√($1)')
        .replace(/\^(?:\{2\}|2(?!\d))/g,spoken?' squared ':'²')
        .replace(/\^(?:\{3\}|3(?!\d))/g,spoken?' cubed ':'³')
        .replace(/\^(?:\{([^{}]+)\}|(\w))/g,spoken?' to the power of $1$2 ':'^$1$2')
        .replace(/_(?:\{([^{}]+)\}|(\w))/g,spoken?' subscript $1$2 ':'_$1$2');
      if(value===before)break;
    }
    if(spoken)value=value.replace(/\)\s*\(/g,') times (').replace(/\\([a-zA-Z]+)|[+=*/<>-]/g,(all,cmd)=>' '+(words[cmd||all]||cmd||all)+' ');
    else value=value.replace(/\\(div|times|cdot|pm|pi|leq|geq|neq|approx|infty)(?![a-zA-Z])/g,(_,cmd)=>
      ({div:'÷',times:'×',cdot:'·',pm:'±',pi:'π',leq:'≤',geq:'≥',neq:'≠',approx:'≈',infty:'∞'})[cmd]);
    return value.replace(/[\\{}]/g,'').replace(/\s+/g,' ').replace(/\s+([.,)])/g,'$1').trim();
  }
  // A native text control keeps platform selection, dictation and undo.
  // Only transcribe the subset we can represent without dropping operators.
  const symbols={alpha:'α',beta:'β',gamma:'γ',delta:'δ',Delta:'Δ',epsilon:'ε',theta:'θ',lambda:'λ',mu:'μ',rho:'ρ',sigma:'σ',tau:'τ',phi:'φ',omega:'ω',Omega:'Ω',pi:'π',infty:'∞',times:'×',cdot:'·',div:'÷',pm:'±',geq:'≥',leq:'≤',neq:'≠',approx:'≈',circ:'°',degree:'°'};
  const supers='⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻',subs='₀₁₂₃₄₅₆₇₈₉₊₋ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ';
  function script(value,alphabet){
    return Array.from(value,c=>alphabet['0123456789+-aehijklmnoprstuvx'.indexOf(c)]).join('');
  }
  function compact(tex){
    if(/[\n\r]/.test(tex)||tex.length>512)return;
    let s=tex.trim().replace(/\\(?:text|mathrm)\{([a-zA-Z /·.^0-9-]+)\}/g,' $1')
      .replace(/\\[,; ]/g,' ').replace(/\\%/g,'%')
      .replace(/\^\s*\{?\\(?:circ|degree)\b\}?/g,'°')
      .replace(/\\([A-Za-z]+)/g,(raw,key)=>Object.hasOwn(symbols,key)?symbols[key]:raw)
      .replace(/\\sqrt\{([^{}]+)\}/g,'√($1)')
      .replace(/\\[td]?frac\{([^{}]+)\}\{([^{}]+)\}/g,(_,a,b)=>{
        const group=t=>/^(?:\d+(?:\.\d+)?|[A-Za-z])$/.test(t)?t:'('+t+')';
        const fraction=group(a)+'/'+group(b);
        return /^\\[td]?frac\{[^{}]+\}\{[^{}]+\}$/.test(tex)?fraction:'('+fraction+')';
      })
      .replace(/\^(?:\{([-+]?\d+)\}|([-+]?\d+))(?![\d.])/g,(_,a,b)=>script(a||b,supers))
      .replace(/_(?:\{([aehijklmnoprstuvx0-9+-]+)\}|([aehijklmnoprstuvx0-9])(?!\w))/g,(_,a,b)=>script(a||b,subs));
    if(/[\\{}^_]/.test(s))return;
    return s.replace(/[ \t]+/g,' ').trim();
  }
  function compose(text){
    if(!/[\\^$]|sqrt\(|[α-ωΑ-Ω]_/.test(text)||text.length>64000||literalPrompt(text))return text;
    let out='',pos=0;
    for(const m of formulas(text,true)){
      const raw=text.slice(m.start,m.end);
      // A partial delimiter, quoted source, program or currency stays editable.
      const prior=text.slice(0,m.start);
      if(/(?:\\\(|\\\[)\s*(?:(?!\\[)\]])[^\n])*$/.test(prior.slice(-2048)) ||
         /(?:^|\n)[^\n]*\x60[^\x60\n]*$/.test(prior) && (prior.split('\x60').length%2===0))continue;
      if(raw.startsWith('$')&&(!/[\\^_=]/.test(raw)||/^\$\d/.test(raw)))continue;
      if(/\b(?:latex|verbatim|source code|regex|xor)\b/i.test(prior.split('\n').at(-1)))continue;
      if(!/^(?:\\[([]|\$)/.test(raw)&&
        (!/^(?:\\|[α-ωΑ-Ω]_|sqrt\()/.test(raw)&&!raw.includes('^')||
          /\b(?:const|let|var|return|code)\b/i.test(prior.split('\n').at(-1))))continue;
      const value=compact(m.tex);
      if(!value||value===raw)continue;
      out+=text.slice(pos,m.start)+value;
      pos=m.end;
    }
    return out+text.slice(pos);
  }
  function bindComposer(field,enabled=()=>true){
    if(!field||field.dataset.mathInput)return;
    field.dataset.mathInput='true';
    let editing=false;
    function insert(event,chunk,paste){
      if(editing||event.defaultPrevented||event.isComposing||!event.cancelable||!chunk)return;
      const {selectionStart:start,selectionEnd:end,value}=field;
      if(start==null||value.length+chunk.length>64000||document.activeElement!==field||!enabled(field,chunk))return;
      const before=value.slice(0,start),after=value.slice(end);
      const candidate=before+chunk;
      // Do not rewrite old prompts, programmatic drafts or text beyond the caret.
      if(!paste&&/^\d/.test(after))return;
      // Delay the ambiguous first digit of x^1/2. Continue a multi-digit
      // exponent without leaving a baseline digit after a superscript.
      if(!paste&&/\^1$/.test(candidate))return;
      const number=!paste&&/^[0-9]$/.test(chunk);
      const decimal=number&&before.match(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)\.$/);
      const exponent=number&&/[⁰¹²³⁴⁵⁶⁷⁸⁹]$/.test(before);
      if(!paste&&!exponent&&!decimal&&(!/[)\]}\d$\s=]$/.test(chunk)||!/[\\^$]|sqrt\(|[α-ωΑ-Ω]_/.test(candidate.slice(-2048))))return;
      let formatted;
      if(decimal)formatted=before.slice(0,decimal.index)+'^'+Array.from(decimal[1],c=>supers.indexOf(c)).join('')+'.'+chunk;
      else formatted=exponent?before+script(chunk,supers):compose(candidate);
      if(formatted===candidate||field.maxLength>=0&&formatted.length+after.length>field.maxLength)return;
      let same=0;
      while(same<start&&formatted[same]===before[same])same++;
      if(paste&&same<start || !paste&&start-same>2048)return;
      if(!document.queryCommandSupported?.('insertText'))return;
      editing=true;
      try{
        field.setSelectionRange(same,end);
        if(document.execCommand('insertText',false,formatted.slice(same)))event.preventDefault();
        else field.setSelectionRange(start,end);
      }finally{editing=false;}
    }
    field.addEventListener('beforeinput',event=>{
      if(event.inputType==='insertText')insert(event,event.data,false);
    });
    field.addEventListener('paste',event=>{
      if(!event.clipboardData?.files.length)insert(event,event.clipboardData?.getData('text/plain'),true);
    });
  }
  // Narrate the takeaway on a live call. Preserve the data for an
  // explicit read-aloud request, accessibility labels and table-only replies.
  function spokenTables(text,live){
    const rows=text.split(/\r?\n/),sections=[];
    let hasTable=false;
    for(let i=0;i<rows.length;){
      const code=format.fenced(rows,i);
      if(code){
        sections.push(rows.slice(i,code.end+1).join('\n'));
        i=code.end+1;
        continue;
      }
      const table=format.readTable(rows,i);
      if(!table){sections.push(rows[i++]);continue;}
      hasTable=true;
      sections.push(table);
      i=table.end;
    }
    if(!hasTable)return text;
    const summary=live && sections.filter(s=>typeof s==='string' && s.trim() && !/^\s*(?:#|\x60{3}|~~~|\*\*.+\*\*\s*$)/.test(s)).join(' ');
    return sections.map(part=>{
      if(typeof part==='string')return part;
      // A brief introduction can omit the actual answer. Speak a result
      // row when its amounts were only given in the table.
      const rows=summary?part.rows.filter(row=>format.summaryRow(row) &&
        row.slice(1).some(value=>/\d/.test(value) && !summary.includes(value))):part.rows;
      return rows.map(row=>row.map((cell,i)=>i===0 && format.summaryRow(row)?cell:part.header[i]+' '+cell).join(', ')+'.').join('\n');
    }).join('\n').trim();
  }
  function speech(text,{live=false}={}){
    if(format.literal(text))return text;
    text=answerText(text);
    if(text.includes('|'))text=spokenTables(text,live);
    let out='',pos=0;
    for(const m of formulas(text,false,Infinity)){
      out+=text.slice(pos,m.start)+readable(m.tex,true);
      pos=m.end;
    }
    return format.withoutEmphasis(out+text.slice(pos));
  }

  // Keep rendering local. Never evaluate links, macro definitions, styling,
  // external packages or arbitrary dimensions from an assistant response.
  const forbidden=/\\(?:href|url|class|cssId|style|html\w*|require|includegraphics|def|gdef|edef|let|new\w+|renew\w+|providecommand|unicode|color\w*|bbox|rule|raise|lower|hskip|kern|hspace|vspace|tag|label|ref|eqref|verb)\b/i;
  const cache=new Map();
  async function typeset(tex,block){
    if(forbidden.test(tex)||tex.length>2048||typeof loadEquationRenderer!=='function')return;
    await loadEquationRenderer();
    const result=await MathJax.tex2svgPromise(tex,{display:block});
    const svg=result.querySelector('svg');
    if(!svg || result.querySelector('[data-mml-node="merror"],[data-mjx-error], [fill="red"]'))return;
    for(const el of [svg,...svg.querySelectorAll('*')]){
      if(!/^(svg|g|path|rect|text|line|polygon|polyline|circle|ellipse|tspan|title)$/.test(el.localName))return;
      for(const attr of el.attributes){
        if(/^on|href/i.test(attr.name)||/url\s*\(/i.test(attr.value))return;
      }
    }
    // The surrounding Inter font and MathJax's SVG use different x-heights.
    const em=n=>(parseFloat(n)*.463||0).toFixed(4)+'em';
    // The room also styles every SVG as a 21px toolbar icon.
    for(const key of ['width','height'])svg.style[key]=em(svg.getAttribute(key));
    svg.style.verticalAlign=em(svg.style.verticalAlign);
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    return svg;
  }
  // Split a long MathJax row only at top-level operators. Reuse the
  // typesetter's coordinates, so the pieces line up exactly on wide screens
  // and can wrap on narrow ones without shrinking fractions or exponents.
  function wrapEquation(svg){
    const width=parseFloat(svg.style.width);
    const group=svg.firstElementChild,math=group?.firstElementChild;
    const box=svg.viewBox.baseVal;
    if(width<=10 || !box.width || math?.dataset.mmlNode!=='math' ||
      svg.childElementCount!==1 || group.childElementCount!==1)return;
    const nodes=[...math.children],breaks=[{index:0,x:box.x}];
    let depth=0;
    for(const [index,el] of nodes.entries()){
      if(el.dataset.mmlNode!=='mo')continue;
      const code=el.querySelector('path')?.dataset.c;
      if(!code)continue;
      const symbol=String.fromCharCode(parseInt(code,16));
      if('([{'.includes(symbol))depth++;
      if(')]}'.includes(symbol))depth--;
      if(depth || !index || !'=≈≡+−'.includes(symbol))continue;
      const x=el.transform?.baseVal[0]?.matrix.e;
      if(!x||x<=breaks.at(-1).x||x>=box.x+box.width)return;
      breaks.push({index,x});
    }
    // Complex expressions keep the original scrollable SVG.
    if(depth||breaks.length<2)return;
    // Bound the number of SVG clones on unusually long rows. Keep groups
    // of full terms together rather than reverting whole sums to scrolling.
    const stride=Math.ceil(breaks.length/64);
    const chunks=breaks.filter((_,i)=>i%stride===0);
    chunks.push({index:nodes.length,x:box.x+box.width});
    return chunks.slice(0,-1).map(({index,x},i)=>{
      const end=chunks[i+1],w=end.x-x;
      const part=svg.cloneNode(false),g=group.cloneNode(false),row=math.cloneNode(false);
      row.append(...nodes.slice(index,end.index));
      g.append(row);
      part.append(g);
      part.setAttribute('viewBox',[x,box.y,w,box.height].join(' '));
      part.style.width=width*w/box.width+'em';
      return part;
    });
  }
  // Keep the initial render bounded even for large saved conversations.
  // Every formula starts with a readable fallback. Schedule the rest in
  // small batches and drop work for responses superseded while streaming.
  const pending=[];
  let scheduled=false;
  async function paint(){
    try{
      const batch=[];
      while(batch.length<24 && pending.length){
        const item=pending.pop();
        if(item.span.isConnected)batch.push(item);
      }
      const results=await Promise.all(batch.map(({span,m})=>{
        // Use full-size digits for a standalone fraction in the result line.
        if(!m.block && /^\\frac\{-?\d+\}\{\d+\}$/.test(m.tex) && span.closest('.scout-math-result'))
          return drawing({...m,tex:m.tex.replace('\\frac','\\dfrac')});
        return drawing(m);
      }));
      // Read each scroll position once before changing any DOM in this batch.
      const logs=new Set(batch.map(item=>item.span.closest('#assistant-thread,#messages,.voice-panel')));
      const follow=[...logs].filter(log=>log && log.scrollHeight-log.clientHeight-log.scrollTop<12);
      for(const [i,{span,plain}] of batch.entries()){
        if(results[i]&&span.isConnected)draw(span,plain,results[i]);
      }
      for(const log of follow)log.scrollTop=log.scrollHeight;
    }finally{
      if(pending.length)setTimeout(paint,0);
      else scheduled=false;
    }
  }
  function node(m){
    const span=document.createElement('span');
    span.className='scout-math'+(m.block?' scout-equation':'');
    span.setAttribute('role','math');
    span.setAttribute('aria-label',readable(m.tex,true));
    const plain=readable(m.tex,false)||m.tex;
    span.textContent=plain;
    pending.push({span,m,plain});
    if(!scheduled){scheduled=true;queueMicrotask(paint);}
    return span;
  }
  function drawing(m){
    const key=Number(m.block)+m.tex;
    if(!cache.has(key)){
      if(cache.size>=192)cache.delete(cache.keys().next().value);
      cache.set(key,typeset(m.tex,m.block).catch(()=>{cache.delete(key);}));
    }
    return cache.get(key);
  }
  function draw(span,plain,svg){
    const copy=svg.cloneNode(true);
    const parts=wrapEquation(copy);
    if(parts)span.classList.add('scout-wrap');
    else if(parseFloat(copy.style.width)>14)span.classList.add('scout-wide');
    // Keep a selectable text representation and a usable plain-text copy.
    const alt=document.createElement('span');
    alt.className='scout-math-copy';
    alt.textContent=plain;
    span.replaceChildren(alt,...(parts||[copy]));
  }
  function simple(host,text){
    format.inline(host,text);
  }
  // Preserve a whole formula as one logical Markdown line. A continuation
  // such as "+ \frac{...}" is not a new list item. Keep offsets lossless.
  function lines(text){
    if(!text.includes('\n')||!/(?:\\[[(]|\$\$)/.test(text))return text.split('\n');
    const result=[];
    const ranges=formulas(text,false,Infinity);
    let start=0,i=0;
    for(let end=text.indexOf('\n');end!==-1;end=text.indexOf('\n',end+1)){
      while(i<ranges.length&&ranges[i].end<=end)i++;
      if(i<ranges.length&&ranges[i].start<=end)continue;
      result.push(text.slice(start,end));
      start=end+1;
    }
    result.push(text.slice(start));
    return result;
  }

  // Treat a standalone Markdown rule between answer sections as one
  // paragraph break. Keep prompts, fenced examples and math source intact.
  const divider=/^ {0,3}-{3,}[ \t]*\r?$/;
  function answerLines(text){
    const rows=lines(text);
    if(!text.includes('---') || !rows.some(row=>divider.test(row)))return rows;
    const out=[];
    for(let i=0;i<rows.length;){
      const code=format.fenced(rows,i);
      if(code){
        while(i<=code.end && i<rows.length)out.push(rows[i++]);
      }else if(divider.test(rows[i])){
        while(out.length && !out.at(-1).trim())out.pop();
        i++;
        while(i<rows.length && !rows[i].trim())i++;
        if(out.length && i<rows.length)out.push('');
      }else out.push(rows[i++]);
    }
    return out.length?out:rows;
  }
  function answerText(text){
    return text.includes('---')?answerLines(text).join('\n'):text;
  }
  function formatted(host,rows,write=simple,readOnly=false){
    const render=(el,source)=>{
      if(!append(el,source,write))write(el,source);
    };
    if(format.steps(host,rows,render))return true;
    if(readOnly)format.blocks(host,rows,render);
    return false;
  }
  function append(host,text,write=simple){
    const items=formulas(text,false,Infinity);
    if(!items.length)return false;
    // Protect subscripts and multiplication signs before Markdown parsing.
    let id=0,marker='\uE0000:';
    while(text.includes(marker))marker='\uE000'+(++id)+':';
    let masked='',pos=0;
    for(const [i,m] of items.entries()){
      let before=text.slice(pos,m.start);
      if(m.block)before=before.trimEnd();
      masked+=before+marker+i+';';
      pos=m.end;
      if(m.block){
        // Keep end punctuation with its equation, never on an empty line.
        const stop=text.slice(pos).match(/^[ \t]*([.,;:])(?=\s|$)/);
        if(stop){m.tex+=stop[1];pos+=stop[0].length;}
        pos+=text.slice(pos).match(/^\s*/)[0].length;
      }
    }
    const fragment=document.createDocumentFragment();
    write(fragment,masked+text.slice(pos));
    const walker=document.createTreeWalker(fragment,NodeFilter.SHOW_TEXT);
    const nodes=[];
    while(walker.nextNode())nodes.push(walker.currentNode);
    for(const part of nodes){
      if(part.parentElement?.closest('pre,code,a'))continue;
      const pieces=part.data.split(new RegExp(marker+'(\\d+);|(?:\\r?\\n[ \\t]*){2,}'));
      if(pieces.length===1)continue;
      // On narrow screens the separator after a calculation label becomes
      // a line break, keeping the equation and its units on the same row.
      const labeled=pieces.length===3 && pieces[0].trim()==='·' &&
        part.previousSibling?.nodeName==='STRONG' && host.matches?.('li,.scout-item-body') &&
        items[pieces[1]]?.tex.includes('=');
      part.replaceWith(...pieces.map((v,i)=>{
        if(i===0 && labeled){
          const dot=document.createElement('span');
          dot.className='scout-calculation-separator';
          dot.textContent=v;
          return dot;
        }
        if(!(i%2))return v;
        if(v!==undefined){
          const m=items[+v];
          if(m.block && !/\\begin\b/.test(m.tex)){
            const rows=m.tex.split(/,?\s*\\q?quad\b\s*/);
            if(rows.length>1&&rows.length<=6&&rows.every(row=>row.includes('=')&&
              row.split('{').length===row.split('}').length)){
              const group=document.createDocumentFragment();
              for(const tex of rows)group.append(node({...m,tex}));
              return group;
            }
          }
          // A browser can break between an inline SVG and the punctuation
          // that follows it. Keep both together without changing copy text.
          const stop=!m.block && pieces[i+1]?.match(/^[.,;:!?](?=\s|$)/);
          if(stop){
            const group=document.createElement('span');
            group.className='scout-inline-stop';
            group.append(node(m),stop[0]);
            pieces[i+1]=pieces[i+1].slice(1);
            return group;
          }
          return node(m);
        }
        const gap=document.createElement('span');
        gap.className='scout-paragraph-break';
        gap.textContent='\n\n';
        return gap;
      }));
    }
    // :last-child would ignore the sentence following an equation.
    for(const block of fragment.querySelectorAll('.scout-equation')){
      if(!block.previousSibling?.textContent?.trim()&&!block.previousElementSibling)block.classList.add('scout-leading');
      if(!block.nextSibling?.textContent?.trim()&&!block.nextElementSibling)block.classList.add('scout-trailing');
    }
    host.classList.add('scout-math-reply');
    host.append(fragment);
    return true;
  }
  // Keep the submitted and copied text intact. Typed instructions are
  // never turned into active links or executable code.
  function prompt(host,text){
    host.dir='auto';
    if(literalPrompt(text)){
      host.textContent=text;
      return;
    }
    const render=(el,value)=>{
      if(!append(el,value,simple))simple(el,value);
    };
    if(/^[ \t]*(?:#{1,6}\s|\x60{3}|~{3}|>\s|[-*+•]\s|\d+[.)]\s)/m.test(text)||/\|.+\r?\n\s*\|?\s*:?-+/.test(text)){
      format.blocks(host,lines(text),render,value=>value);
    }else render(host,text);
  }
  function show(host,text,write=simple,options={}){
    host.replaceChildren();
    host.classList.remove('scout-math-reply');
    host.dir='auto';
    if(options.literal||format.literal(text)||options.prompt&&format.exact(options.prompt)||
      options.streaming&&rawData(text))host.textContent=text;
    else {
      const visible=options.streaming?preview(text):text;
      formatted(host,answerLines(format.calculation(visible,options.prompt)),write,true);
      if(!options.streaming && host.classList.contains('scout-math-reply'))resultLead(host);
    }
  }
  function preview(text){
    // Keep a half-streamed expression off screen until the closing delimiter
    // arrives. Never truncate the saved, final reply.
    if(!/\\[[(]|\$\$/.test(text))return text;
    let pending=-1,close='';
    const protectedSpans=text.matchAll(shields);
    let shield=protectedSpans.next().value;
    for(const m of text.matchAll(/(?<!\\)(?:\\[()[\]]|\$\$)/g)){
      while(shield&&m.index>=shield.index+shield[0].length)shield=protectedSpans.next().value;
      if(shield&&m.index>=shield.index)continue;
      if(pending>=0){
        if(m[0]===close)pending=-1;
      }else if(m[0]==='$$'||/[([]/.test(m[0])){
        pending=m.index;
        close=m[0]==='$$'?'$$':m[0]==='\\['?'\\]':'\\)';
      }
    }
    return pending<0?text:text.slice(0,pending)+'…';
  }
  function resultLead(host){
    const gaps=host.querySelectorAll(':scope > .scout-paragraph-break');
    if(!gaps.length)return;
    // Keep all opening result paragraphs, including separate units and
    // qualifications, up to the start of the worked solution.
    const work=host.querySelector(':scope > :is(.scout-solution,.scout-equation)');
    let gap=gaps[0];
    if(work)for(const candidate of gaps){
      if(!(candidate.compareDocumentPosition(work)&Node.DOCUMENT_POSITION_FOLLOWING))break;
      gap=candidate;
    }
    if(!gap.previousSibling)return;
    // A short opening result belongs to the answer even when work is hidden.
    // Leave lists, standalone display math, headings and long introductions alone.
    if(host.querySelector(':scope > .scout-math-result') || !host.querySelector('.scout-equation'))return gap;
    const nodes=[];
    for(let n=host.firstChild;n!==gap;n=n.nextSibling)nodes.push(n);
    if(nodes.some(n=>n.nodeType===1 && !n.matches('.scout-math:not(.scout-equation),.scout-inline-stop,b,strong,em,i,br,.scout-paragraph-break')) ||
       nodes.reduce((sum,n)=>sum+n.textContent.length,0)>320 ||
       !nodes.some(n=>n.nodeType===1 && n.matches('b,strong,.scout-math,.scout-inline-stop')))return gap;
    const lead=document.createElement('span');
    lead.className='scout-math-result';
    lead.append(...nodes);
    const first=lead.firstChild;
    if(first.nodeType===3 && /^(?:The )?[\p{L} ]{2,32} (?:is|are)\s+$/u.test(first.data) &&
       !lead.querySelector('b,strong') && first.nextSibling?.matches?.('.scout-math,.scout-inline-stop')){
      const label=document.createElement('strong');
      label.textContent=first.data.trimEnd();
      first.replaceWith(label,first.data.slice(label.textContent.length));
    }
    gap.before(lead);
    return gap;
  }
  function work(host,controls,compact=false){
    const gap=resultLead(host);
    if(!gap)return;
    // A paragraph break alone is not evidence of an answer. Leave an
    // introduction, a later conclusion or a conditional case fully visible.
    if(!compact){
      const lead=host.querySelector(':scope > .scout-math-result');
      if(!lead || lead.nextSibling!==gap)return;
      const label=lead.textContent.trim();
      if(!/^(?:the .{1,60} (?:is|are)|answer\b|result\b)/i.test(label) &&
         !lead.querySelector('strong,b'))return;
      let rest='';
      for(let node=gap.nextSibling;node;node=node.nextSibling)rest+=node.textContent;
      if(!rest.trim() || /\b(?:unless|except|otherwise|provided that|only (?:if|when|for)|if|assuming|however|caveat|restriction|undefined|no solutions?|final answer|in contrast|case \d+|part [a-z0-9]\b)\b/i.test(rest) ||
         /\bthe [\w ]{1,44} (?:is|are)\s*[-+]?[\d.(]/i.test(rest) ||
         [...host.querySelectorAll('strong,b')].some(el=>!lead.contains(el)&&!el.closest('.scout-step-title')))return;
    }
    const detail=document.createElement('span');
    const button=document.createElement('button');
    button.type='button';
    button.className='scout-work-toggle';
    while(gap.nextSibling)detail.append(gap.nextSibling);
    gap.after(detail);
    function expand(open){
      detail.hidden=gap.hidden=!open;
      button.setAttribute('aria-expanded',String(open));
      button.textContent=open?(compact?'Hide work':'Answer only'):'Show work';
    }
    expand(!compact);
    button.onclick=()=>expand(detail.hidden);
    if(compact)gap.before(button);
    else controls.append(button);
  }
  return {append,show,prompt,lines,answerLines,answerText,formatted,speech,work,formulas,preview,compose,bindComposer};
})();
if(typeof module!=='undefined')module.exports=scoutMath;
