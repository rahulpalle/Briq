// Score only the submitted attempt. Never substitute a successful retry or average unrelated suites.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {areas,generate,digest}=require('./bank.cjs'),{variation}=require('./challenge.cjs');
const {models}=require('../arena/pilot.cjs');
const local=['chat','call-transcript','meeting'],online=['chat','call','meeting'];
function index(log,rows,modes,keys='mode'){
  const valid=new Map(rows.map(r=>[r.id,r])),out=new Map();
  assert.equal(valid.size,rows.length);
  for(const t of log){
    const mode=t[keys],k=t.id+'/'+mode,r=valid.get(t.id);
    assert(r&&t.i===r.i&&modes.includes(mode),'Unmatched result');
    assert(!out.has(k),'Repeated attempt');
    assert(!t.inputHash||t.inputHash===(r.inputHash||r.id),'Changed input');
    assert([true,false,null].includes(t.pass));
    if(t.pass)assert(!t.error&&t.answer&&t.answer!==digest(''),'Missing reply');
    out.set(k,t.error?'error':t.pass===null?'review':t.pass?'pass':'miss');
  }
  return out;
}
function count(scores){
  const result={n:scores.length};
  for(const k of ['pass','miss','review','error','missing'])result[k]=scores.filter(v=>v===k).length;
  assert.equal(result.n,result.pass+result.miss+result.review+result.error+result.missing);
  return result;
}
function collect(root){
  const read=(file)=>fs.readFileSync(path.join(root,file),'utf8');
  const json=name=>JSON.parse(read(name+'.json'));
  const lines=name=>fs.existsSync(path.join(root,name+'.jsonl'))?
    read(name+'.jsonl').split('\n').filter(Boolean).map(s=>JSON.parse(s)):[];
  const report={version:1,official:0,areas,models,seeds:{},runs:{},samples:[],arc:[],training:[]};
  if(fs.existsSync(path.join(root,'credits.json'))){
    const {opening,closing,reserve,cap,used}=json('credits');
    assert([opening,closing,reserve,cap,used].every(v=>Number.isFinite(v)&&v>=0));
    assert(opening>=closing&&closing>=reserve&&used<=cap);
    report.credits={opening,closing,reserve,cap,used};
  }
  const application=lines('coverage-retest');
  if(application.length){
    assert.equal(new Set(application.map(t=>t.id)).size,application.length);
    const types=['shared calculator','retrieval','verification','memory','meeting stage','meeting permission'];
    assert(application.every(t=>types.includes(t.mode)));
    report.application=types.map(mode=>{
      const parts=application.filter(t=>t.mode===mode);
      return {mode,pass:parts.filter(t=>t.pass===true&&t.issues?.length===0).length,n:parts.length};
    });
  }
  const abstentions=new Set(['unknown','Unknown','UNKNOWN','Unknown.','unknown.','UNKNOWN.'].map(digest));
  const ids=new Set(),banks={};
  for(const name of ['dev','blind','transfer','varied','validation']){
    const {seed,rows}=json(name);
    assert.deepEqual(rows,name==='varied'?variation(seed):generate(seed));
    for(const t of rows){assert(!ids.has(t.id),'Repeated prompt across splits');ids.add(t.id);}
    report.seeds[name]=seed;
    banks[name]=rows;
  }
  for(const name of ['spoken','spoken-base']){
    if(!fs.existsSync(path.join(root,name+'.json')))continue;
    const {seed,rows}=json(name);
    assert.equal(seed,report.seeds.blind);assert.equal(rows.length,19);
    banks[name]=rows.map((r,i)=>{
      const orig=banks.blind[i];
      assert(orig.id===r.source&&r.i===i&&r.id===digest(r.input)&&orig.target===r.target);
      return {...orig,inputHash:r.id};
    });
  }
  function add(log,bank,modes=local,keys='mode'){
    const rows=banks[bank];if(!rows)return;
    const records=lines(log),results=index(records,rows,modes,keys);
    if(log.startsWith('hosted'))assert(records.every(r=>r.model===models[1]));
    const entries=modes.map(mode=>{
      const status=rows.map(r=>results.get(r.id+'/'+mode)||'missing');
      return {mode,status,...count(status)};
    });
    report.runs[log]={bank,entries};
  }
  for(const name of ['dev','retest','final','recheck'])add(name,'dev');
  for(const name of ['blind','transfer','varied','validation','spoken'])add(name,name);
  banks.replay=require('./regression.cjs').failed(read);
  assert.deepEqual(banks.replay,json('replay').rows);
  report.replaySkills=banks.replay.map(r=>r.i);
  add('replay','replay');
  add('base-replay','spoken-base');
  add('hosted','blind',[...online,'audio']);
  add('peers','blind',models,'model');
  add('hosted-base','spoken-base',['audio']);
  const publicText=read('public.json');
  assert.equal(digest(publicText),'2bca8c66b5ac0eb8cab3abe82541d7db1640081e8c8880a1a092714abf8b9737');
  const all=JSON.parse(publicText).rows;
  assert(all.length===24&&all.every(t=>t.id===digest(t.input)));
  function sample(log,rows,modes){
    const records=lines(log),results=index(records,rows,modes);
    for(const i of new Set(rows.map(r=>r.i))){
      const tasks=rows.filter(t=>t.i===i);
      const entries=modes.map(mode=>{
        const status=tasks.map(t=>results.get(t.id+'/'+mode)||'missing');
        const abstained=i===7?records.filter(r=>r.i===7&&r.mode===mode&&!r.error&&!r.pass&&abstentions.has(r.answer)).length:0;
        return {mode,status,abstained,...count(status)};
      });
      report.samples.push({log,i,manual:log!=='physics'&&tasks.every(r=>r.manual),entries});
    }
  }
  sample('public',all,local);
  sample('public-peer',all.filter(t=>t.i===7),[...online,...models]);
  sample('physics',all.filter(t=>t.i===3),local);
  sample('excerpts',all.filter(t=>t.i===17),local);
  const game=lines('arc-run');
  for(const mode of [...online,...models.slice(0,2)]){
    const turns=game.filter(t=>t.mode===mode);
    assert(turns.length<=6&&turns.every((r,i)=>r.turn===i&&r.model===(mode.includes('/')?mode:models[1])));
    if(turns.length)assert.equal(turns[0].observation,game[0].observation);
    report.arc.push({mode,steps:turns.filter(t=>t.moves).length,turns:turns.length,
      levels:Math.max(0,...turns.map(t=>t.levels||0)),incomplete:turns.some(t=>!!t.error)});
  }
  for(const [original,trained] of [['plain','trained'],['numeric','numeric-trained'],['fresh-plain','fresh-trained']]){
    const pair=[lines(original),lines(trained)];
    for(const a of pair)assert(a.length<=50&&a.every((r,i)=>r.index===i&&typeof r.pass_check==='boolean'));
    const complete=pair.every(a=>a.length===50);
    const results={original,complete,scores:pair.map(a=>a.filter(t=>t.pass_check).length)};
    if(complete){
      assert(pair[0].every((r,i)=>r.topic===pair[1][i].topic));
      results.changes=pair.map((a,j)=>a.filter((t,i)=>t.pass_check&&!pair[1-j][i].pass_check).length);
    }
    report.training.push(results);
  }
  return report;
}
function write(root,out){
  const report=collect(root);
  fs.mkdirSync(out,{recursive:true});
  const output=(file,data)=>fs.writeFileSync(path.join(out,file),data);
  const data=JSON.stringify(report);
  output('results.json',data+'\n');
  output('index.html',fs.readFileSync(path.join(__dirname,'dashboard.html'),'utf8')
    .replace('/* SCORES */null',()=>data.replace(/</g,'\\u003c')));
  const table=[['Study','Area','Case','Route or model','Outcome']];
  for(const [name,{entries}] of Object.entries(report.runs))for(const rec of entries)
    rec.status.forEach((status,i)=>table.push([name,areas[name==='replay'?report.replaySkills[i]:i][1],i+1,rec.mode,status]));
  for(const {log,i,entries} of report.samples)for(const rec of entries)
    rec.status.forEach((status,j)=>table.push([log,areas[i][0],j+1,rec.mode,status]));
  output('attempts.csv',table.map(row=>row.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
  console.log('Diagnostic and sample pairs',table.length-1,'missing',table.filter(t=>t.at(-1)==='missing').length);
}
if(require.main===module)write(...process.argv.slice(2));
module.exports={count,index,collect};
