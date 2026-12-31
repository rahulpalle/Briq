// Search only records supplied by the caller. No ambient account or provider access.
const scoutKnowledge=(()=>{
  const ignore=new Set('a an the me my our their its for of at with into about and or is are in on can could would you please this that it to from find which what where when why how show search files documents workspace using give make create get check'.split(' '));
  const normalize=value=>String(value||'').normalize('NFKC').toLowerCase();
  const tokens=value=>normalize(value).match(/[\p{L}\p{N}]+/gu)||[];
  function terms(query){
    const words=[...new Set(tokens(query))];
    const meaningful=words.filter(w=>!ignore.has(w));
    return (meaningful.length?meaningful:words).slice(0,32);
  }
  // Expand only established business concepts, never file names used as action targets.
  const concepts=new Map();
  for(const group of [
    'client clients customer customers account accounts','income revenue sales turnover',
    'spend spending expenses costs expenditure','policy policies guidelines handbook',
    'staff employees personnel teammates','owner assignee responsible ownership',
    'renew renewal renewals extension','deadline deadlines due','late overdue delayed',
    'proposal proposals quote quotes estimate','incident outage disruption',
    'roadmap milestones timeline','forecast projections outlook','meeting minutes transcript',
    'decision decisions resolution approved','deal deals opportunity opportunities pipeline',
    'onboarding orientation induction','procedure process runbook workflow',
    'pto vacation holiday leave','retention churn attrition','budget budgets budgeting'
  ]){
    const family=group.split(' ');
    for(const word of family)concepts.set(word,family);
  }
  // Matching an invoice, product identifier or year inside another
  // identifier is misleading. Keep substring matching for ordinary prose.
  const contains=(text,word,getTokens)=>/\p{N}/u.test(word)?getTokens().has(word):text.includes(word);
  const related=(word,set)=>concepts.get(word)?.some(t=>set.has(t));
  // Index visible fields only. Do not flatten arbitrary objects (form answers,
  // sharing tokens, connector settings, comments or cached binary attachments).
  const list=value=>Array.isArray(value)?value:[];
  const scalar=value=>['number','boolean','string'].includes(typeof value)?String(value):'';
  const cell=value=>Array.isArray(value)?value.map(scalar).filter(Boolean).join(', '):scalar(value);
  const line=values=>values.map(cell).filter(Boolean).join(' · ');
  function preview(file){
    if(file.type==='PDF')return [scalar(file.officeExcerpt),...list(file.content?.annotations).map(m=>scalar(m?.text))].join('\n');
    if(file.officeBlob||file.officeExcerpt)return scalar(file.officeExcerpt);
    const value=file.content;
    if(file.type==='Folder'||file.type==='Space')
      return list(file.tasks).filter(t=>t&&!t.trash).map(t=>line([t.title,t.assignee,t.due,t.status,t.description])).join('\n');
    if(file.type==='Note')return [scalar(value),...list(file.note?.items).map(t=>scalar(t?.text))].join('\n');
    if(typeof value==='string')return value;
    if(file.type==='Chat')return list(value).map(m=>typeof m==='string'?m:
      line([m?.author,m?.text,...list(m?.links).map(l=>l?.name)])).join('\n');
    if(file.type==='Doc'&&typeof value?.html==='string')
      return value.html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
        .replace(/<[^>]{1,2048}>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&');
    const table=rows=>list(rows).map(row=>Array.isArray(row)?line(row):scalar(row)).join('\n');
    if(file.type==='Sheet')return Array.isArray(value)?table(value):list(value?.worksheets)
      .filter(s=>s&&!s.hidden).map(s=>[scalar(s.name),table(s.rows)].join('\n')).join('\n');
    if(file.type==='Slide')return list(value).map(slide=>Array.isArray(slide)?
      line([slide[0],slide[1],slide[3],slide[4]?.speakerNotes]):scalar(slide)).join('\n');
    if(file.type==='Database'){
      if(Array.isArray(value))return table(value);
      const fields=list(value?.fields).filter(f=>f&&typeof f.id==='string');
      const records=list(value?.records).filter(r=>r&&!r.trash).map(r=>{
        const values=r.values||{};
        return fields.length?line(fields.filter(f=>f.type!=='relation').map(f=>values[f.id])):line(Object.values(values));
      });
      return [line(fields.map(f=>f.name)),...records].join('\n');
    }
    if(file.type==='Form')return [scalar(value?.description),...list(value?.fields).map(f=>
      line([f?.label,f?.description,f?.options,f?.rows])),...list(value?.questions).map(q=>scalar(q)||scalar(q?.label))].join('\n');
    if(file.type==='Chart')return [scalar(value?.title),...list(value?.pages).map(p=>
      line([p?.name,...list(p?.visuals).map(v=>v?.title)])),table(value?.rows)].join('\n');
    if(file.type==='Drawing'&&Array.isArray(value))return 'Drawing with '+value.length+' strokes.';
    return '';
  }
  function rank(files,query,{contents=true}={}){
    const words=terms(query),phrase=normalize(query).trim();
    const matches=[],freq=new Map();
    for(const file of files){
      if(!file||file.trash||file.assistantChat)continue;
      const name=normalize(file.name),title=new Set(tokens(name));
      const hits=new Map();
      for(const word of words){
        if(title.has(word))hits.set(word,5);
        else if(related(word,title))hits.set(word,1.4);
      }
      if(contents && words.some(w=>hits.get(w)!==5)){
        const text=normalize(preview(file));
        let body;
        for(const word of words){
          if(hits.get(word)===5)continue;
          if(contains(text,word,()=>body??=new Set(tokens(text))))hits.set(word,Math.max(hits.get(word)||0,1));
          else if(!hits.has(word)&&concepts.has(word)&&related(word,body??=new Set(tokens(text))))hits.set(word,0.35);
        }
      }
      for(const word of hits.keys())freq.set(word,(freq.get(word)||0)+1);
      matches.push({file,hits,score:phrase && name===phrase?10000:0});
    }
    for(const row of matches){
      for(const [word,weight] of row.hits)row.score+=weight*Math.log(1+matches.length/freq.get(word));
      if(row.hits.size && row.hits.size===words.length)row.score+=[...row.hits.values()].every(w=>w===1||w===5)?12:2;
    }
    return matches.sort((a,b)=>b.score-a.score || (b.score && (Number(b.file.updated)||0)-(Number(a.file.updated)||0)));
  }
  function compareSources(files,queries){
    if(!Array.isArray(queries)||queries.length<2||queries.length>4)throw Error('Use two to four source queries.');
    const results=[],seen=new Set();
    const missing=[];
    for(const query of queries){
      const found=search(files,query);
      if(!found.total)missing.push(query);
      for(const item of found.items.slice(0,3)){
        const key=JSON.stringify([item.id,item.excerpt]);
        if(!seen.has(key)){seen.add(key);results.push(item);}
      }
    }
    return {items:results,missing};
  }
  function search(files,query,offset=0){
    if(typeof query!=='string'||!query.trim()||query.length>240||!Number.isSafeInteger(offset)||offset<0)
      throw Error('Use a short search and a nonnegative result offset.');
    const matches=rank(files,query).filter(row=>row.score>0);
    const items=matches.slice(offset,offset+8).map(({file})=>({
      id:file.id,name:file.name,type:file.type,updated:file.updated,
      excerpt:excerpt(preview(file),query,500)
    }));
    return {items,total:matches.length,next:offset+items.length<matches.length?offset+items.length:null};
  }
  // Preserve the source header, then select non-overlapping passages in document order.
  function excerpt(text,query,limit){
    if(text.length<=limit)return text;
    if(limit<120)return text.slice(0,limit);
    const words=terms(query);
    const header=Math.min(450,Math.floor(limit/5)),gap='\n[…]\n';
    const width=Math.min(900,limit-header-2*gap.length);
    const rows=[],stride=Math.max(1,Math.floor(width/2));
    // Overlap candidates so a key phrase split at an interval boundary is still readable.
    for(let at=header;at<text.length;at+=stride){
      const part=normalize(text.slice(at,at+width));
      let body;
      const score=words.reduce((n,w)=>n+(contains(part,w,()=>body??=new Set(tokens(part)))?1:concepts.has(w)&&related(w,body??=new Set(tokens(part)))?0.35:0),0);
      if(score)rows.push({at,score});
    }
    if(!rows.length)return text.slice(0,limit-gap.length)+gap;
    const picks=[],count=Math.floor((limit-header-gap.length)/(width+gap.length));
    for(const row of rows.sort((a,b)=>b.score-a.score)){
      if(picks.every(other=>Math.abs(other.at-row.at)>=width))picks.push(row);
      if(picks.length>=count)break;
    }
    picks.sort((a,b)=>a.at-b.at);
    let out=text.slice(0,header),last=header;
    for(const {at} of picks){
      if(last!==at)out+=gap;
      out+=text.slice(at,at+width);
      last=at+width;
    }
    return last<text.length?out+gap:out;
  }
  function taskReport(projects,query,today){
    const date=day=>/^\d{4}-\d\d-\d\d$/.test(day)?day:'';
    const overdue=/\b(overdue|past due|late)\b/i.test(query);
    const dueToday=/\btoday\b/i.test(query);
    const upcoming=/\bupcoming\b/i.test(query);
    const owner=/\bassigned to ([^?.!]+?)(?: today)?[?.!]?$/i.exec(query)?.[1].trim();
    const entries=projects.flatMap(p=>(p.tasks||[]).filter(t=>{
      if(t.trash||t.status==='Done')return false;
      if(owner && normalize(t.assignee)!==normalize(owner))return false;
      const due=date(t.due);
      if(overdue||dueToday||upcoming)return due&&((overdue&&due<today)||(dueToday&&due===today)||(upcoming&&due>today));
      return true;
    }).map(t=>({p,t})));
    return entries.sort((a,b)=>(date(a.t.due)||'9999').localeCompare(date(b.t.due)||'9999'));
  }
  // Deterministic math for model-requested checks. No expression evaluation.
  function calculate({operation,values}){
    if(!Array.isArray(values)||!values.length||values.length>200||!values.every(Number.isFinite))
      throw Error('Use 1–200 finite numeric inputs.');
    let result;
    if(operation==='sum'||operation==='average'){
      result=values.reduce((sum,n)=>sum+n,0)/(operation==='average'?values.length:1);
    }else if(operation==='change_percent'){
      if(values.length!==2||!values[0])throw Error('Provide a nonzero baseline and the new value.');
      result=(values[1]-values[0])/Math.abs(values[0])*100;
    }else if(operation==='forecast'){
      const [initial,added,removed,rate,periods]=values;
      if(values.length!==5||!Number.isInteger(periods)||periods<1||periods>120||rate< -100)
        throw Error('Supply initial balance, periodic inflow, outflow, growth percent and 1–120 whole periods.');
      result=[initial];
      for(let i=0;i<periods;i++)result.push(result.at(-1)*(1+rate/100)+added-removed);
    }else throw Error('Unsupported calculation.');
    if(![result].flat().every(Number.isFinite))throw Error('Calculation overflow.');
    return {operation,values,result};
  }
  return {terms,rank,search,compareSources,excerpt,taskReport,calculate,preview};
})();
if(typeof module!=='undefined' && module.exports)module.exports=scoutKnowledge;
