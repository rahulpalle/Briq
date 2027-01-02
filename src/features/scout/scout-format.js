// Screen layout only. The original answer remains the source for storage,
// copying, citations and actions. Never interpret answer text as HTML.
const scoutFormat=(()=>{
  const sentences=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'sentence'}):null;
  const bullet=/^\s*([-+*•]|\d{1,5}[.)])\s+(\S.*)$/s;
  const heading=/^\s*#{1,6}\s+(.+)/;
  const fence=/^[ \t]*(\x60{3,}|~{3,})/;
  // Literal output must never acquire headings, links, emphasis or math.
  function literal(text){
    if(!/^\s*[\[{]/.test(text))return false;
    try {JSON.parse(text);return true;}catch{return false;}
  }
  function exact(prompt){
    // Limit plain rendering to output instructions. An explanation of
    // "plain text" or a sentence quoting "JSON only" is still rich prose.
    const declaration=/^(?:no (?:formatting|markdown)|plain text|(?:valid )?(?:text|json|csv|tsv|xml|yaml|markdown) only)(?:\s*$|\s*[:.!?,])/i;
    const action=/^(?:only\s+)?(?:output|use|return|give me|send|respond|reply|answer|print|repeat|copy|preserve|keep)\s+/i;
    const target=/^(?:(?:this|it|the (?:answer|result|output|text))\s+)?(?:(?:in|as|with)\s+)?/i;
    return String(prompt||'').split(/(?:\r?\n|[.!?,:]\s+)/).some(part=>{
      const line=part.trim().replace(/^please\s+/i,'');
      if(declaration.test(line))return true;
      if(!action.test(line))return false;
      const value=line.replace(action,'').replace(target,'');
      return /^(?:verbatim|as[- ]is|(?:the )?exact (?:format|wording)|(?:only\s+)?(?:raw |plain |valid )?(?:json|csv|tsv|xml|yaml)|(?:raw |only )markdown|(?:raw |plain |only )text)\b/i.test(value);
    });
  }
  // Stop at the next matching marker even if it cannot close the span. This
  // keeps unfinished Markdown from rescanning the tail on each keystroke.
  // Allow bold within unspaced CJK text, but leave 2**3**4 and IDs intact.
  const inlineTokens=new RegExp([
    /\\(?<escape>[*_\x60~])/.source,
    /(?<!\x60)(?<ticks>\x60{1,2})(?!\x60)(?<code>[^\n]+?)(?<!\x60)\k<ticks>(?!\x60)/.source,
    /(?:(?<![\p{L}\p{N}*_~])|(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])(?=\*\*))/u.source+
      /(?<mark>\*{1,3}|_{1,3}|~~)(?![*_~\s])(?<body>(?:(?!\k<mark>)[^\n])+)(?<![\s\\])\k<mark>/.source+
      /(?:(?![\p{L}\p{N}*_~])|(?<=\*\*)(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]))/u.source,
    /(?<!!)\[(?<label>[^\[\]\n]+)\]\((?<href>https?:\/\/(?:[^\s()]|\([^()\s]*\))+)\)/.source
  ].join('|'),'gu');
  function withoutEmphasis(text,depth=0){
    if(depth>=4||!/[*_~]/.test(text))return text;
    return text.replace(inlineTokens,(token,...values)=>{
      const {body}=values.at(-1);
      return body?withoutEmphasis(body,depth+1):token;
    });
  }
  // Never create nested links inside the meeting's copy buttons.
  function inline(host,text,links=false,depth=0){
    if(depth>=4){host.append(text);return;}
    let offset=0;
    for(const match of text.matchAll(inlineTokens)){
      host.append(text.slice(offset,match.index));
      const {escape,code,mark,body,label,href}=match.groups;
      if(escape)host.append(escape);
      else if(code){
        const el=document.createElement('code');
        el.textContent=/^ .* $/.test(code)&&code.trim()?code.slice(1,-1):code;
        host.append(el);
      }else if(href){
        try{
          const url=new URL(href);
          if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();
          if(links){
            const link=document.createElement('a');
            link.href=url.href;link.rel='noopener noreferrer';link.target='_blank';
            inline(link,label,false,depth+1);
            host.append(link);
          }else{
            inline(host,label,false,depth+1);
            host.append(' ('+href+')');
          }
        }catch{host.append(match[0]);}
      }else{
        const el=document.createElement(mark==='~~'?'del':mark.length===1?'em':'strong');
        const inner=mark.length===3?document.createElement('em'):el;
        inline(inner,body,links,depth+1);
        if(inner!==el)el.append(inner);
        host.append(el);
      }
      offset=match.index+match[0].length;
    }
    host.append(text.slice(offset));
  }
  function fenced(rows,i){
    const open=rows[i].match(/^[ \t]*(\x60{3,}|~{3,})[ \t]*([^\x60]*)$/);
    if(!open)return;
    let end=i+1;
    for(;end<rows.length;end++){
      const close=rows[end].trim();
      if(close.startsWith(open[1])&&close.split(open[1][0]).join('')==='')break;
    }
    return {end,language:open[2].trim(),source:rows.slice(i+1,end).join('\n')};
  }

  function split(line){
    // Pipes in inline code, absolute values and link destinations are data.
    // Only unescape literal pipes outside these spans.
    const row=line.trim().replace(/^\||(?<!\\)\|$/g,'');
    const tokens=/(\x60{1,2})(?!\x60).+?(?<!\x60)\1(?!\x60)|\\\(.+?\\\)|\\\[.+?\\\]|(?<!\\)\$(?!\d[\d.,]*\s*\|)[^\s$][^$]*?(?<!\s)\$(?!\w)|\]\(https?:\/\/[^\s)]+\)|\\\||\|/g;
    const cells=[];
    let start=0,cell='';
    for(const m of row.matchAll(tokens)){
      cell+=row.slice(start,m.index);
      if(m[0]==='|'){cells.push(cell);cell='';}
      else cell+=m[0]==='\\|'?'|':m[0];
      start=m.index+m[0].length;
    }
    cells.push(cell+row.slice(start));
    return cells.map(v=>v.trim().replace(/^\*\*([^*]+)\*\*$/,'$1'));
  }
  // Only parse known blocks. All model-supplied content is text, including
  // fenced HTML. Malformed and oversized tables stay readable as text.
  function readTable(lines,i,kind){
    if(!lines[i]?.includes('|') || !/^\s*\|?\s*:?-+/.test(lines[i+1] || ''))return;
    const header=split(lines[i]),rules=split(lines[i+1]);
    if(header.length<2 || header.length>30 || header.length!==rules.length || !rules.every(v=>/^:?-+:?$/.test(v)))return;
    const data=[];
    let end=i+2;
    while(end<lines.length && lines[end].includes('|')){
      const row=split(lines[end]);
      if(row.length!==header.length)break;
      data.push(row);end++;
      if(data.length>300)return;
    }
    if(data.length)return {end,header,rows:data,kind};
  }
  // Share column alignment between interactive results and read-only
  // transcripts. The first column generally identifies the alternative.
  function numericColumns(header,rows){
    const amount=/^[+−-]?[$€£¥]?[\d,]+(?:\.\d+)?(?:%|×|x|\s?(?:ms|[kmgt]?b|kg|km|hrs?|min|days?|seats?|users?))?$/i;
    const empty=/^(?:[—–-]|n\/a|unknown|unlimited|not (?:provided|available))?$/i;
    return header.map((_,i)=>i>0 && rows.some(row=>amount.test(row[i])) &&
      rows.every(row=>amount.test(row[i])||empty.test(row[i])));
  }
  function summaryRow(row){
    return /^(?:(?:grand )?total|(?:net |annual |monthly )?savings|difference)$/i.test(row[0]) &&
      row.slice(1).some(value=>/\d/.test(value));
  }
  // Prefer the author's paragraph breaks. Only reflow long, otherwise
  // unbroken prose at complete sentences outside code, links and formulas.
  function prose(text){
    if(!sentences||text.length<480||/^\s*(?:[\[{<]|\x60{3}|~~~)|^\s*\x60{3}/m.test(text))return text;
    return text.replace(/[^\r\n]{480,}/gu,line=>{
      if(/^(?:\t| {4})|[|<>]|^\s*(?:[-+*•]\s|\d+[.)]\s|#{1,6}\s)/.test(line))return line;
      const protectedText=/\x60[^\x60]*\x60|\*\*.*?\*\*|!?\[[^\[\]]*\]\([^)]*\)|https?:\/\/\S+|\\\(.+?\\\)|\\\[.+?\\\]|\$\$.*?\$\$|\$[^\s$][^$]*?\$(?!\w)/g;
      const masked=line.replace(protectedText,s=>'x'.repeat(s.length));
      let start=0,out='';
      for(const {index,segment} of sentences.segment(masked)){
        const end=index+segment.length;
        if(end-start<260 || line.length-end<90 || /(?:\b(?:Mr|Ms|Mrs|Dr|Prof|Sr|Jr|Fig|vs|e\.g|i\.e)|\b[A-Z])\.\s*$/i.test(segment))continue;
        if(!/[.!?。！？]["'”’)]*\s*$/u.test(segment))continue;
        out+=line.slice(start,end).trimEnd()+'\n\n';
        start=end;
      }
      return out+line.slice(start);
    });
  }

  // Reflow legacy lookups that packed several figures into the opening
  // paragraph. Leave structured answers, quoted material and formulas alone.
  function lookup(text){
    if(!sentences||text.length>6000||/[\x60\\<>\[\]|]|https?:\/\/|^\s*(?:["“#{]|[-+*•]\s|\d+[.)]\s)/m.test(text))return text;
    const [first,...rest]=text.split(/\r?\n\s*\r?\n/);
    if(first.length>900||first.includes('\n')||!/\d/.test(first))return text;
    const parts=Array.from(sentences.segment(first),s=>s.segment.trim());
    let lead=parts.shift();
    if(!lead||!/\d/.test(lead)||/\b(?:not|no|never|could|might|if|would|unless)\b|n['’]t\b/i.test(lead))return text;
    const facts=[];
    // Keep the date with the headline. Only move self-contained figures,
    // including their units and qualifiers, never infer a missing value.
    const price=lead.match(/^(.* at (?:its |the )?[^.*\n]{1,46}close) of \*\*([$€£¥][\d,.]+) per share\*\*\.$/i);
    if(price){
      lead=price[1]+'.';
      facts.push('Closing share price · '+price[2]);
    }
    const pair=lead.match(/^(.+\*\*[^*]+\*\*) and (?:an? )?((?:estimated |projected |reported )?)\*\*([$€£¥][\d,.]+(?: (?:thousand|million|billion|trillion))?) ([a-z][a-z -]{1,36})\*\*( at (?:its |the )?[^.*]{1,46}close)?\.$/);
    if(pair){
      const label=pair[2]+pair[4];
      facts.push(label[0].toUpperCase()+label.slice(1)+' · '+pair[3]);
      lead=pair[1]+(pair[5]||'')+'.';
    }
    while(parts.length && facts.length<5){
      const line=parts[0];
      if(line.length>140 || !/[€£¥$]\d|\d[%×]|\*\*\d/.test(line) ||
          /^(?:but|if|except|however|assuming|unless|using|including|excluding|note)\b/i.test(line))break;
      const fact=parts.shift().replace(/\*\*([^*]+)\*\*/g,'$1');
      const ratio=fact.match(/^That[’']s (about |roughly |approximately )?([\d.]+×) (trailing [\d-]+month (?:revenue|sales|earnings))( through .+)?\.$/i);
      if(ratio){
        const label=ratio[3];
        facts.push(label[0].toUpperCase()+label.slice(1)+' multiple · '+(ratio[1]||'')+ratio[2]+(ratio[4]||''));
      }else facts.push(fact);
    }
    if(facts.length<2)return text;
    // A short currency note belongs with the caveats, not in a paragraph
    // of its own between the figures and their explanation.
    const units=parts.length===1 && /^All (?:figures|amounts) are in [A-Z]{3}\.$/.test(parts[0])?parts.pop():'';
    if(rest.length===1 && rest[0].length>180 && !rest[0].includes('\n')){
      const notes=Array.from(sentences.segment(rest[0]),s=>s.segment.trim());
      if(notes.length===2 && notes.every(s=>s.length>=50))rest.splice(0,1,...notes);
    }
    const context=[parts.join(' '),...rest].filter(Boolean).join('\n\n');
    return [lead,facts.map(s=>'- '+s).join('\n'),[context,units].filter(Boolean).join(' ')].filter(Boolean).join('\n\n');
  }

  // Accept only supporting rows that already have a label and a calculation.
  // Never guess a label, recompute numbers, or move a qualification.
  const operation=/\\(?:times|div|cdot|frac)\b|[×÷+−]|(?<=\d)\s*[-*/]\s*(?=[$€£¥]?\d)/;
  // Only emphasize a result already present verbatim and unambiguously in
  // the lead. Never select a number by position or infer a missing unit.
  function resultEmphasis(lead,last){
    if(!last.includes('=') || /[*_\\]/.test(lead))return lead;
    const value=last.split('=').at(-1).replace(/\\\)/g,'').replace(/\\([$%])/g,'$1')
      .replace(/\{,\}/g,',').trim().replace(/[.!]$/,'');
    if(!/^[$€£¥]?[+−-]?\d[\d,.]*%?(?: [\p{L}/]+){0,3}$/u.test(value))return lead;
    const i=lead.indexOf(value),end=i+value.length;
    if(i<0 || lead.lastIndexOf(value)!==i || /[\p{L}\d.,$€£¥\-−+]$/u.test(lead.slice(0,i)) ||
        /^[\p{L}\d%/]|^[.,]\d/u.test(lead.slice(end)))return lead;
    return lead.slice(0,i)+'**'+value+'**'+lead.slice(end);
  }
  function calculationRow(row){
    const field=row.replace(/^(?:[-+*•]|\d+[.)])\s+/,'')
      .replace(/^\*\*([^*\n]+):\*\*/, '**$1**:')
      .replace(/^(\*\*[^*\n]+\*\*)\s+(?=\\(?:\(|\[)|\$\$)/,'$1 · ')
      .match(/^(?:\*\*([^*\n]{1,64})\*\*|([\p{L}][\p{L}\p{N} /'’()-]{0,63}?))\s*([·:–—]|\s[-=]\s)\s*(.+)$/u);
    if(!field)return;
    const value=field[4],label=(field[1]||field[2]).trim();
    // Some word problems list given quantities alongside the operations.
    // An algebraic definition such as x = 5 must keep its equals sign.
    if(field[3].trim()==='=' && label.length<3)return;
    if(!value.includes('=')){
      if(/^[$€£¥]?\d[\d,.]*%?(?: [\p{L}/]+){0,3}$/u.test(value))return '- **'+label+'** · '+value;
      return;
    }
    if(!operation.test(value))return;
    // Compact equivalent display delimiters, keeping units outside the math.
    const math=value.match(/^(?:\\\[(.+?)\\\]|\$\$(.+?)\$\$|\\\((.+?)\\\))([^\\$]*)$/);
    // Keep an operand's unit upright, including compound rates like km/h.
    const plain=!math && value.match(/^([($€£¥\d+−-][\d.,%$€£¥() ×÷+\-−*/\p{L}]*=\s*[$€£¥+−-]?[\d,.]*\d%?)(\s+[^=]*|[.!]?)$/u);
    if(!label||(!math&&!plain))return;
    let expression=math?(math[1]||math[2]||math[3]).trim():plain[1];
    if(plain){
      const unit=/(?<=\d) +(\p{L}+(?:\/\p{L}+)?)(?=\s|[)\-+×÷−=])/gu;
      if(/\p{L}/u.test(expression.replace(unit,'')))return;
      expression=expression.replace(unit,'\\,\\text{$1}');
    }
    if(!/\d/.test(expression)||!expression.includes('=')||/\\\\|\\[()[\]]|\\(?:begin|end|quad|qquad)\b/.test(expression))return;
    return '- **'+label+'** · \\('+expression+'\\)'+(math?math[4]:plain[2]);
  }
  // Only split complete sentences outside inline formulas and emphasis.
  function calculationSentences(line){
    const masked=line.replace(/\\\(.+?\\\)|\*\*[^*]+\*\*/g,s=>'x'.repeat(s.length));
    if(/\\|\*\*/.test(masked))return [line];
    return Array.from(sentences.segment(masked),({index,segment})=>line.slice(index,index+segment.length).trim());
  }
  function calculation(text,prompt=''){
    if(!/\d/.test(text)||/[\x60<>|]|https?:\/\/|(?<!\\)[\[\]]|^[ \t]*(?:["“#>{]|~~~)/m.test(text) ||
       /\b(?:paragraphs?|prose|verbatim|unformatted|(?:no|avoid|without|don[’']t use|do not use) (?:any )?(?:lists?|bullets?|bulleted lists?)|exact (?:wording|format)|numbered|step[- ]by[- ]step|(?:one|single) sentence|(?:answer|number|result) only|(?:just|only) (?:the )?(?:final )?(?:answer|number|result))\b/i.test(prompt))return text;
    const story=/\b(?:how (?:many|much|long|far|fast|old|high|heavy)|calculate|compute|what (?:percentage|fraction|percent)|word problem)\b/i.test(prompt);
    const equation=text.includes('=')&&operation.test(text);
    if(!equation&&!story)return text;
    // Normalize a run of labeled calculations, including a label followed by
    // a separate display block. Leave headings, tables and derivations intact.
    if(equation && text.includes('\n')){
      const rows=text.trim().replace(/\\\[[ \t]*\r?\n([^\r\n]+)\r?\n[ \t]*\\\]/g,'\\[$1\\]')
        .replace(/\r?\n[ \t]*(?=\\\[|\$\$)/g,' ').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      const first=calculationRow(rows[0])?0:1;
      const work=rows.slice(first);
      // Convert numbered rows only when the numbers are ordinary list
      // markers. Keep authored sections, subquestions and references intact.
      if(work.length>=2 && !/^\d+[.)]\s/.test(rows[0]) &&
         (!work.some(row=>/^\d+[.)]\s/.test(row)) || work.every((row,i)=>row.startsWith((i+1)+'. ')))){
        const steps=work.map(calculationRow);
        if(steps.every(Boolean) && steps.some(step=>step.includes('=')))return (first?resultEmphasis(rows[0],steps.at(-1))+'\n\n':'')+steps.join('\n');
      }
    }
    if(!sentences || /[\[\]]|\$\$|^[ \t]*(?:[-+*•]|\d+[.)])\s/m.test(text))return text;
    // A short check may follow the answer in the same paragraph. Keep
    // one-operation answers and ordinary descriptive prose unchanged.
    const paragraphs=text.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    let lead=paragraphs.shift();
    if(!paragraphs.length){
      const parts=calculationSentences(lead);
      lead=parts.shift();
      paragraphs.push(parts.join(' '));
    }
    if(!lead || !/\d/.test(lead) || (!story && !/\*\*[^*]*\d[^*]*\*\*/.test(lead)) ||
       lead.includes('=') || /\b(?:means|squared|cubed)\b/i.test(paragraphs[0]))return text;
    const steps=paragraphs.flatMap(calculationSentences);
    if(steps.length<2 || steps.some(s=>!/\d/.test(s)||!/[.。!]$/.test(s)))return text;
    const arithmetic=steps.some(s=>s.includes('=')&&operation.test(s));
    if(!arithmetic && !(story && steps.every(s=>/\d[^\d]+\d/.test(s))))return text;
    const labeled=steps.map(calculationRow);
    return lead+'\n\n'+(labeled.every(Boolean)?labeled:steps.map(s=>'- '+s)).join('\n');
  }

  // Only abbreviate a short arithmetic check that repeats the exact result.
  // Explanations, other units, assumptions and multi-part answers stay open.
  function repeatedCalculation(text,prompt){
    if(!prompt||text.length>350||/\b(?:why|explain|how|steps?|working|work|show|prove|derive|detail\w*|teach|walk|break\s*down)\b/i.test(prompt))return false;
    const parts=text.split(/\r?\n\s*\r?\n/);
    if(parts.length!==2||parts[0].length>100)return false;
    const [lead,proof]=parts.map(s=>s.replace(/\{,\}|(?<=\d),(?=\d{3}\b)|\\[()]|\*\*/g,'').trim());
    const value=lead.match(/(?:\bis\b|=)\s*([+-]?\d+(?:\.\d+)?)\.?$/)?.[1];
    if(!value || !/(?:\\times|\\div|[×÷^²³+*/-])/.test(lead))return false;
    return proof.match(/=\s*([+-]?\d+(?:\.\d+)?)\.?$/)?.[1]===value &&
      !/[^\d\s+*/×÷·=()²³^–−.,:“”"'-]/u.test(proof.replace(/\\(?:times|cdot|div)|\b(?:means|squared|cubed|then|so|times|is|equals)\b/gi,''));
  }

  function span(name){
    const el=document.createElement('span');
    el.className=name;
    return el;
  }
  // Read-only surfaces include transcript buttons and live answers. They
  // cannot contain the interactive controls used for tables and drafts.
  function blocks(host,rows,render,reflow=prose){
    if(!rows.some(row=>heading.test(row)||bullet.test(row)||fence.test(row)||/^>\s/.test(row)||row.includes('|'))){
      const text=reflow(rows.join('\n').trim());
      if(text)render(host,text);
      return;
    }
    let body=[];
    function flush(){
      const text=body.join('\n').trim();
      if(text){
        const p=span('scout-prose');
        render(p,reflow(text));
        host.append(p);
      }
      body=[];
    }
    for(let i=0;i<rows.length;i++){
      const row=rows[i],title=row.match(heading),item=row.match(bullet);
      const snippet=fenced(rows,i),table=!snippet&&readTable(rows,i);
      if(snippet){
        flush();
        const code=document.createElement('code');
        code.className='scout-code-block';
        code.textContent=snippet.source;
        host.append(code);
        i=snippet.end;
      }else if(table){
        flush();
        // No nested controls in captions, user bubbles or transcript buttons.
        const wrap=span('scout-read-table'),grid=span('scout-read-grid');
        grid.setAttribute('role','table');
        const numeric=numericColumns(table.header,table.rows);
        for(const [index,cells] of [table.header,...table.rows].entries()){
          const tr=span('scout-read-row');tr.setAttribute('role','row');
          if(index && summaryRow(cells))tr.classList.add('scout-table-summary');
          for(const cell of cells){
            const td=span('scout-read-cell');
            td.setAttribute('role',index?'cell':'columnheader');
            if(numeric[tr.childElementCount])td.classList.add('scout-amount');
            if(index)td.dataset.field=table.header[tr.childElementCount];
            render(td,cell);
            tr.append(td);
          }
          grid.append(tr);
        }
        wrap.append(grid);host.append(wrap);
        i=table.end-1;
      }else if(title){
        flush();
        const h=span('scout-section-title');
        render(h,title[1]);
        host.append(h);
      }else if(item){
        flush();
        const li=span('scout-read-item'),label=span('scout-item-label'),content=span('scout-item-body');
        label.textContent=/^\d/.test(item[1])?item[1]:'•';
        const indent=row.match(/^[\t ]*/)[0].replace(/\t/g,'  ').length;
        if(indent)li.style.marginInlineStart=Math.min(4,indent/2)+'em';
        if(item[1].length>2)li.style.setProperty('--step-width',item[1].length+'ch');
        const task=item[2].match(/^\[([ xX])\]\s+(.+)$/);
        if(task)label.textContent=task[1]===' '?'☐':'☑';
        render(content,task?task[2]:item[2]);
        li.append(label,content);
        host.append(li);
      }else if(/^>\s/.test(row)){
        flush();
        const quote=span('scout-read-quote');
        render(quote,row.slice(2));
        host.append(quote);
      }else body.push(row);
    }
    flush();
  }

  // Use the same layout in a conversation, voice result and meeting. Only
  // group numbered sections when we can preserve all their structure.
  function steps(host,rows,render){
    const sections=[];
    const nested=new Set();
    let math=false;
    for(const [i,row] of rows.entries()){
      if(fence.test(row)||/^\s*(?:\||(?:\d+[.)]|[-*+])\s+\[[ xX]\])/.test(row)||/\|.+\|/.test(row))return false;
      if(/\\\[|\$\$/.test(row))math=true;
      const match=row.match(/^([ \t]*)(?:#{1,6}[ \t]+)?(\*{2})?(\d{1,5})[.)](\*{2})?[ \t]+(\S.*)$/s);
      if(!match)continue;
      const indent=match[1].replaceAll('\t','    ').length;
      if(sections.length && indent>sections.at(-1).indent)nested.add(i);
      else if(indent<=3)sections.push({i,indent,number:match[3],line:(match[2]&&!match[4]?'**':'')+match[5]});
    }
    if(sections.length<2 || !math&&!sections.every(s=>s.line.startsWith('**')))return false;
    if(math)host.classList.add('scout-math-reply');
    const intro=rows.slice(0,sections[0].i);
    const split=intro.findIndex((row,i)=>i>0 && heading.test(row));
    const lead=split<0?intro:intro.slice(0,split);
    if(lead.some(row=>row.trim())){
      blocks(host,lead,render);
      const gap=span('scout-paragraph-break');
      gap.textContent='\n\n';
      host.append(gap);
    }
    if(split>=0)blocks(host,intro.slice(split),render);
    const digits=sections.reduce((n,s)=>Math.max(n,s.number.length),0);
    let list;
    for(const [index,{i,number,line}] of sections.entries()){
      if(!list){
        list=span('scout-solution');
        list.setAttribute('role','list');
        if(digits>2)list.style.setProperty('--step-width',digits+1+'ch');
        host.append(list);
      }
      const title=line.match(/^\*\*([^*\n]+)\*\*[:.]?(?=\s|$)/) ||
        line.match(/^([^.!?:\n]{2,74}[.:])(?=\s|$)/);
      const item=span('scout-step'),label=span('scout-item-label'),content=span('scout-item-body');
      item.setAttribute('role','listitem');
      label.textContent=number+'.';
      if(title){
        const h=span('scout-step-title');
        render(h,title[1].replace(/[.:]$/,''));
        content.append(h);
      }
      // A new section closes the preceding list. Keep its heading and
      // following paragraphs aligned with the rest of the answer.
      const tail=rows.slice(i+1,sections[index+1]?.i);
      const end=tail.findIndex((row,j)=>/^#{1,6}\s/.test(row) ||
        !math && index===sections.length-1 && j>0 && !tail[j-1].trim() &&
        /^\S/.test(row) && !bullet.test(row) && tail.slice(0,j).some(line=>line.trim()));
      const body=(end<0?tail:tail.slice(0,end)).map((row,j)=>{
        if(!nested.has(i+j+1))return row.trim();
        return row.trim().replace(/^(?:#{1,6}\s+)?(\*\*)?\d+[.)](\*\*)?\s+/,(_,start,finish)=>
          '• '+(start&&!finish?'**':''));
      });
      const rest=line.slice(title?.[0].length||0).trim();
      if(rest)body.unshift(rest);
      blocks(content,body,render);
      item.append(label,content);
      list.append(item);
      if(end>=0){
        const rest=tail.slice(end);
        if(heading.test(rest[0]))blocks(host,rest,render);
        else{
          const conclusion=span('scout-prose');
          blocks(conclusion,rest,render);
          host.append(conclusion);
        }
        list=null;
      }
    }
    return true;
  }
  return {prose,lookup,calculation,repeatedCalculation,blocks,steps,inline,withoutEmphasis,fenced,readTable,numericColumns,summaryRow,literal,exact};
})();
if(typeof module!=='undefined')module.exports=scoutFormat;
