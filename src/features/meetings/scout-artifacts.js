'use strict';
// The call and the meeting archive use the same public fields and file formats.
// Never include the presenter's source, account, private preview or folder.
const meetingScoutArtifacts=(()=>{
  function draftKind(q){
    const word=q.match(/\b(task|reminder|event|calendar|meeting|appointment|doc(?:ument)?|notes?|spreadsheet|sheet|chart|graph|slides?|deck|presentation|message)\b/i)?.[1].toLowerCase();
    if(/\bmeeting notes?\b/i.test(q)&&!/\b(?:schedule|book)\b/i.test(q))return 'note';
    if(/^(?:please )?(?:schedule|book)\b/i.test(q))return 'event';
    if(/^(?:please )?(?:assign|remind)\b/i.test(q))return 'task';
    return ({task:'task',reminder:'task',event:'event',calendar:'event',meeting:'event',appointment:'event',
      doc:'doc',document:'doc',notes:'note',note:'note',spreadsheet:'sheet',sheet:'sheet',chart:'chart',graph:'chart',
      slides:'slide',slide:'slide',presentation:'slide',deck:'slide',message:'message'})[word];
  }
  function draftDate(q,at){
    const iso=q.match(/\b\d{4}-\d\d-\d\d\b/);
    if(iso)return iso[0];
    const date=new Date(at);
    const day=q.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    if(day){
      const target='sun mon tue wed thu fri sat'.split(' ').indexOf(day[1].slice(0,3).toLowerCase());
      date.setDate(date.getDate()+((target-date.getDay()+7)%7||7));
    }else if(/\btomorrow\b/i.test(q))date.setDate(date.getDate()+1);
    else if(!/\btoday\b/i.test(q))return '';
    return new Date(date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  function followUp(r){
    const lines=[...new Set([...r.decisions,...r.tasks])].slice(-8);
    return lines.map(line=>{
      const split=line.indexOf(' · ');
      const name=line.slice(0,split);
      return line.slice(split+3).replace(/^I(?: will|['’]ll)\b/i,()=>name+' will');
    }).join('\n');
  }
  function defaults(kind,q,r,at=Date.now()){
    if(kind==='email'){
      const explicit=q.match(/\b(?:saying|body:|that says)\s+(.+)$/i);
      const addresses=q.split(/\b(?:saying|body:|that says|about|subject:)\s+/i)[0];
      return {to:(addresses.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig)||[]).join(', '),
        title:q.match(/\bsubject:\s*(.+?)(?=\s+body:|$)/i)?.[1]||'Meeting next steps',
        body:explicit?.[1]||['Hi team,',followUp(r)||'Thanks for meeting today. Please share any updates or next steps with the group.','Thanks!'].join('\n\n')};
    }
    const title=q.match(/["“]([^"”]+)["”]/)?.[1]||q.replace(/^(?:(?:please|could you|can you|would you|create|make|add|draft|write|generate|prepare|build|schedule|book|a|an|new|task|event|calendar|doc(?:ument)?|note|spreadsheet|sheet|slide[s]?|presentation|to|for|called|titled)\s+)+/i,'')
      .replace(/\s+(?:by|on|at|tomorrow|today|with|about)\b.*$/i,'').replace(/^./,v=>v.toUpperCase());
    const summary=followUp(r)||r.highlights.map(v=>v.split(' · ').slice(1).join(' · ')).join('\n');
    let body=q.match(/\b(?:saying|body:|that says)\s+(.+)$/i)?.[1]||summary;
    if(kind==='sheet'){
      const rows=[...r.decisions.map(v=>['Decision',v]),...r.tasks.map(v=>['Action',v])];
      if(!rows.length)rows.push(...r.highlights.map(v=>['Discussion',v]));
      body=['Type\tSpeaker\tDetails',...rows.map(([type,v])=>type+'\t'+v.replace(/[\t\n]/g,' ').replace(' · ','\t'))].join('\n');
    }
    if(kind==='chart'){
      const counts=new Map();
      for(const row of [...r.decisions,...r.tasks]){
        const name=row.split(' · ')[0];
        counts.set(name,(counts.get(name)||0)+1);
      }
      body=[...counts].map(([name,count])=>name+'\t'+count).join('\n');
    }
    if(kind==='message')return {body};
    const data={title:title||'Meeting follow-up',body};
    if(kind==='event'){
      const times=[...q.matchAll(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/gi)].map(([,hour,min,ampm])=>
        +hour>12||+hour<1?'':String(+hour%12+(/pm/i.test(ampm)?12:0)).padStart(2,'0')+':'+(min||'00'));
      Object.assign(data,{date:draftDate(q,at),start:times[0]||'',end:times[1]||'',reminder:''});
    }
    if(kind==='task')Object.assign(data,{due:draftDate(q,at),assignee:q.match(/\bassign(?:ed)? to ([\w.-]+)/i)?.[1]||''});
    return data;
  }
  function draft({messageId:sourceId,draft:d,at}){
    const kind=d.email?'email':d.kind||draftKind(d.question);
    if(!kind||d.status==='Cancelled')return null;
    const data={...defaults(kind,d.question,d.recap,at),...d.fields};
    return {sourceId,kind,data,state:d.status==='Working'?'Unconfirmed':d.status,revision:d.revision};
  }
  // A generated brief or other written deliverable may be delivered as
  // plain chat, without an editor. Skip Q&A, fallback messages and refusals.
  function written(question,answer){
    if(!answer?.trim()||/^(?:sorry\b|i (?:can(?:not|['’]t)|couldn['’]t|need\b|don['’]t|am unable)|please (?:provide|share|specify))/i.test(answer.trim()))return null;
    const match=question.match(/^(?:(?:please|can you|could you|would you|will you)\s+)*(?:create|write|compose|draft|generate|prepare|build|design|make|put together)\s+(?:(?:me|us|an?|the|our|new)\s+)*(.+)/i);
    if(!match)return null;
    const title=match[1].replace(/[.?!]+$/,'').slice(0,100).replace(/^./,v=>v.toUpperCase());
    return {sourceId:crypto.randomUUID(),kind:'doc',data:{title,body:answer},state:'Created'};
  }
  function report({chart,rows,title},sourceId){
    if(!rows.length)return null;
    const tally=new Map();
    for(const [,value] of rows){
      const name=value.split(' · ')[0];
      tally.set(name,(tally.get(name)||0)+1);
    }
    const body=chart?[...tally].map(r=>r.join('\t')).join('\n'):
      ['Type\tSpeaker\tDiscussion',...rows.map(([type,value])=>type+'\t'+value.replace(/[\t\n]/g,' ').replace(' · ','\t'))].join('\n');
    return {sourceId,kind:chart?'chart':'sheet',state:'Created',data:{title:title||(chart?'Decisions and actions by speaker':'Meeting decisions and actions'),body}};
  }
  function presentation(s){
    const kind=s.drawing?'drawing':({slides:'slide',sheet:'sheet',document:'doc',dashboard:'chart'})[s.kind];
    const body=kind==='doc'?s.rows.map(([heading,text])=>heading+'\n'+text).join('\n\n'):undefined;
    return {sourceId:s.id,kind,state:'Presented',data:{title:s.title,presentation:s,body}};
  }
  function stageProcessRows(view){
    return view.blocks.flatMap((group,i)=>group.paths.flatMap(path=>
      path.steps.map((step,j)=>[String(i+1),group.kind,path.label,
        group.kind==='parallel'||path.parallel?'Parallel':String(j+1),step])));
  }
  function cells(v){
    const rows=visualCells(v);
    if(v.sources)rows.push([],...sources(v));
    return rows;
  }
  function sources(v){
    if(!v.sources)return;
    const checked=new Date(v.checkedAt),at=Number.isFinite(+checked)?checked.toISOString():'';
    const status=v.stale?'Last refresh failed':'Snapshot';
    const refs=v.attribution?v.attribution.map(([key,date,indices])=>
      [key,indices.split(', ').map(i=>v.sources[i-1]?.url).filter(Boolean).join(' '),date,at,status]):
      v.sources.map(src=>[src.name,src.url,src.date||'',at,status]);
    return [['Source','URL','Observation date','Retrieved','Status'],...refs];
  }
  function visualCells(v){
    if(v.columns)return [v.columns,...v.rows];
    if(v.panels)return [['Metric','Label','Value','Unit'],...v.panels.flatMap(p=>p.rows.map(([k,n])=>[p.name,k,n,p.unit]))];
    if(v.blocks)return [...(v.proposed?[[v.notice]]:[]),['Stage','Type','Condition','Order','Task'],...stageProcessRows(v)];
    if(v.steps)return [['Step','Description'],...v.steps.map((x,i)=>[i+1,x])];
    return [['Type','Speaker','Discussion'],...(v.items||[])];
  }
  function visual(v,style=v.style){
    if(v.loading||v.example||v.style==='pending'||v.rows?.length===0)return null;
    const title=v.title;
    const base={sourceId:v.id,state:'Presented'};
    if(v.style==='board'){
      const drawing=v.rows.map(([,points])=>({points:JSON.parse(points),width:2,color:'#555555'}));
      return {...base,kind:'drawing',data:{title,presentation:{drawing}}};
    }
    if(['heat','scatter','candles'].includes(style)&&v.columns&&v.rows?.length){
      return {...base,kind:'chart',data:{title,presentation:{style,columns:v.columns,rows:v.rows},sources:sources(v)}};
    }
    if(['pie','donut'].includes(style)&&v.rows?.length&&new Set(v.rows.map(r=>r[2])).size===1){
      const metric=v.rows[0][2]||'Value';
      return {...base,kind:'chart',data:{title,presentation:{metric,style,rows:v.rows.map(([key,n])=>[key,n])},sources:sources(v)}};
    }
    if(v.panels?.length===1){
      const panel=v.panels[0],metric=panel.name+(panel.unit?' ('+panel.unit+')':'');
      return {...base,kind:'chart',data:{title,presentation:{metric,rows:panel.rows,style},
        sources:sources(v)}};
    }
    const rows=cells(v).map(row=>row.map(String));
    return {...base,kind:'sheet',data:{title,presentation:{kind:'sheet',rows}}};
  }
  return {defaults,draftKind,followUp,draft,written,report,presentation,visual,cells};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=meetingScoutArtifacts;
