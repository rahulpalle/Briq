// Only compare completed pairs. Do not assign a rank to a partial run.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {load,validate}=require('../../tests/scout-rematch.cjs');
const peer=require('../../docs/scout-helm-matched.json');
function snapshot(items,raw){
  const seen=[new Map(),new Map()];
  for(const line of raw.split('\n').slice(0,-1)){
    const row=JSON.parse(line);
    assert.equal(row.name,'rematch');
    assert(Number.isInteger(row.i)&&row.i>=0&&row.i<items.length);
    validate(row,items[row.i]);
    const map=seen[Number(row.mode==='voice')];
    assert(!map.has(row.i),'Duplicate attempt');
    map.set(row.i,row);
  }
  const cases=[...seen[0].keys()].filter(i=>seen[1].has(i));
  const rows=[...Object.entries(peer.providers).map(([id,p])=>[id,p.label]),
    ['text','Earlier chat'],['voice','Earlier call transcript']].map(([id,label])=>({
      label,correct:cases.reduce((n,i)=>n+Number(peer.subjects[i%17].correct[id][Math.floor(i/17)]),0)
    }));
  const scout=seen.map((m,j)=>({label:j?'Scout call transcript':'Scout chat',mode:j?'voice':'text',
    correct:cases.filter(i=>m.get(i).pass).length,errors:cases.filter(i=>m.get(i).error).length}));
  const both=cases.filter(i=>seen.every(m=>m.get(i).pass)).length;
  return {attempts:seen[0].size+seen[1].size,n:cases.length,both,scout,rows};
}
function render({attempts,n,both,scout,rows},time){
  const done=n===peer.count;
  const f=x=>x.toLocaleString('en-US'),pct=x=>(x*100/(n||1)).toFixed(2)+'%';
  const bars=arr=>arr.map(r=>'<div class="row '+(r.mode||'')+'"><div>'+r.label+
    '</div><div class="bar"><b style="width:'+pct(r.correct)+'"></b></div><strong>'+
    pct(r.correct)+'</strong><span>'+f(r.correct)+'</span></div>').join('');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    (done?'':'<meta http-equiv="refresh" content="60">')+
    '<title>Scout · Local comparison</title><style>body{color-scheme:light dark;background:Canvas;color:CanvasText;max-width:1000px;margin:42px auto;padding:0 20px;font:16px/1.5 system-ui;font-variant-numeric:tabular-nums}h1{letter-spacing:-.05em;font-size:36px;line-height:1.12;margin:12px 0}h2{font-size:19px;margin:26px 0 12px}small,p,span{color:color-mix(in srgb,CanvasText 72%,Canvas)}.row{display:grid;grid-template-columns:30% 1fr 78px 56px;gap:10px;align-items:center;margin:12px 0;font-size:14px}.text{--bar:#3677e7}.voice{--bar:#13978a}.row strong,.row span{text-align:right}.bar,b{border-radius:5px;height:17px;display:block;background:#8496ae30}b{background:var(--bar,#798fa9)}.bar{position:relative}.bar:after{position:absolute;left:80%;height:21px;top:-2px;content:"";border-left:1px dashed CanvasText}progress{width:100%} @media(max-width:650px){.row{grid-template-columns:1fr 65px 47px}.bar{grid-row:2;grid-column:1/-1}.row{gap:3px}}</style>'+
    '<small>SCOUT &nbsp; / &nbsp; '+(done?'COMPLETE':'IN PROGRESS')+' &nbsp; · &nbsp; '+time+'</small>'+
    '<h1>'+f(n)+' of 1,700 questions paired</h1><progress value="'+attempts+'" max="3400"></progress>'+
    '<p>'+f(attempts)+' / 3,400 app responses. Both modes answered '+f(both)+' correctly. Request errors count as misses ('+scout[0].errors+' chat and '+scout[1].errors+' call).</p>'+
    '<h2>Accuracy on completed pairs</h2>'+bars([...scout,...rows.slice(-2)])+
    '<h2>Historical models on those same questions</h2>'+bars(rows.slice(0,-2).sort((a,b)=>b.correct-a.correct))+
    '<p>Dashed line at 80%. The right column counts correct answers. '+(done?'All 17 subjects are complete.':'Partial results will change. Each question enters the chart once both responses are recorded.')+
    ' Calls begin at the final transcript. Stanford HELM MMLU v1.13.0 used different prompting. These results cannot establish a current provider ranking.</p></html>';
}
async function main(){
  const dir=process.env.SCOUT_EXAM_DIR,file=path.join(dir,'rematch.jsonl');
  const items=await load(process.env.SCOUT_PEER_BASE);
  const dest=path.join(dir,'progress.html');
  let last=-1;
  function emit(){
    const stat=fs.statSync(file);
    if(stat.size===last)return;
    last=stat.size;
    const state=snapshot(items,fs.readFileSync(file,'utf8'));
    const page=render(state,stat.mtime.toISOString().slice(0,19).replace('T',' ')+' UTC');
    fs.writeFileSync(dest+'.tmp',page);
    fs.renameSync(dest+'.tmp',dest);
    console.log(stat.mtime.toISOString(),state.n,state.scout.map(r=>r.correct),state.both);
    return state.n===items.length;
  }
  if(!emit()&&process.argv.includes('--watch')){
    const timer=setInterval(()=>{if(emit())clearInterval(timer)},60000);
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={snapshot,render};
