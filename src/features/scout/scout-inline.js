// The answer stays portable Markdown in history. Controls are rebuilt from the
// displayed data and never execute model-supplied markup or chart options.
const scoutInline=(()=>{
  const isData=kind=>['chart','bar','table'].includes(kind);
  function mixedOutput(text){
    const parts=text.toLowerCase().split(/(?:[,.;]|\b(?:then|also|and)\b)\s*/);
    return parts.some(part=>/\b(?:create|make|build|generate|prepare|save|write|produce)\b[^.?!]{0,75}\b(?:spreadsheet|sheet|workbook|doc|document|slides?|deck|presentation|note|file|pdf|form)\b/.test(part)) &&
      parts.some(part=>/^(?:show|display|include|give|summari[sz]e|explain|render|preview|plot|list|provide)\b.*\b(?:here|in (?:this |the )?chat|inline)\b/.test(part));
  }
  function intent(prompt){
    // Protect clear display-only requests from the local command shortcuts as
    // well as model writes. Leave ambiguous and mixed requests to the agent.
    const text=prompt.toLowerCase().replaceAll('’',"'").replace(/"[^"]*"|“[^”]*”/g,'…').trim();
    if(/^(?:(?:run |work )?(?:in (?:the )?)?background(?: task)?\s*:|(?:please )?(?:remember|forget|edit memory)\b|(?:schedule|prepare|create|run)\b.*\bexception report at\b)/.test(text))return null;
    const noFile=/\b(?:no (?:new |separate )?(?:changes?|edits?|file|doc(?:ument)?|spreadsheet|sheet)s?\b|(?:do not|don't|without|never)\s+(?:creat(?:e|ing)|sav(?:e|ing)|mak(?:e|ing)|writ(?:e|ing)|export(?:ing)?|(?:edit(?:ing)?|chang(?:e|ing)|modify(?:ing)?)(?! (?:the |my |this )?(?:source|original)))\b)/.test(text);
    const inChat=/\b(?:chat only|inline|(?:right |directly |here )?in (?:this |the )?chat|(?:just )?(?:show|paste|display|preview|reply|answer|write|draft)(?: me| this| it| that| the result)* here)\b/.test(text);
    const explain=/^(?:(?:please|can you|could you|tell me)\s+)*(?:how (?:do|can|to|would|should)|explain how|walk me through how)\b/.test(text);
    // A source is not a destination, e.g. "make a summary from this PDF".
    const destination=text.replace(/\bopen tasks\b/g,'items').replace(/\b(?:from|using|based on|of|about|for)\s+(?:a |an |the |this |my |our |attached )*(?:data (?:in|from) (?:the |this )?)?(?:[\w.-]+\.(?:xlsx|pdf|csv)|spreadsheet|workbook|file|sheet|pdf|doc(?:ument)?|presentation|slide deck|deck|report|note|task)s?\b/g,'');
    const action=/^(?:(?:please|(?:can|could|would) (?:you|u)) )*(?:message|email|forward|text) .*\b(?:charts?|graphs?|plots?)\b/.test(destination) ||
      /\b(?:apply|revise|replace|reorder|organize|delete|remove|upload|import|convert|save|export|download|attach|send|publish|share|insert|append|write to|edit|update|rename|open|move|schedule|add to|add it to|create_table)\b/.test(destination) ||
      /\badd\b[^.?!]{1,80}\b(?:to|into|in)\b/.test(text) ||
      /\b(?:format|change|sort|copy)\s+(?:my|this|the|that|our|a)\b/.test(text) ||
      /\b(?:then|and|also)\s+(?:create|build|make|email|message|add|set|put)\b/.test(text);
    const previewOnly=/\b(?:chat only|only in (?:this |the )?chat|preview only)\b/.test(text);
    // An addressed, titled unsent draft belongs in Drafts unless the user only wants a preview.
    if(/^(?:(?:please|can you|could you|would you) )*(?:prepare|write|leave|save) (?:an? )?unsent (?:email )?draft to \S+@\S+ (?:titled|about|with subject)\b/.test(text)){
      return noFile || inChat || previewOnly ? 'draft' : null;
    }
    const chatOnly=previewOnly ||
      /\b(?:do not send|don't send|without sending)\b/.test(text) && !/\b(?:save|store|schedule|export)\b/.test(text);
    if((action || mixedOutput(destination)) && !noFile && !explain && !chatOnly)return null;
    const reading=/^(?:(?:please|can you|could you)\s+)*(?:summari[sz]e|explain|describe|analy[sz]e)\b/.test(text) &&
      !/\b(?:into|as|in|to)\s+(?:an? |new |the |my )*(?:doc(?:ument)?|files?|reports?|deck|slides?|presentation|spreadsheet|sheet|note|pdf|workbook|space)\b/.test(text);
    const outline=/\b(?:presentation|slide deck|deck|report|memo|document) outline\b/.test(text) && !/\b(?:into|as|in) (?:a |an |the )?(?:file|doc|deck|presentation|slides?)\b/.test(text);
    const displayOnly=noFile || inChat || explain || reading || chatOnly || outline;
    if(!displayOnly && (/\b(?:named|called|blank|empty|dashboard|pivot table|xlsx|docx|pptx|pdf|downloadable|editable|as a file)\b/.test(destination) ||
      /\b(?:create|make|build|generate|new|into|as|to|in|add|produce|draft|write|prepare|put together)\b[^.?!]{0,75}\b(?:files?|spreadsheets?|sheets?|workbooks?|docs?|documents?|slides?|decks?|presentations?|notes?|forms?|tasks?|folders?|event|meeting|survey|questionnaire|space)\b/.test(destination) ||
      /\b(?:draft|prepare|write|create)\b.*\b(?:email|message|reply)\b.*\b(?:to|for)\s+\S/.test(text)))return null;
    if(/\b(?:code snippet|code sample|sample code|regular expression|regex|sql query|write (?:the |some |a )?(?:code|function|script)|example (?:in|of) (?:python|javascript|sql))\b/.test(text))return 'code';
    if(explain || /\b(?:explain|summari[sz]e|describe|read|analy[sz]e|review)\b.*\b(?:chart|graph|table)s?\b/.test(text))return 'answer';
    if(/\b(?:chart|graph|plot|visuali[sz]e|visuali[sz]ation|trendline)s?\b/.test(text))return /\b(?:bar|column)\b/.test(text)?'bar':'chart';
    // Negative format directions must not force a table or a trend chart.
    if(/\b(?:no|without|avoid|never|don't|do not) (?:(?:use|include|make|show|using|including) )?(?:a |any )?(?:tables?|tabular format)\b/.test(text) ||
       /\b(?:bullets? only|only bullets?|in prose|one sentence|plain text only)\b/.test(text) && /\b(?:compare|comparison|side[ -]by[ -]side|tables?)\b/.test(text))return 'answer';
    if(/\b(?:tables?|tabulate|tabular|side[ -]by[ -]side|comparison matrix)\b/.test(text))return 'table';
    if(/\bcompare\b/.test(text) && /\bover (?:the (?:last |next )?)?\d+ (?:years?|months?|weeks?|days?)\b/.test(text))return 'chart';
    if(/\bcheck[ -]?lists?\b/.test(text))return 'checklist';
    if(/\b(?:draft|write|rewrite|compose|suggest|give me|show me|make)\b.*\b(?:reply|response|wording|copy|blurb|template|memo|email|message|announcement|letter)\b/.test(text))return 'draft';
    if(displayOnly || /\b(?:summari[sz]e|brainstorm|outline|calculate|break down|pros and cons|step by step)\b/.test(text) ||
      /\b(?:write|draft|make|create|prepare|generate|give me|suggest)\b.*\b(?:brief|summary|report|plan|steps|ideas|examples?|recommendations?|agenda|itinerary|timeline|strategy|list)\b/.test(text))return 'answer';
    return null;
  }
  // Only explicit, display-only call requests bypass app navigation. "Open
  // my dashboard" still means Home. Saved files keep their normal tools.
  function callFormat(prompt){
    const text=prompt.toLowerCase().trim();
    if(/\b(?:save|export|attach|send|publish|share(?! prices?)|edit|update|delete|schedule|download|editable|write to|add to|insert|append|rename|open|switch to|split screen|chat only|no screens?)\b/.test(text) ||
        /\b(?:file|workbook|spreadsheet|sheet|document|doc|slides?|deck|pdf|xlsx|csv|folder|task|event|note|email|message)s?\b/.test(text) ||
        /\b(?:how (?:can|do|to|would)|explain how|what is a|don['’]t|do not)\b/.test(text))return;
    const kind=intent(prompt);
    const create=/\b(?:make|build|generate|create|prepare|design|draw|put together|turn .+ into)\b/.test(text);
    const display=/\b(?:show|display|give|pull|bring up|render|plot|list|find|get|fetch|compare|look up|search)\b/.test(text);
    if(/\bdashboard\b/.test(text) && (create || display && /\b(?:a|an|new|stock|market|financial|web|custom|live|data) dashboard\b|\bdashboard (?:of|for|with|comparing)\b/.test(text)))return 'dashboard';
    if(isData(kind) && !/^(?:show |view |my )?(?:my |the )?(?:charts?|tables?)[.!?]*$/.test(text))return kind;
    if((create || display || /\b(?:latest|current|today|live|recent|now)\b/.test(text)) &&
        /\b(?:watch ?list|stock list|stocks|stock prices?|share prices?|stock quotes?|tickers?|market movers|stock watch ?list|market prices?)\b/.test(text))return 'watchlist';
    if((create || display) && /\b(?:brief|report|itinerary|timeline|comparison|pros and cons|recommendations|rankings)\b/.test(text))return 'brief';
    if(/\b(?:search (?:the )?(?:web|internet)|look (?:up .+ )?online|from (?:the )?(?:web|internet)|web results)\b/.test(text))return 'web';
  }
  function needsMarketSources(prompt){
    const current=/\b(?:stocks?|tickers?|share prices?|watch ?list|market movers|stock quotes?)\b/i.test(prompt) &&
      /\b(?:live|current|today|now|latest|recent|real[ -]?time|web|online)\b/i.test(prompt);
    const performance=/\b(?:returns?|cagr|adjusted close|total shareholder return|stock performance|stock price history)\b/i.test(prompt) &&
      /\b(?:past|over|last|since|yearly|annual(?:i[sz]ed)?|historical|\d+\s*[- ]?\s*(?:years?|yrs?|y|months?)|(?:19|20)\d\d)\b/i.test(prompt) &&
      /\b(?:stocks?|tickers?|shares?|etfs?|funds?|indices|index|market|spy|qqq|googl?|meta|apple|google|microsoft|nvidia)\b/i.test(prompt);
    return (current || performance) &&
      !/\b(?:mock|demo|sample|example|simulated|hypothetical|fictional|my data|using these|from this)\b/i.test(prompt);
  }
  function callIntent(prompt,live){
    if(live?.visual)return 'answer';
    const format=callFormat(prompt);
    return format==='watchlist'?'table':isData(format)?format:format?'answer':intent(prompt);
  }

  // Some saved answers include their own trailing Markdown source list.
  // Fold it only if every entry is already reachable from the work history.
  function foldSourceList(text,sources){
    const heading=/\n[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*)?sources:?(?:\*\*)?:?[ \t]*\r?\n/gi;
    const last=[...text.matchAll(heading)].at(-1);
    if(!last||!text.slice(0,last.index).trim())return text;
    const pages=new Set(sources.map(item=>item.url.split('#')[0]));
    const rows=text.slice(last.index+last[0].length).trim().split(/\r?\n/);
    for(const row of rows){
      if(!row.trim())continue;
      const link=row.trim().match(/^(?:(?:[-*+•]|\d+[.)])\s+)?\[[^\]\n]+\]\((https?:\/\/[^\s]+)\)$/);
      if(!link)return text;
      const [item]=scoutTimeline.sources([{url:link[1]}]);
      if(!item||!pages.has(item.url.split('#')[0]))return text;
    }
    return text.slice(0,last.index).trimEnd();
  }

  // Provider offsets refer to the original answer. Remove only annotated
  // markers so they cannot turn a numeric value into a link or break a plot.
  function callText(reply,{tray,keepLinks=false,showNamed=false,keepList=false}={}){
    const body=reply.text || '';
    const refs=Array.isArray(reply.webCitations)?reply.webCitations:[];
    if(!refs.length&&!tray?.length)return body;
    let start=0,text='';
    for(const cite of refs){
      if(!Number.isInteger(cite?.before) || !Number.isInteger(cite.after) ||
         cite.before<start || cite.after<=cite.before || cite.after>body.length)continue;
      // A stale span from a revised answer must never delete a fact.
      const marker=body.slice(cite.before,cite.after).trim();
      if(!/^(?:\(?\[[^\]\n]+\]\(https?:\/\/[^\s]+\)\)?|cite[^]+|\[\d+\])$/.test(marker))continue;
      if(keepLinks&&marker.includes(']('))continue;
      if(showNamed&&/^\[[^\d\]][^\]]*\]\(https?:\/\//.test(marker))continue;
      const between=body.slice(start,cite.before);
      if(!start || !/^[ \t]*[·•][ \t]*$/.test(between))text+=between;
      start=cite.after;
    }
    text+=body.slice(start);
    if(start)text=text.trimEnd();
    // Some providers also write a Markdown bibliography after each
    // paragraph. Fold only links already available under Sources. Leave
    // requested links, code, table cells and literal [numbers] alone.
    if(keepLinks || !text.includes('](') || /^\s*(?:\x60{3}|~~~)/m.test(text))return text;
    const sources=tray || scoutTimeline.sources(refs);
    if(!keepList && reply.inlineKind!=='draft')text=foldSourceList(text,sources);
    if(!/[·•]/.test(text))return text;
    return text.replace(/([.!?])([ \t]+\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)(?:[ \t]*[·•][ \t]*\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))+)[ \t]*$/gm,
      (all,stop,links,index)=>{
        const before=text.slice(text.lastIndexOf('\n',index)+1,index);
        if(/[|\x60]|^\s*>/.test(before))return all;
        // In chat, also make unannotated bibliography links available in
        // the disclosure. Other surfaces may only fold existing references.
        const extra=Array.from(links.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g),
          ([,title,url])=>({title,url}));
        const visible=tray?scoutTimeline.sources([...sources,...extra]):sources;
        const pages=new Set(visible.map(item=>item.url.split('#')[0]));
        for(const {url} of extra){
          try{if(!pages.has(new URL(url).href.split('#')[0]))return all;}
          catch{return all;}
        }
        if(tray)tray.splice(0,tray.length,...visible);
        return stop;
      });
  }
  const publishers=new Map([
    ['finance.yahoo.com','Yahoo Finance'],['google.com','Google'],['sec.gov','SEC'],
    ['investor.nvidia.com','NVIDIA'],['nasdaq.com','Nasdaq'],['nyse.com','NYSE'],
    ['invesco.com','Invesco'],['ishares.com','iShares'],['ssga.com','State Street'],
    ['morningstar.com','Morningstar'],['stockanalysis.com','Stock Analysis'],
    ['microsoft.com','Microsoft'],['dropbox.com','Dropbox']
  ]);
  function citationPill(group){
    const main=group[0],name=publishers.get(main.domain)||main.domain;
    const pill=element(group.length===1?'a':'button','','scout-citation');
    const logo=scoutTimeline.mark(main.domain);
    if(!logo.classList.contains('st-initial'))pill.append(logo);
    pill.append(element('span',name));
    if(group.length===1){
      pill.href=main.url;
      pill.rel='noopener noreferrer';
      pill.target='_blank';
      pill.title=main.title+' · '+main.domain;
    }else{
      pill.type='button';
      pill.append(element('span','+'+(group.length-1),'scout-citation-count'));
      pill.setAttribute('aria-label',name+' and '+(group.length-1)+' more '+(group.length===2?'source':'sources'));
      bindWorksheetMenu(pill,()=>group.map(item=>({
        label:item.title===item.domain?item.domain:item.title.replace(/ quote$/i,'')+' · '+item.domain,
        action:()=>window.open(item.url,'_blank','noopener,noreferrer')
      })),true,'Sources for this statement',true);
    }
    return pill;
  }

  // Keep navigational links intact. A badge belongs only to the cited URL
  // in this row, even when two rows have the same publisher.
  function badgeLink(link,pages){
    const source=pages.get(link.href.split('#')[0]);
    if(!source)return false;
    link.classList.add('scout-cited-link');
    link.after(citationPill([{...source,url:link.href}]));
    return true;
  }

  // Provider annotations without a position often default to the end of the
  // response. Never use that as a reason to append a bibliography. Require
  // a unique, unchanged claim and a verified URL before adding a badge.
  function pinnedClaims(root,raw,refs,pages){
    if(!pages.size||!raw||!Array.isArray(refs)||!refs.length)return;
    const blocks=root.matches('p')?[root]:root.querySelectorAll('p,li');
    const matches=new Map(),groups=new Map();
    for(const block of blocks){
      if(block.closest('pre,code,blockquote,table,.scout-snippet')||
        block.querySelector('a,code,button,ol,ul,.scout-math'))continue;
      // A plain Scout reply can contain multiple paragraphs in one <p>.
      // Remember line ends without rewriting Markdown or splitting links.
      let line='';
      function record(node,offset){
        const key=line.trim();
        if(key)matches.set(key,matches.has(key)?null:{node,offset});
        line='';
      }
      for(const node of block.childNodes){
        if(node.nodeType!==Node.TEXT_NODE){line+=node.textContent;continue;}
        let start=0;
        for(const match of node.data.matchAll(/\r?\n/g)){
          line+=node.data.slice(start,match.index);
          record(node,match.index);
          start=match.index+match[0].length;
        }
        line+=node.data.slice(start);
      }
      record(block);
    }
    for(const ref of refs){
      if(!Number.isInteger(ref?.after)||ref.after<1||ref.after>raw.length)continue;
      let end=ref.after;
      if(Number.isInteger(ref.before)){
        if(ref.before<0||ref.before>=end||!/^(?:\[\d+\]|cite[^]+)$/.test(raw.slice(ref.before,end).trim()))continue;
        end=ref.before;
      }else if(end===raw.length)continue;
      const key=raw.slice(raw.lastIndexOf('\n',end-1)+1,end).trim()
        .replace(/^(?:[-*+•]|\d+[.)])\s+/,'').replace(/\*\*/g,'')
        .replace(/(?:\s*(?:\[\d+\]|cite[^]+))+$/,'');
      const block=matches.get(key);
      if(!block)continue;
      const [cite]=scoutTimeline.sources([ref]);
      const source=cite&&pages.get(cite.url.split('#')[0]);
      if(!source)continue;
      if(!groups.has(block))groups.set(block,new Set());
      groups.get(block).add(source);
    }
    // Work backwards so splitting a text node leaves earlier offsets valid.
    const pins=[...groups].sort(([a],[b])=>(b.offset??0)-(a.offset??0));
    for(const [{node,offset},group] of pins){
      const pill=citationPill([...group]);
      if(offset===undefined)node.append(pill);
      else node.splitText(offset).before(pill);
    }
  }

  // Use the destination, never model-supplied link text, for the publisher.
  // Only a cluster of links beside one claim contributes to its +N count.
  function citationPills(root,citations,raw,refs){
    const pages=new Map(citations.map(item=>[item.url.split('#')[0],item]));
    pinnedClaims(root,raw,refs,pages);
    for(const first of root.querySelectorAll('p > a[href]:not(.scout-citation),li > a[href]:not(.scout-citation)')){
      if(!root.contains(first)||first.closest('blockquote,pre,code,table,.scout-snippet'))continue;
      const prior=first.previousSibling?.textContent || '';
      if(first.parentElement.matches('li')&&/[·•]\s*$/.test(prior)&&!first.nextElementSibling&&!first.nextSibling?.textContent.trim()){
        badgeLink(first,pages);
        continue;
      }
      if(!/[.!?。！？][ \t]*$/.test(prior))continue;
      const links=[first];
      let next=first.nextSibling;
      while(next?.nodeType===Node.TEXT_NODE && /^[ \t]*$/.test(next.data) && next.nextSibling?.matches?.('a[href]')){
        links.push(next.nextSibling);
        next=next.nextSibling.nextSibling;
      }
      if(next && (next.nodeType!==Node.TEXT_NODE || !/^[ \t]*(?:\r?\n|$)/.test(next.data)))continue;
      if(links.length>40 || links.some(link=>link.href.length>2048))continue;
      const group=scoutTimeline.sources(links.map(link=>({url:link.href,title:link.textContent})));
      if(!group.length || group.some(item=>!pages.has(item.url.split('#')[0]) &&
        !(publishers.has(item.domain) && /\b(?:quote|prices?|report|filing|data|source)\b/i.test(item.title))))continue;
      const pill=citationPill(group);
      for(const link of links.slice(1)){
        link.previousSibling.remove();
        link.remove();
      }
      first.replaceWith(pill);
    }
  }

  function callSources(citations){
    const sources=element('div','','voice-sources');
    for(const cite of scoutTimeline.sources(citations)){
      const link=element('a',cite.title);
      const logo=scoutTimeline.mark(cite.domain);
      if(!logo.classList.contains('st-initial'))link.prepend(logo);
      link.href=cite.url;
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.title=cite.domain;
      sources.append(link);
    }
    return sources;
  }
  function callResult(prompt,reply){
    if(!reply.id || !reply.text || reply.generatedMedia || reply.deliveries?.length || reply.inlineKind==='draft')return;
    const text=callText(reply).trim(),format=callFormat(prompt);
    const sources=Array.isArray(reply.webCitations)?reply.webCitations:[];
    const fenced=/^\s*\x60{3}(chart|bar|table)\b/m.exec(text)?.[1];
    const lines=text.split('\n');
    const table=lines.some((line,i)=>line.includes('|') && scoutFormat.readTable(lines,i,'table'));
    const kind=isData(reply.inlineKind)?reply.inlineKind:fenced || (table?'table':reply.inlineKind);
    const structured=table || fenced || rich(text,kind);
    const requested=format || /\b(?:show|display|make|build|generate|give|create|write|prepare|put together|render|list)\b/i.test(prompt) &&
      ['checklist','code','answer'].includes(kind);
    if(!text || !sources.length && !table && !fenced && !(structured && requested))return;
    const dashboard=format==='dashboard';
    const plot=dashboard || kind==='chart' || kind==='bar';
    const page=dashboard?'Dashboard':format==='watchlist'?'Watchlist':plot?'Charts':
      sources.length || format==='web'?'Web':table?'Sheets':'Docs';
    const title=dashboard?'Dashboard':format==='watchlist'?'Watchlist':plot?'Preview':table?'Table':
      sources.length?'Web results':kind==='checklist'?'Checklist':kind==='code'?'Code':'Brief';
    return {page,title,text,kind,id:reply.id,sources};
  }
  // A direct replot is a change of representation, not a new lookup. Only
  // accept one previous dataset and an unambiguous, complete numeric series.
  function replot(prompt,reply){
    const request=prompt.trim().replace(/^(?:please )?(?:turn|make|convert) (.+) into (?:a )?(?:bar )?(?:chart|graph)[.!?]*$/i,'chart $1');
    const match=/^(?:(?:please|now|can you|could you) )*(?:(?:chart|graph|plot|visuali[sz]e) |(?:make|show|draw|create)(?: me)? (?:a )?(?:bar )?(?:chart|graph) (?:of|from|for) )(?:(?:these|the|those|that|this) )?(prices?|changes?|values?|data|list|results?|stocks?|watch ?list|it|this|that|those|these)[.!?]*$/i.exec(request);
    if(!match || !reply?.webCitations?.length || reply.role!=='assistant')return;
    const text=callText(reply),lines=text.split('\n');
    const tables=lines.map((_,i)=>scoutFormat.readTable(lines,i,'table')).filter(Boolean);
    if(tables.length!==1)return;
    const {header,rows}=tables[0];
    if(rows.length<2 || rows.length>200)return;
    const prices=/^price/i.test(match[1]) || /^(?:list|stocks?|watch ?list)$/i.test(match[1]) && header.some(h=>/\bprice\b/i.test(h));
    const metric=prices?/\bprice\b/i:/^change/i.test(match[1])?/\bchange\b/i:null;
    const columns=header.map((name,i)=>i && (!metric || metric.test(name)) &&
      rows.every(row=>Number.isFinite(number(row[i])))?i:0).filter(Boolean);
    if(columns.length!==1)return;
    const i=columns[0];
    const units=new Set(rows.map(row=>row[i].replace(/[-+−.,0-9]/g,'')));
    const currency=header.findIndex(h=>/\bcurrency\b/i.test(h));
    if(units.size!==1 || currency>=0 && new Set(rows.map(row=>row[currency])).size!==1 ||
       !rows.every(row=>row[0]) || new Set(rows.map(row=>row[0])).size!==rows.length)return;
    const source=lines.find(line=>!line.includes('|') && /\bas of\b/i.test(line));
    const label=prices && currency>=0 && rows[0][currency]?header[i]+' ('+rows[0][currency]+')':header[i];
    return {text:(source?source+'\n\n':'')+markdown([[header[0],label],...rows.map(row=>[row[0],row[i]])]),
      citations:reply.webCitations.map(({url,title})=>({url,title}))};
  }
  function markdown(rows){
    const lines=rows.map(row=>'| '+row.map(x=>String(x??'').replace(/\r?\n/g,' ').replaceAll('|','\\|')).join(' | ')+' |');
    lines.splice(1,0,'|'+rows[0].map(()=>' --- ').join('|')+'|');
    return lines.join('\n');
  }
  // A simple fixed-rate projection has an exact answer. Leave more complex
  // cash flows, compounding periods and assumptions to the connected model.
  function growth(prompt,kind){
    const text=prompt.toLowerCase().replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/\b(?:perecnt|perec[e]?nt|per[e]?c[e]?nt|per cent|percent)\b/g,'%');
    if(!kind || /[€£¥₹]|\b(?:eur|gbp|inr|yen|euros?|pounds?|rupees?)\b/.test(text) || !/\b(?:compound\w*|annual (?:growth|return|interest)|cagr)\b/.test(text) ||
       /\b(?:monthly|quarterly|daily|weekly|semi[- ]?annual(?:ly)?|continuous(?:ly)?|every|per month|start date|contributions?|deposits?|withdraw\w*|fees?|inflation|tax\w*|additional|payments?|contribute\w*|add|extra)\b/.test(text))return;
    const years=text.match(/\b(\d{1,3})[\s-]*(?:years?|yrs?)\b/);
    const base=text.match(/(?:\$\s*|\b(?:starting|start|initial|principal|invest(?:ing)?|of|on|from|with)\s+(?:(?:at|with|of)\s+)?\$?\s*|\b(?=[\d.]+\s*(?:k|m|b|million|thousand|billion)\b))(\d+(?:\.\d+)?)\s*(thousand|million|billion|k|m|b)?\b/);
    if(!years || !base || +years[1]<1 || +years[1]>100)return;
    const amount=+base[1]*(({k:1e3,thousand:1e3,m:1e6,million:1e6,b:1e9,billion:1e9})[base[2]] || 1);
    const rest=text.replace(years[0],' ').replace(base[0],' ');
    if(!amount || !rest.includes('%') || /\$|\b(?:million|billion|thousand)\b/.test(rest))return;
    if(/\b\d+(?:\.\d+)?\s*(?:years?|months?|days?|times?|k|b|m)\b/.test(rest))return;
    // A bare number is a rate only within a comparison that includes a %.
    const precision=rest.match(/\b(\d+) decimal (?:places?|points?)\b/);
    const digits=precision?Number(precision[1]):2;
    if(digits>8)return;
    const rates=[];
    const unused=rest.replace(precision?.[0] || '', ' ').replace(/-?\d+(?:\.\d+)?\s*%?(?:\s*(?:,|vs\.?|versus|and|or|\/)\s*(?:and )?-?\d+(?:\.\d+)?\s*%?)*/g,group=>{
      if(!group.includes('%'))return group;
      for(const match of group.matchAll(/-?\d+(?:\.\d+)?/g))rates.push(Number(match[0]));
      return '';
    });
    if(/\d/.test(unused))return;
    if(!rates.length || rates.length>8 || rates.some(v=>v<=-100 || v>100) || new Set(rates).size!==rates.length)return;
    const values=Array.from({length:+years[1]+1},(_,t)=>rates.map(rate=>amount*(1+rate/100)**t));
    if(values.some(row=>row.some(v=>!Number.isFinite(v)||v>Number.MAX_SAFE_INTEGER)))return;
    if(values.length*rates.length>510)return;
    const title='Compound growth of '+compact(amount,'$')+' over '+years[1]+' years';
    const rows=[['Year',...rates.map(r=>r+'% annual return')],...values.map((row,i)=>[i,...row.map(v=>'$'+v.toFixed(digits))])];
    return '**'+title+'**\n\n'+markdown(rows)+'\n\nAssumes annual compounding with no additional deposits or withdrawals.';
  }
  function fromSource(source){
    const data=source?.matrix || (source?.file?.type==='Sheet' && libraryPreviews.sheetPreviewValues(source.file,101,12));
    if(!data?.[0]?.length || data.length<2)return;
    const width=Math.min(12,data[0].length),count=Math.min(100,data.length-1,Math.floor(9500/(width*10)));
    const rows=data.slice(0,count+1).map(row=>Array.from({length:width},(_,i)=>String(row[i]??'').slice(0,160)));
    let output=markdown(rows);
    while(output.length>11200 && rows.length>2){rows.pop();output=markdown(rows);}
    return '**'+source.name+'**\n\n'+output+'\n\nShowing the first '+(rows.length-1)+' rows and '+width+' columns.';
  }

  const compact=(n,prefix='',suffix='')=>prefix+new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(n)+suffix;
  function number(value){
    const clean=value.trim().replace(/^−/,'-').replaceAll(',','').replace(/^[€$£]/,'').replace(/%$/,'');
    return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(clean) && Number.isFinite(+clean) && Math.abs(+clean)<=1e100?+clean:NaN;
  }
  function rich(text,kind){
    return kind==='draft' || text.includes('|') || /^[ \t]*(?:\x60{3}|~{3}|>|#{1,6}\s|[-*+•]\s|(?:\*\*)?\d+[.)]\s)/m.test(text);
  }
  function snippet(language,source,context){
    if(language.toLowerCase()==='draft' && !context?.previewOnly)return scoutDraftPreview(source,context);
    const box=element('div','','scout-snippet');
    const bar=element('div','','scout-snippet-bar');
    const md=/^(md|markdown)$/i.test(language);
    const copy=md?scoutIconButton('Copy Markdown','scoutCopy',()=>{
      const pre=element('pre',source);
      pre.dataset.briqMarkdown='true';
      return copyFormatted(copy,source,pre.outerHTML);
    }):scoutCopyButton('Copy code',()=>source);
    bar.append(element('span',md?'Markdown':language || 'Code'),copy);
    const body=element('pre',source);
    box.append(bar,body);
    return box;
  }
  function append(host,text,kind,sources=[],context){
    // Keep source links next to their block without putting a citation inside
    // a chart value, a checklist label or the text copied from a code sample.
    let cursor=0,sourceIndex=0,lineIndex=0;
    function cite(end){
      if(sourceIndex===sources.length)return;
      while(lineIndex<end)cursor+=lines[lineIndex++].length+1;
      while(sourceIndex<sources.length && sources[sourceIndex].after<cursor)
        host.append(sources[sourceIndex++].link);
    }
    if(kind!=='draft'&&scoutFormat.literal(text)){
      host.append(snippet('json',text,context));
      for(const {link} of sources)host.append(link);
      return;
    }
    const layout=typeof scoutMath!=='undefined' && kind!=='draft' && !sources.length;
    const lines=layout?scoutMath.answerLines(text):text.split('\n');
    if(layout&&scoutMath.formatted(host,lines,appendScoutMarkdown))return;
    if(kind==='draft' && !/^\s*```/m.test(text)){
      host.append(snippet('draft',text.trim(),context));
      cite(lines.length);
      return;
    }

    let start=0;
    function prose(end){
      const part=lines.slice(start,end).join('\n').trim();
      if(part){
        const p=element('p');
        appendScoutText(p,scoutFormat.prose(part));
        host.append(p);
      }
      cite(end);
    }
    const listItem=/^\s*(?:(\d+)[.)]|[-+*•])\s+(?:\[([ xX])\]\s+)?(.+)$/s;
    for(let i=0;i<lines.length;){
      const line=lines[i],fence=scoutFormat.fenced(lines,i);
      if(fence){
        const {end,language,source}=fence;
        prose(i);
        const plot=['chart','bar','table'].includes(language) && scoutFormat.readTable(lines,i+1,language);
        if(plot && plot.end===end)appendData(host,plot);
        else host.append(snippet(language,source,context));
        start=i=end+1;
        cite(start);
        continue;
      }
      const table=scoutFormat.readTable(lines,i,kind);
      if(table){
        prose(i);
        appendData(host,table,context?.citations);
        start=i=table.end;
        cite(start);
        continue;
      }
      if(/^\s*>/.test(line)){
        prose(i);
        const quote=element('blockquote'),parts=[];
        while(i<lines.length && /^\s*>/.test(lines[i]))parts.push(lines[i++].replace(/^\s*> ?/,''));
        appendScoutText(quote,parts.join('\n'));
        host.append(quote);
        start=i;
        cite(start);
        continue;
      }
      const heading=line.match(/^\s*(#{1,6})\s+(.+)/);
      if(heading){
        prose(i);
        const h=element('h'+Math.min(6,heading[1].length+2));
        appendScoutText(h,heading[2]);
        host.append(h);
        start=++i;
        cite(start);
        continue;
      }
      let item=line.match(listItem);
      if(!item){i++;continue;}
      prose(i);
      const stack=[];
      while(item){
        const indent=lines[i].match(/^\s*/)[0].replaceAll('\t','    ').length;
        const ordered=!!item[1],check=item[2]!==undefined;
        while(stack.length && stack.at(-1).indent>indent)stack.pop();
        if(stack.at(-1)?.indent===indent && (stack.at(-1).ordered!==ordered || stack.at(-1).check!==check))stack.pop();
        if(stack.at(-1)?.indent!==indent){
          const list=element(ordered?'ol':'ul');
          if(ordered)list.start=Number(item[1]);
          if(check){
            list.className='scout-local-checks';
            list.setAttribute('aria-label','Checklist for this view only');
            list.title='For this view only. Does not change Tasks.';
          }
          (stack.at(-1)?.list.lastElementChild || host).append(list);
          stack.push({list,indent,ordered,check});
        }
        const list=stack.at(-1).list;
        const li=element('li');
        if(check){
          const label=element('label'),box=element('input'),text=element('span');
          box.type='checkbox';
          box.checked=item[2]!==' ';
          appendScoutText(text,item[3]);
          label.append(box,text);
          li.append(label);
        }else appendScoutText(li,item[3]);
        list.append(li);
        item=lines[++i]?.match(listItem);
      }
      start=i;
      cite(start);
    }
    prose(lines.length);
  }
  // Move a standalone caption into the toolbar. Keep surrounding prose intact.
  function appendData(host,{header,rows,kind},citations){
    const before=host.lastElementChild;
    const caption=before?.matches('h1,h2,h3,h4,h5,h6') || before?.matches('p') &&
      before.firstElementChild?.matches('strong') && before.textContent===before.firstElementChild.textContent;
    const title=caption && !before.querySelector('a') ? before.textContent.trim() : '';
    if(title)before.remove();
    host.append(widget(header,rows,kind,title,citations));
  }

  function tableClipboard(sheet,title){
    // Clone only the rendered cells, never the sort controls or Markdown syntax.
    const table=sheet.cloneNode(true);
    for(const badge of table.querySelectorAll('.scout-citation'))badge.remove();
    table.dataset.briqTable=title;
    table.setAttribute('aria-label',title);
    table.style.cssText='border-collapse:collapse;font:14px Arial,sans-serif';
    for(const th of table.querySelectorAll('th')){
      th.textContent=th.textContent;
      th.removeAttribute('aria-sort');
    }
    for(const cell of table.querySelectorAll('th,td')){
      cell.style.cssText='text-align:left;vertical-align:top;padding:8px 12px;border:1px solid #d4d4d4;color:#202020;background:#fff';
      if(cell.tagName==='TH')cell.style.cssText+=';font-weight:bold;background:#f2f2f2';
    }
    const text=Array.from(table.rows,row=>Array.from(row.cells,c=>c.textContent.replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n');
    return {text,html:table.outerHTML};
  }

  function copyFormatted(control,text,html){
    if(!window.ClipboardItem || !navigator.clipboard?.write)return scoutCopyText(control,text);
    return scoutCopy(control,()=>navigator.clipboard.write([new ClipboardItem({
      'text/html':new Blob([html],{type:'text/html'}),
      'text/plain':new Blob([text],{type:'text/plain'})
    })]).catch(()=>navigator.clipboard.writeText(text)));
  }

  const pastedTables=new WeakMap();
  function largePaste(text){
    return text.length>=2000 || text.split(/\r\n?|\n/,20).length===20;
  }
  function pasteStructured(event){
    const data=event.clipboardData;
    if(!data)return;
    // A copied file can also carry a plain-text or HTML preview. Keep the original.
    if(data.files.length){
      event.preventDefault();
      const names=new Set([...assistantAttachments.values()].map(item=>item.name));
      const files=Array.from(data.files,file=>{
        const stem=file.name.replace(/\.[^.]+$/,'');
        let name=file.name;
        for(let i=2;names.has(name);i++)name=stem+' ('+i+')'+file.name.slice(stem.length);
        names.add(name);
        return name===file.name?file:new File([file],name,{type:file.type,lastModified:file.lastModified});
      });
      return attachScoutUploads(files);
    }
    const html=data.getData('text/html');
    const explicit=data.getData('text/markdown');
    const plain=explicit || data.getData('text/plain');
    // Keep pasted HTML inert. Rebuild cells from text and safe web links only.
    const fragment=document.createElement('template');
    if(html.length<=4000000 && /<table\b|data-briq-markdown/i.test(html))fragment.innerHTML=html;
    function attach(text,title,table,matrix,links=[]){
      if(!text)return;
      const base=title.replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').trim().slice(0,100)||'Markdown';
      const ext=matrix?'.tsv':'.md';
      let name=base+ext;
      for(let n=2;assistantAttachments.has('upload:'+name);n++)name=base+' ('+n+')'+ext;
      event.preventDefault();
      const original=new File([text],name,{type:matrix?'text/tab-separated-values':'text/markdown'});
      if(table)pastedTables.set(original,table);
      attachScoutUploads([{name,readAttachment:()=>({matrix,text:[text,...links].join('\n'),original})}]);
    }
    const table=fragment.content.querySelector('table');
    const width=table?.rows[0]?.cells.length;
    const standalone=table && (table.hasAttribute('data-briq-table') ||
      (fragment.content.querySelectorAll('table').length===1 && fragment.content.textContent.trim()===table.textContent.trim()));
    if(!standalone || table.rows.length<2 || table.rows.length>301 || width<2 || width>30 ||
      table.querySelector('table,[rowspan],[colspan]') || Array.from(table.rows).some(row=>row.cells.length!==width)){
      if(explicit || fragment.content.querySelector('pre[data-briq-markdown]')){
        return attach(plain,plain.match(/^#{1,6} +(.+)/m)?.[1] || 'Markdown');
      }
      if(!largePaste(plain))return;
      if(plain.includes('\t') && plain.length<=512*1024){
        const rows=plain.replace(/\r?\n$/,'').split(/\r?\n/).map(line=>line.split('\t'));
        if(rows.length>1 && rows[0].length>1 && rows.every(row=>row.length===rows[0].length)){
          return attach(plain,'Pasted table',null,rows);
        }
      }
      return;
    }
    const matrix=Array.from(table.rows,row=>Array.from(row.cells,c=>c.textContent.replace(/[\t\r\n]+/g,' ')));
    const sheet=element('table'),links=[];
    function copyContent(target,node){
      if(node.nodeType===3){target.append(node.data);return;}
      if(!node.matches?.('a,b,strong,i,em,code,s,br,u')){target.append(node.textContent);return;}
      const part=element(node.localName);
      if(node.localName==='a'){
        const href=node.getAttribute('href');
        if(!/^https?:\/\//i.test(href)){target.append(node.textContent);return;}
        part.href=href;
        part.target='_blank';
        part.rel='noopener noreferrer';
        links.push(node.textContent+' '+href);
      }
      for(const child of node.childNodes)copyContent(part,child);
      target.append(part);
    }
    for(const row of table.rows){
      const tr=sheet.insertRow();
      for(const cell of row.cells){
        const dest=element(cell.localName);
        for(const child of cell.childNodes)copyContent(dest,child);
        tr.append(dest);
      }
    }
    const title=table.dataset.briqTable?.trim() || table.caption?.textContent.trim() || 'Table';
    attach(matrix.map(row=>row.join('\t')).join('\n'),title,sheet,matrix,links);
  }

  function renderPastePreviews(form,attachments){
    form.querySelector('.scout-markdown-stack')?.remove();
    const stack=element('div','','scout-markdown-stack');
    for(const item of attachments){
      if(largePaste(item.text || ''))continue;
      const sheet=pastedTables.get(item.original);
      if(!sheet && (!item.original || !/\.(md|markdown)$/i.test(item.name)))continue;
      const row=element('div','','scout-markdown-preview');
      const label=sheet?'table':'Markdown';
      const body=sheet?element('div','','scout-data'):element('pre',item.text);
      if(sheet)body.append(sheet);
      body.tabIndex=0;
      const toggle=scoutIconButton('Expand '+label,'expandPreview',()=>{
        const expanded=row.classList.toggle('expanded');
        toggle.setAttribute('aria-expanded',String(expanded));
        setScoutButtonIcon(toggle,(expanded?'Collapse ':'Expand ')+label,expanded?'contract':'expandPreview');
      });
      toggle.setAttribute('aria-expanded','false');
      row.append(body,toggle);
      stack.append(row);
      if(!sheet && item.original.size>item.text.length)item.original.text().then(source=>body.textContent=source);
    }
    if(stack.childElementCount)form.prepend(stack);
  }

  const chartViews=new WeakMap();
  function widget(header,rows,kind,caption,citations=[]){
    const pages=new Map(citations.map(item=>[item.url.split('#')[0],item]));
    const root=element('span','','scout-data');
    const bar=element('span','','scout-data-tools'),body=element('span','','scout-data-body');
    const amounts=scoutFormat.numericColumns(header,rows);
    const columns=header.slice(1).map((name,i)=>({name,values:rows.map(row=>number(row[i+1]))}));
    const numeric=columns.filter(c=>c.values.every(Number.isFinite));
    const canChart=numeric.length>0 && numeric.length<=8 && rows.length>1 && rows.length<=200;
    const values=rows.flatMap(row=>row.slice(1).filter((_,i)=>numeric.includes(columns[i])));
    const prefix=values[0]?.match(/^[€$£]/)?.[0] || '';
    const unitPrefix=values.every(v=>v.startsWith(prefix))?prefix:'';
    const unitSuffix=values.every(v=>v.endsWith('%'))?'%':'';
    const chronological=/^(?:year|date|month|day|quarter|week|time|period|age|hour|yr)s?\b/i.test(header[0]);
    let chart=canChart && numeric.length===columns.length && ['chart','bar'].includes(kind);
    const mode=kind==='bar' || !chronological && rows.some(r=>Number.isNaN(number(r[0])))?'bar':'line';
    const axis=header[0].trim();
    const metric=(numeric.length===1?numeric[0].name:header[1]).trim();
    const fallback=axis && metric && (header.length===2 || numeric.length===1)
      ? metric+' by '+axis : axis?'Comparison by '+axis:'Data table';
    const title=element('span',caption || fallback,'scout-data-title');
    title.title=title.textContent;
    bar.append(title);
    // Keep distinct metrics and all series controls, but don't repeat the title.
    const showLegend=numeric.length>1 || ![metric,fallback].some(label=>label.toLowerCase()===title.textContent.toLowerCase());
    const toggle=button('',()=>{chart=!chart;show();},'icon-button');
    const copy=scoutIconButton('Copy table','scoutCopy',()=>{
      if(!chart){
        const {text,html}=tableClipboard(body.querySelector('table'),bar.firstElementChild.textContent);
        return copyFormatted(copy,text,html);
      }
      // Start the clipboard write within the click, before PNG encoding finishes.
      return scoutCopy(copy,()=>navigator.clipboard.write([new ClipboardItem({
        'image/png':chartSnapshot(root).render()
      })]));
    });
    function attachment(){
      const matrix=[header,...(chart?rows:sorted)].map(row=>row.slice());
      const text=matrix.map(row=>row.join('\t')).join('\n');
      if(!chart){
        const name=header[0]+'.tsv';
        return {name,readAttachment:()=>({matrix,text,original:new File([text],name,{type:'text/tab-separated-values'})})};
      }
      const {title,view,render}=chartSnapshot(root);
      const name=title+'.png';
      return {name,readAttachment:async()=>{
        const original=new File([await render()],name,{type:'image/png'});
        const description=title+' ('+view.mode+' chart). Visible series: '+view.shown.map(s=>s.name).join(', ');
        return {original,matrix,text:description+'\n'+text,fileType:'Chart'};
      }};
    }
    enableScoutChatDrag(body,attachment);
    enableScoutChatDrag(bar,attachment);
    if(canChart && numeric.length===columns.length)bar.append(toggle);
    bar.append(copy);
    root.append(bar,body);
    let sorted=rows,column=-1,dir=1;
    function table(){
      const sheet=element('table'),head=sheet.createTHead().insertRow(),records=sheet.createTBody();
      const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
      const sortLabel=element('label','Sort','scout-table-order');
      const order=element('select');
      sortLabel.append(order);
      order.setAttribute('aria-label','Sort comparison');
      order.add(new Option('Sort',''));
      function sortBy(i,direction){
        column=i;dir=direction;
        const numbers=i>=0&&rows.every(row=>Number.isFinite(number(row[i])));
        sorted=i<0?rows:[...rows].sort((a,b)=>dir*(numbers?number(a[i])-number(b[i]):collator.compare(a[i],b[i])));
        paint();
      }
      order.onchange=()=>sortBy(Math.abs(Number(order.value))-1,Number(order.value)<0?-1:1);
      header.forEach((label,i)=>{
        const th=element('th');
        th.scope='col';
        if(amounts[i])th.classList.add('scout-amount');
        th.setAttribute('aria-label',label);
        order.add(new Option(label+' ↑',String(i+1)));
        order.add(new Option(label+' ↓',String(-i-1)));
        const sort=button(label,()=>sortBy(i,i===column?-dir:1));
        sort.title='Sort by '+label;
        th.append(sort);head.append(th);
      });
      function paint(){
        order.value=column<0?'':String(dir*(column+1));
        for(const [i,th] of Array.from(head.cells).entries())th.setAttribute('aria-sort',i===column?(dir===1?'ascending':'descending'):'none');
        records.replaceChildren(...sorted.map(row=>{
          const tr=element('tr');
          if(scoutFormat.summaryRow(row))tr.classList.add('scout-table-summary');
          for(const [i,value] of row.entries()){
            const cell=element('td');
            cell.dataset.field=header[i];
            if(amounts[i])cell.classList.add('scout-amount');
            appendScoutText(cell,value);
            const link=pages.size&&cell.querySelector(':scope > a:only-child');
            if(link&&link.textContent===cell.textContent&&badgeLink(link,pages)&&
               header.length===2&&!caption&&!canChart)root.classList.add('scout-linked-table');
            tr.append(cell);
          }
          return tr;
        }));
      }
      paint();
      bar.insertBefore(sortLabel,copy);
      body.replaceChildren(sheet);
    }
    function show(){
      bar.querySelector('.scout-table-order')?.remove();
      setScoutButtonIcon(copy,chart?'Copy chart':'Copy table','scoutCopy');
      setScoutButtonIcon(toggle,chart?'View table':'View chart',chart?'sheet':'chart');
      body.classList.toggle('is-plot',chart);
      if(chart)chartViews.set(root,plot(body,header[0],rows.map(r=>r[0]),numeric,mode,unitPrefix,unitSuffix,showLegend));
      else{
        if(kind!=='chart' && kind!=='bar')chartViews.delete(root);
        table();
      }
    }
    show();
    return root;
  }

  const colors=['#4588ff','#f49236','#9669fa','#e354b8','#14b29d','#e2b637','#ef6767','#91a2ba'];
  const svg=(tag,attrs={})=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    return node;
  };
  // The interactive view and shared image use the same scale, marks and labels.
  function drawPlot(graph,w,h,labels,shown,mode,unitPrefix,unitSuffix){
    const all=shown.flatMap(s=>s.values);
    const lo=Math.min(0,...all),hi=Math.max(0,...all);
    const unit=10**Math.max(-100,Math.floor(Math.log10((hi-lo || 1)/5)));
    const step=[1,2,2.5,5,10].map(x=>x*unit).find(x=>x>=(hi-lo || 1)/5);
    const min=Math.floor(lo/step)*step,max=Math.ceil(hi/step)*step || (lo<0?0:step*5);
    const left=w<330?49:65,right=w-12,bottom=h-23,top=14;
    const spacing=(right-left)/(labels.length-(mode==='bar'?0:1));
    const x=i=>left+(i+(mode==='bar'?0.5:0))*spacing;
    const y=n=>bottom-(bottom-top)*(n-min)/(max-min);
    const text=(value,x,y,anchor)=>{
      const t=svg('text',{x,y,'text-anchor':anchor});t.textContent=value;graph.append(t);
    };
    for(let n=0;n<=10 && min+step*n<=max+step*.001;n++){
      const v=min+step*n;
      graph.append(svg('line',{x1:left,x2:right,y1:y(v),y2:y(v),class:'scout-plot-grid'}));
      text(compact(v,unitPrefix,unitSuffix),left-7,y(v)+4,'end');
    }
    const limit=Math.max(2,Math.floor((right-left)/Math.max(39,Math.min(94,Math.max(...labels.map(v=>v.length))*7+10))));
    const stride=Math.ceil((labels.length-1)/(limit-1));
    const ticks=[];
    for(let i=0;i<labels.length-1;i+=stride)ticks.push(i);
    if(ticks.length>1 && labels.length-1-ticks.at(-1)<stride*.7)ticks.pop();
    ticks.push(labels.length-1);
    for(const [i,k] of ticks.entries()){
      const name=labels[k];
      text(name.length>12?name.slice(0,10)+'…':name,x(k),h-5,i===ticks.length-1?'end':i===0?'start':'middle');
    }
    shown.forEach(({values,i},j)=>{
      if(mode==='bar'){
        const width=.78*spacing/shown.length;
        values.forEach((v,k)=>graph.append(svg('rect',{x:x(k)-spacing*.39+j*width,y:Math.min(y(0),y(v)),width:Math.max(.5,width*.92),height:Math.abs(y(v)-y(0)),rx:2,fill:colors[i]})));
      }else{
        const points=values.map((v,k)=>x(k)+','+y(v)).join(' ');
        graph.append(svg('polyline',{points,fill:'none',stroke:colors[i],'stroke-width':2.3,'stroke-linecap':'round','stroke-linejoin':'round'}));
        graph.append(svg('circle',{cx:right,cy:y(values.at(-1)),r:3,fill:colors[i]}));
      }
    });
    return {x,y,spacing,top,bottom};
  }

  function plot(body,axis,labels,series,mode,unitPrefix,unitSuffix,showLegend){
    const legend=element('span','','scout-plot-key'),area=element('span','','scout-plot-area');
    const tip=element('span','','scout-plot-tip');
    tip.hidden=true;
    const graph=svg('svg',{'aria-hidden':true});
    area.tabIndex=0;
    area.setAttribute('role','slider');
    area.setAttribute('aria-label',axis+' values');
    area.setAttribute('aria-valuemin','0');
    area.setAttribute('aria-valuemax',String(labels.length-1));
    area.append(graph,tip);
    body.replaceChildren(area,element('span',axis,'scout-plot-axis'));
    if(showLegend)body.prepend(legend);
    const hidden=new Set();
    const visibleSeries=()=>series.map((s,i)=>({...s,i})).filter(s=>!hidden.has(s.i));
    if(showLegend)series.forEach(({name},i)=>{
      const control=button(name,()=>{
        if(hidden.has(i))hidden.delete(i);
        else if(hidden.size<series.length-1)hidden.add(i);
        control.setAttribute('aria-pressed',String(!hidden.has(i)));
        draw();
      });
      control.style.setProperty('--series',colors[i]);
      control.setAttribute('aria-pressed','true');
      legend.append(control);
    });
    let index=0,select,hover;
    function draw(){
      const w=area.clientWidth,h=area.clientHeight;
      if(!w || !h)return;
      graph.setAttribute('viewBox',[0,0,w,h].join(' '));
      graph.replaceChildren();tip.hidden=true;
      const shown=visibleSeries();
      const {x,y,spacing,top,bottom}=drawPlot(graph,w,h,labels,shown,mode,unitPrefix,unitSuffix);
      const marks=svg('g');
      graph.append(marks);
      select=(k,visible=true)=>{
        index=Math.max(0,Math.min(labels.length-1,k));
        const pos=x(index);
        const entries=shown.map(({i,name,values})=>{
          const row=element('span','');
          row.style.setProperty('--series',colors[i]);
          row.append(element('span',name),element('strong',compact(values[index],unitPrefix,unitSuffix)));
          return row;
        });
        tip.replaceChildren(element('strong',axis+' '+labels[index]),...entries);
        area.setAttribute('aria-valuenow',String(index));
        area.setAttribute('aria-valuetext',Array.from(tip.children,n=>n.innerText||n.textContent).join(', '));
        marks.replaceChildren();
        tip.hidden=!visible;
        if(!visible)return;
        marks.append(svg('line',{x1:pos,x2:pos,y1:top,y2:bottom,stroke:'currentColor',opacity:.45}));
        if(mode==='line')for(const {values,i} of shown)marks.append(svg('circle',{cx:pos,cy:y(values[index]),r:4.5,fill:colors[i],stroke:'var(--bg)','stroke-width':1.7}));
        tip.style.left=Math.max(4,Math.min(w-tip.offsetWidth-4,pos+tip.offsetWidth+16>w?pos-tip.offsetWidth-12:pos+12))+'px';
      };
      hover=event=>select(Math.round((event.clientX-graph.getBoundingClientRect().left-x(0))/spacing));
      select(index,false);
    }
    const resize=new ResizeObserver(draw);
    resize.observe(area);
    area.onpointermove=area.onpointerdown=event=>hover?.(event);
    area.onpointerleave=event=>{if(event.pointerType==='mouse')select?.(index,false);};
    area.onblur=()=>select?.(index,false);
    area.onkeydown=e=>{
      const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:labels.length-1,Escape:index};
      if(!Object.hasOwn(next,e.key))return;
      e.preventDefault();e.stopPropagation();select?.(next[e.key],e.key!=='Escape');
    };
    return ()=>({axis,labels,shown:visibleSeries(),mode,unitPrefix,unitSuffix,showLegend});
  }

  // Snapshot the rendered series before submitting the next turn rebuilds
  // the thread. Never export arbitrary HTML, code fences or tooltip markup.
  function chartImages(message){
    if(message?.role!=='assistant' || message.undone || message.scoutJob || !message.id)return [];
    let entry=Array.from($('assistant-thread').children).find(el=>el.dataset.messageId===message.id);
    if(!entry){
      // A queued follow-up can run with the drawer closed. Rebuild using
      // the normal block parser, so a numeric table alone stays a table.
      const text=scoutReplyBody(message);
      if(!text.includes('|') || message.webCitations?.length)return [];
      entry=document.createDocumentFragment();
      append(entry,text,message.inlineKind);
    }
    const images=[];
    for(const node of entry.querySelectorAll('.scout-data')){
      const snapshot=chartSnapshot(node);
      if(snapshot)images.push(snapshot);
    }
    return images;
  }

  function chartSnapshot(node){
    const view=chartViews.get(node)?.();
    if(!view)return;
    const title=node.querySelector('.scout-data-title').textContent.replace(/\s+/g,' ').slice(0,120);
    const theme=chartThemeTokens();
    return {title,view,render:()=>chartImage(view,title,theme)};
  }

  function chartImage({axis,labels,shown,mode,unitPrefix,unitSuffix,showLegend},title,theme){
    const w=840,h=368,pad=24;
    const frame=svg('svg',{width:w+2*pad,'font-family':'Arial, sans-serif'});
    frame.append(svg('rect',{width:'100%',height:'100%',fill:theme.background}));
    const measure=document.createElement('canvas').getContext('2d');
    function label(text,x,y,size,color,limit,anchor='start'){
      const node=svg('text',{x,y,fill:color,'font-size':size,'text-anchor':anchor});
      node.textContent=text;
      measure.font=size+'px Arial';
      const width=measure.measureText(text).width;
      if(width>limit){
        node.setAttribute('textLength',limit);
        node.setAttribute('lengthAdjust','spacingAndGlyphs');
      }
      frame.append(node);
      return Math.min(width,limit);
    }
    label(title,pad,39,21,theme.text,w);
    let left=pad,top=showLegend?70:46;
    for(const {name,i} of showLegend?shown:[]){
      measure.font='14px Arial';
      if(left>pad && left+30+measure.measureText(name).width>w+pad){left=pad;top+=24;}
      frame.append(svg('rect',{x:left,y:top-7,width:18,height:4,rx:2,fill:colors[i]}));
      left+=label(name,left+25,top,14,theme.text,w-25)+48;
    }
    const graph=svg('g',{transform:'translate('+pad+' '+(top+14)+')',fill:theme.muted,'font-size':12});
    drawPlot(graph,w,h,labels,shown,mode,unitPrefix,unitSuffix);
    for(const line of graph.querySelectorAll('.scout-plot-grid'))line.setAttribute('stroke',theme.split);
    frame.append(graph);
    label(axis,pad+w/2,top+h+39,14,theme.muted,w,'middle');
    frame.setAttribute('height',top+h+60);
    return reportPng(new XMLSerializer().serializeToString(frame));
  }
  return {needsMarketSources,replot,callFormat,callIntent,callResult,callSources,callText,citationPills,pasteStructured,renderPastePreviews,intent,mixedOutput,isData,rich,append,growth,fromSource,markdown,chartImages};
})();
