// Render only verified, completed pairs. No prompts, model outputs or credentials.
const fs=require('node:fs'),path=require('node:path');
const {grade,samples}=require('./scout-audit100.cjs');
const {normalize}=require('./scout-public.cjs');
const root=process.env.SCOUT_EXAM_DIR;
const file=path.join(root,'audit100.jsonl');
const time=fs.statSync(file).mtime.toISOString().slice(0,19).replace('T',' ')+' UTC';
const raw=fs.readFileSync(file,'utf8');
if(!raw.endsWith('\n'))throw Error('Wait for a full row before generating this snapshot.');
const data=grade(samples(root),raw.trim().split('\n').map(JSON.parse),normalize);
const {totals:t,subjects,latency}=data;
const pct=(v,n)=>n?(100*v/n).toFixed(1)+'%':'—';
const count=n=>n.toLocaleString('en-US');
const stat=(label,v,n)=>'<div><small>'+label+'</small><strong>'+pct(v,n)+'</strong>'+count(v)+' / '+count(n)+'</div>';
const rows=Object.entries(subjects).sort(([,a],[,b])=>b.pairs-b.both-(a.pairs-a.both)).map(([key,r])=>{
  const [source,id]=key.split('-');
  const title=id.replaceAll('__',' · ').replaceAll('_',' ');
  const bar=pct(r.both,r.pairs);
  return '<tr data-source="'+source+'" data-misses="'+(r.pairs-r.both)+'"><td><small>'+
    (source==='mmlu'?'MMLU':'BIG-bench')+'</small>'+title+'</td><td>'+r.pairs+'</td><td>'+r.text+'</td><td>'+r.voice+
    '</td><td><div class="bar"><i style="width:'+(r.pairs?bar:'0')+'"></i></div>'+bar+'</td><td>'+r.disagree+'</td><td>'+r.errors+
    '</td><td>'+(r.misses.length?'<details><summary>'+r.misses.length+' missed</summary>'+r.misses.join(', ')+'</details>':'—')+'</td></tr>';
});
console.log('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">');
console.log('<title>Scout · Paired diagnostic</title><style>'+
  ':root{color-scheme:light dark;--ink:light-dark(#12273d,#f3f6fa);--muted:light-dark(#50647a,#b2c0ce);--line:light-dark(#dae2eb,#344150);--blue:light-dark(#1f5fd4,#85b7ff)}'+
  'body{font:15px/1.5 system-ui;margin:4vw auto;padding:0 20px;max-width:1100px;color:var(--ink);background:light-dark(white,#0e1722);font-variant-numeric:tabular-nums}'+
  'small,p{color:var(--muted)}small{display:block;font-size:12px}h1{letter-spacing:-.03em;line-height:1.16;margin:9px 0}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px;border-block:1px solid var(--line);padding:18px 0}strong{display:block;font-size:28px}summary{cursor:pointer;color:var(--blue)}'+
  'main{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:right;padding:10px 8px;border-bottom:1px solid var(--line)}th{white-space:nowrap}td:first-child,th:first-child{text-align:left;min-width:190px}td:first-child{text-transform:capitalize}td:last-child{width:115px;min-width:98px}td:nth-child(5){min-width:125px}.bar{height:6px;background:var(--line);margin-bottom:4px}i{display:block;height:100%;background:var(--blue)}'+
  'label,input,select{margin:4px;font:inherit}input[type=search],select{max-width:90%;border:1px solid var(--line);border-radius:7px;padding:6px}p{max-width:85ch}nav{margin:20px 0}'+
  '</style><body>');
console.log('<small>LOCAL · '+time+' · '+(data.complete?'COMPLETE':'IN PROGRESS')+'</small>'+
  '<h1>Scout across 100 test suites</h1><p>Snapshot of the baseline run. Each question goes through chat and a final voice transcript. This measures response quality after transcription. It excludes live microphone performance, work with external services and later repairs.</p>'+
  '<section>'+stat('Questions paired',t.pairs,data.plannedPairs)+stat('Text correct',t.text,t.pairs)+stat('Transcript correct',t.voice,t.pairs)+stat('Both correct',t.both,t.pairs)+'</section>'+
  '<p>'+count(t.disagree)+' differing answers · '+count(t.errors)+' request errors in paired trials · '+count(data.unpaired)+' unmatched turns. Unmatched turns stay out of the percentages. Each suite has 100 questions planned.</p>'+
  '<p>Median response time in milliseconds was '+latency.text.median+' for text and '+latency.voice.median+' for transcripts. The 95th percentiles were '+latency.text.p95+' and '+latency.voice.p95+'.</p>'+
  '<nav><input aria-label="Search suites" type="search" placeholder="Search suites"><select aria-label="Question source"><option value="">All sources</option><option value="bb">BIG-bench</option><option value="mmlu">MMLU</option></select><label><input type="checkbox">With misses</label></nav>'+
  '<main><table><thead><tr><th>Suite</th><th>Paired</th><th>Text ✓</th><th>Transcript ✓</th><th>Both correct</th><th>Differ</th><th>Errors</th><th>Case IDs</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></main>'+
  '<p>Case IDs are zero-based. A miss means at least one mode failed the exact answer check. Errors count as misses. The diagnostic does not change the earlier 80-suite result or rank products.</p>'+
  '<script>const [q,s,m]=document.querySelectorAll("nav input,nav select");document.querySelector("nav").oninput=()=>{for(const row of document.querySelectorAll("tbody tr"))row.hidden=!!((s.value&&s.value!==row.dataset.source)||(m.checked&&row.dataset.misses==="0")||!row.cells[0].textContent.toLowerCase().includes(q.value.toLowerCase().trim()))}</script></body></html>');
