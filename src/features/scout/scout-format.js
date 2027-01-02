// Screen layout only. The original answer remains the source for storage,
// copying, citations and actions. Never interpret answer text as HTML.
const scoutFormat=(()=>{
  const sentences=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'sentence'}):null;
  const bullet=/^\s*([-+*•]|\d{1,5}[.)])\s+(\S.*)$/s;
  const heading=/^\s*#{1,6}\s+(.+)/;
  const fence=/^\s*\x60{3}/;
  // Prefer the author's paragraph breaks. Only reflow long, otherwise
  // unbroken prose at complete sentences outside code, links and formulas.
  function prose(text){
    if(!sentences||text.length<480||/^\s*(?:[\[{<]|\x60{3}|~~~)|^\s*\x60{3}/m.test(text))return text;
    return text.replace(/[^\r\n]{480,}/gu,line=>{
      if(/^(?:\t| {4})|[|<>]|^\s*(?:[-+*•]\s|\d+[.)]\s|#{1,6}\s)/.test(line))return line;
      const protectedText=/\x60[^\x60]*\x60|\*\*.*?\*\*|!?\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|\\\(.+?\\\)|\\\[.+?\\\]|\$\$.*?\$\$|\$[^\s$][^$]*?\$(?!\w)/g;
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

  function span(name){
    const el=document.createElement('span');
    el.className=name;
    return el;
  }
  // Read-only surfaces include transcript buttons and live answers. They
  // cannot contain the interactive controls used for tables and drafts.
  function blocks(host,rows,render){
    if(!rows.some(row=>heading.test(row)||bullet.test(row)||fence.test(row)||/^>\s/.test(row))){
      const text=prose(rows.join('\n').trim());
      if(text)render(host,text);
      return;
    }
    let body=[];
    function flush(){
      const text=body.join('\n').trim();
      if(text){
        const p=span('scout-prose');
        render(p,prose(text));
        host.append(p);
      }
      body=[];
    }
    for(let i=0;i<rows.length;i++){
      const row=rows[i],title=row.match(heading),item=row.match(bullet);
      if(fence.test(row)){
        flush();
        const code=document.createElement('code'),start=++i;
        while(i<rows.length&&!fence.test(rows[i]))i++;
        code.className='scout-code-block';
        code.textContent=rows.slice(start,i).join('\n');
        host.append(code);
      }else if(title){
        flush();
        const h=span('scout-section-title');
        render(h,title[1]);
        host.append(h);
      }else if(item){
        flush();
        const li=span('scout-read-item'),label=span('scout-item-label'),content=span('scout-item-body');
        label.textContent=/^\d/.test(item[1])?item[1]:'•';
        render(content,item[2]);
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
    let math=false;
    for(const [i,row] of rows.entries()){
      if(fence.test(row)||/^\s*(?:\||(?:\d+[.)]|[-*+])\s+\[[ xX]\])/.test(row)||/\|.+\|/.test(row))return false;
      if(/\\\[|\$\$/.test(row))math=true;
      const match=row.match(/^[ \t]{0,3}(?:#{1,6}[ \t]+)?(\*{2})?(\d{1,5})[.)](\*{2})?[ \t]+(\S.*)$/s);
      if(match)sections.push({i,number:match[2],line:(match[1]&&!match[3]?'**':'')+match[4]});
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
      const body=(end<0?tail:tail.slice(0,end)).map(row=>row.trim());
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
  return {prose,blocks,steps};
})();
if(typeof module!=='undefined')module.exports=scoutFormat;
