// Public breadth smoke test. Only the prompt crosses into the browser.
// No dataset-supplied program is executed. Output prediction uses plain strings.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const sources=require('./scout-breadth-sources.json');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=process.env.SCOUT_EXTRA_DATA || path.join(require('node:os').tmpdir(),'scout-breadth');
async function read(name){
  const {url,sha256}=sources[name],file=path.join(dir,name+'.json');
  let rows;
  if(fs.existsSync(file))rows=JSON.parse(fs.readFileSync(file)).rows;
  else{
    const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Error(name+' HTTP '+response.status);
    rows=(await response.json()).rows.map(({row})=>row);
  }
  if(rows.length!==10 || crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')!==sha256)
    throw Error('Unexpected dataset version '+name);
  if(!fs.existsSync(file)){
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file,JSON.stringify({url,rows}));
  }
  return rows.map((row,i)=>format(name,row,i));
}
function format(name,r,i){
  let q=r.question,options=r.choices,key=r.answer;
  if(r.choices?.text){
    q=(r.para?r.para+'\n':'')+(r.question_stem || r.question);
    options=r.choices.text;
    key=r.choices.label.indexOf(r.answerKey);
  }else switch(name){
    case 'sciq':
      options=[r.distractor1,r.distractor2,r.distractor3];
      key=crypto.createHash('sha256').update(q).digest()[0]%4;
      options.splice(key,0,r.correct_answer);
      break;
    case 'boolq':case 'strategy':
      q=(r.passage?r.passage+'\n':'')+r.question;
      options=['Yes','No'];key=r.answer===true?0:1;
      break;
    case 'copa':
      q=r.premise+'\nWhich is the most likely '+r.question+'?';
      options=[r.choice1,r.choice2];key=r.label;break;
    case 'hellaswag':
      q='Choose the most plausible continuation.\n'+r.ctx;
      options=r.endings;key=Number(r.label);break;
    case 'winogrande':
      q='Fill in the blank.\n'+r.sentence;
      options=[r.option1,r.option2];key=Number(r.answer)-1;break;
    case 'race':
      q=r.article+'\n'+r.question;options=r.options;key=r.answer.charCodeAt(0)-65;break;
    case 'aqua':
      options=r.options.map(v=>v.replace(/^[A-E]\)\s*/,''));key=r.correct.charCodeAt(0)-65;break;
    case 'cruxeval':
      return {name,i,input:'Predict the return value of this Python function. Reply only with its Python repr.\n'+r.code+'\nf('+r.input+')',target:r.output};
  }
  if(!q || !Number.isInteger(key) || !options[key])throw Error('Invalid options '+name+' '+i);
  const label=k=>'('+String.fromCharCode(65+k)+')';
  return {name,i,input:q+'\nOptions:\n'+options.map((o,k)=>label(k)+' '+o).join('\n'),target:label(key)};
}
async function assess(open){
  if(require('./scout-benchmark-model.cjs').model!=='local')throw Error('This test uses local inference only.');
  const subset=process.argv.find(v=>v.startsWith('--tasks='))?.slice(8).split(',');
  const names=subset || Object.keys(sources);
  if(new Set(names).size!==names.length || names.some(n=>!Object.hasOwn(sources,n)))throw Error('Unknown or repeated task');
  const cases=[];
  for(const name of names)cases.push(...await read(name));
  const rows=[],requests=new Map(),requestDifferences=[];
  let compared=0;
  for(const voice of [false,true]){
    const scores=new Map();
    for(const {name} of cases)if(!scores.has(name)){
      const row={mode:voice?'voice':'text',name,passed:0,total:0,misses:[],failures:[]};
      rows.push(row);scores.set(name,row);
    }
    let next=0;
    const workers=Number(process.env.SCOUT_WORKERS || 2);
    if(!Number.isInteger(workers)||workers<1||workers>6)throw Error('Invalid worker count');
    await Promise.all(Array.from({length:workers},async()=>{
      while(next<cases.length)await open(async p=>{
        // Compare the loopback request bodies, never persist prompts or headers.
        const packets=[];
        p.on('request',request=>{
          if(new URL(request.url()).pathname==='/api/assistant/reason' && request.method()==='POST')
            packets.push(crypto.createHash('sha256').update(request.postData() || '').digest('hex'));
        });
        for(let k=0;k<50 && next<cases.length;k++){
          const {name,i,input,target}=cases[next++],row=scores.get(name);
          let answer;
          try{answer=await turn(p,input,voice);}
          catch(e){row.failures.push(i);console.error(name,i,e.message.slice(0,100));}
          const key=name+'/'+i;
          const packet=packets.splice(0).join('.');
          if(!voice)requests.set(key,packet);
          else if(requests.get(key)!==packet)requestDifferences.push(key);
          else if(packet)compared++;
          if(answer?.trim()===target)row.passed++;
          else row.misses.push(i);
          if(++row.total===10){
            row.misses.sort((a,b)=>a-b);
            console.error(row.mode,name,row.passed+'/'+row.total);
          }
        }
      });
    }));
  }
  console.log(JSON.stringify({localReasoning:!!process.env.SCOUT_LOCAL_REASONING_PORT,subset,
    matchingLocalRequests:compared,requestDifferences,rows},null,2));
  if(requestDifferences.length)process.exitCode=1;
}
module.exports={format};
if(require.main===module)browserTest(assess).catch(e=>{console.error(e);process.exitCode=1;});
