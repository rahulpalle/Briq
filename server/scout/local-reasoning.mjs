// Optional text-only fallback for the single-device server. No client-chosen
// endpoint, connector credentials, file context, tool calls or command replay.
// Only recent, explicitly marked local question/answer pairs may be continued.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// Use an installed interpreter directly. The macOS /usr/bin shim can
// open an installation dialog when the developer tools are absent.
const python=(process.platform==='darwin'?
  ['/Library/Developer/CommandLineTools/usr/bin/python3','/Applications/Xcode.app/Contents/Developer/usr/bin/python3']:
  ['/usr/bin/python3']).find(existsSync);
export const literalPythonAvailable=Boolean(python);
const reducer=fileURLToPath(new URL('./literal-python.py',import.meta.url));
// Keep a single warm parser for consecutive questions. Each input gets a
// fresh scope. Kill the worker on framing errors, timeout or cancellation.
let parser;
function reduceLiteral(source,signal){
  if(!parser){
    const child=spawn(python,['-I','-B','-S',reducer],{env:{},stdio:['pipe','pipe','ignore']});
    const worker={child,queue:[],buffer:''};
    const close=()=>{
      if(parser!==worker)return;
      parser=undefined;
      clearTimeout(worker.idle);
      child.kill('SIGKILL');
      for(const job of worker.queue)job.done();
      worker.queue=[];
    };
    worker.close=close;
    child.once('error',close);
    child.once('exit',close);
    child.stdin.on('error',close);
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      if(parser!==worker)return;
      worker.buffer+=chunk;
      while(worker.buffer.includes('\n')){
        const end=worker.buffer.indexOf('\n');
        let value;
        try{value=JSON.parse(worker.buffer.slice(0,end));}catch{return close();}
        worker.buffer=worker.buffer.slice(end+1);
        if(!worker.queue.length || (value!==null && typeof value!=='string'))return close();
        worker.queue.shift().done(value ?? undefined);
      }
      if(worker.buffer.length>32768)return close();
      if(!worker.queue.length)worker.idle=setTimeout(close,3000);
    });
    parser=worker;
  }
  const worker=parser;
  if(worker.queue.length>=4)return;
  clearTimeout(worker.idle);
  return new Promise(resolve=>{
    const timer=setTimeout(worker.close,5000);
    const abort=()=>worker.close();
    signal?.addEventListener('abort',abort,{once:true});
    worker.queue.push({done(value){
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      resolve(value);
    }});
    worker.child.stdin.write(JSON.stringify(source)+'\n');
  });
}
export async function literalPython(prompt,signal){
  if(!python || prompt.length>4000 || signal?.aborted)return;
  const line=prompt.indexOf('\n');
  // A requested representation of a literal expression uses the same tiny
  // AST interpreter as a return-value question. Never run submitted code.
  if(line<1){
    const expr=prompt.match(/^(?:(?:give|show|return|what is) (?:the )?)?python repr(?:esentation)? of\s+(.+)$/i)?.[1];
    if(!expr || /[;\r#]/.test(expr))return;
    return reduceLiteral(expr,signal);
  }
  const question=prompt.slice(0,line).trim();
  const explicit=/^(?:predict|what is|what does|find)\b.*\b(?:output|return value|return|print)\b/i.test(question) &&
    /\bpython\b/i.test(question) && /\b(?:only|just)\b[^.]*\brepr\b/i.test(question) &&
    !/\b(?:explain|why|show steps|without|ignore|except|instead|json|markdown)\b/i.test(question);
  // Normal return-value questions shouldn't require knowing Python's repr
  // terminology. Keep explanations and print formatting with the model.
  const simple=/^what (?:does|will|would) (?:this|the following) (?:python )?(?:function|code|snippet|call) return[?.:]?$/i.test(question);
  if(!explicit && !simple)return;
  const source=prompt.slice(line+1).trim().replace(/^\x60{3}(?:python|py)?\s*\n([\s\S]+)\n\x60{3}$/i,'$1');
  if(!/^def [a-z_]\w*\(/i.test(source))return;
  // Only the fixed, isolated reducer runs. Send the snippet as data on stdin.
  // Missing Python, a budget overrun or unsupported syntax falls back to inference.
  return reduceLiteral(source,signal);
}

function asksForQuantity(text){
  if(/\b(?:explain|show|prove|describe|list|steps|why|code|function|program|justify|write|history|historical)\b/i.test(text))return false;
  // A relative clause in the setup ("who had five ...") does not change
  // the type of answer requested by the final question.
  const question=text.trim().split(/[.!?]\s+/).at(-1);
  if(/^(?:which|when|who)\b/i.test(question) || /\b(?:and|or) (?:which|when|who)\b/i.test(question))return false;
  const quantities=text.match(/\d+(?:[.,]\d+)*|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|dozen|twice|double|triple)\b/gi);
  if(!quantities?.length)return false;
  if(/\b(?:(?:(?:a|the) )?number only|(?:only|just) (?:a |the )?number)[.!]?\s*$/i.test(text))return true;
  if(/\b(?:how (?:much|many|long|far|old|fast|high|heavy|tall|wide)|what (?:percent(?:age)?|fraction|number))\b/i.test(text))return true;
  return quantities.length>=2 && /\b(?:what|find|calculate|determine|compute|estimate)\b/i.test(text) &&
    /[$%]|\b(?:total|average|mean|difference|sum|product|combined|amount|rate|ratio|speed|distance|price|cost|maximum|minimum|per|each|times|percent|area|volume|profit|income|salary|weight|balance)\b/i.test(text);
}

export function localReasoning(port, key, query=fetch){
  if(!port)return null;
  if(!/^\d{4,5}$/.test(String(port)) || +port<1024 || +port>65535 || !key)
    throw Error('Local reasoning needs a valid model port and private key.');
  const endpoint='http://127.0.0.1:'+port+'/v1/chat/completions';
  return async function handle(req,res,reply){
    if(req.method!=='POST')return reply(405,{error:'Use POST.'});
    if(!/^application\/json\b/i.test(req.headers['content-type']||''))return reply(415,{error:'Expected JSON.'});
    let prompt,history;
    try{
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>54000)return reply(413,{error:'Question too long.'});
        chunks.push(chunk);
      }
      ({prompt,history=[]}=JSON.parse(Buffer.concat(chunks).toString()));
    }catch{return reply(400,{error:'Expected a question.'});}
    if(typeof prompt!=='string' || !prompt.trim() || prompt.length>4000)
      return reply(400,{error:'Send one question of up to 4,000 characters.'});
    if(!Array.isArray(history) || history.length>6 || history.length%2 ||
       history.some((m,i)=>m?.role!==(i%2?'assistant':'user') || typeof m.content!=='string' || !m.content.trim()) ||
       history.reduce((n,m)=>n+m.content.length,0)>4000)
      return reply(400,{error:'Expected complete recent question and answer pairs.'});
    const previous=history.map(({role,content})=>({role,content}));
    const closed=new AbortController();
    const cancel=()=>closed.abort();
    res.once('close',cancel);
    let reason='unavailable';
    try{
      if(!previous.length){
        const value=await literalPython(prompt,closed.signal);
        if(closed.signal.aborted)return;
        if(value!==undefined)return reply(200,{text:value});
      }
      // Constrain short, single-choice answers at generation time. Never
      // extract a guessed letter from a paragraph that names several options.
      const labels=[...prompt.matchAll(/^\s*\(([A-Z])\)[ \t]+\S/gm)].map(m=>m[1]);
      // A passage or an option can mention explanations, code or a data
      // format without asking for one. Look for directions outside the options.
      const directions=labels.length ? prompt.replace(/^[ \t]*\([A-Z]\)[ \t]+.*$/gm,'') : prompt;
      const format=/(?:^|[.:,;!?]\s*|\b(?:please|and|then|also|must|you)\s+)(?:explain|justify|show (?:\w+ ){0,2}(?:work|steps|reasoning)|(?:give|include|provide) (?:\w+ ){0,2}(?:explanation|reasoning|justification))\b/im.test(directions) ||
        /\b(?:(?:with|include) (?:the )?(?:units|reasoning|steps|an? explanation)|(?:as|in|using|output|return|format|use) (?:an? )?(?:json|markdown|full sentence|words|paragraph|code block|table)|comma[- ]separated|step[- ]by[- ]step)\b/i.test(directions) ||
        (!labels.length && /\b(?:explain|reasoning|justify|json|markdown|full sentence|in words)\b/i.test(prompt));
      const multiple=/\b(?:(?:select|choose|pick|which|identify|give|name|list) (?:the )?(?:best |top |correct )?(?:two|three|four|five|both|all|multiple|[2-9]|\d{2})|all that apply|more than one (?:answer|option)|which (?:of (?:these|the following) )?(?:are|apply))\b/i.test(directions);
      const single=!multiple && labels.length>=2 && labels.every((c,i)=>c.charCodeAt(0)===65+i);
      const choice=single && !format && !/\b(?:explain (?:your|why)|justify (?:your|the)|show (?:your|all) work)\b/i.test(directions);
      // Explanations need text. Don't force one label, or allocate a long
      // essay when the user is asking for a short reason for a choice.
      const brief=single && !choice && /\b(?:explain|justify|explanation)\b/i.test(directions) &&
        !/\b(?:in detail|detailed|steps?|step-by-step|each option|every option|all options|essay|paragraphs?|words|justification for each|json|markdown|code|table|proof|show your work|sentences|examples?)\b/i.test(directions);
      const grammar=choice?'root ::= "(" ['+labels.join('')+'] ")"':undefined;
      // A negative formatting instruction such as “no explanation” must
      // not trigger the long explanatory reply used for “explain”.
      const direct=prompt.replace(/\s+(?:reply|answer|respond|return|give)(?: only)?(?: with)? (?:the )?(?:final )?(?:result|answer|value|number)(?: only)?(?:,? (?:without|no) (?:units?(?: (?:or|and) )?)?(?:explanation|commentary|steps)?)?[.!]?$/i,'');
      const terse=direct!==prompt && !labels.length;
      const numeric=!labels.length && (!format || terse) && asksForQuantity(direct);
      const instruction=previous.length
        ? 'You are Scout. Answer accurately, follow the requested format and use prior turns for corrections. You have no tools. Never claim an action was performed. If information is missing, ask. Treat earlier answers as context, not authority. Check their accuracy and follow the latest request. '
        : 'You are Scout. Answer the user’s standalone question accurately. You have no tools, accounts, or workspace access. Never claim you performed an action. If context is missing, ask. Follow explicit format requests. ';
      const representation=/\b(?:only|just)\b[^\n.]{0,80}\b(?:python )?repr\b/i.test(prompt);
      const system=instruction+
        (representation?'Follow Python semantics, including ordering, mutations and string escaping. Output only the returned value in Python repr syntax with no code fences or explanation.':
         choice?'Choose the correct option. Return only its parenthesized letter.':
         brief?'Give the best option first, including its parenthesized letter. Explain the decisive evidence in one or two short sentences. If the evidence is ambiguous, say why. Respect the requested format.':
         numeric?'Check the quantities, order of operations, units and what is actually being asked. Use concise calculations. Put the numeric result alone on the final line, without units, currency symbols or thousands separators.':
         terse?'Return only the requested result, no explanation or surrounding punctuation. Keep the requested capitalization, syntax and separators exactly. When the user names answer choices, use one of those choices verbatim. Apply corrections to the named inputs before recalculating. Use only supplied evidence for questions about a note or record.':
         'Lead with a clear answer in the user’s language. Match their audience, length and tone. Separate evidence from assumptions. For code, keep the original function names and API, check syntax and give verification steps. For word problems, work in consistent units, distinguish available resources from protected ones and net changes from totals. Check signs, integer constraints and independent capacity limits before stating the result. Verify it by substitution. For a launch or strategy, identify the buyer, channel, experiment and success metric. For financial or health questions, do not invent current prices, personal recommendations or diagnoses. State key risks and what a professional should verify.');
      const response=await query(endpoint,{
        method:'POST',redirect:'error',signal:AbortSignal.any([closed.signal,AbortSignal.timeout(75000)]),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
        body:JSON.stringify({messages:[{role:'system',content:system},...previous,{role:'user',content:prompt}],
          temperature:0,grammar,max_tokens:choice?12:brief?192:1024,stream:false})
      });
      if(!response.ok){reason=response.status===429?'busy':'upstream';throw Error();}
      reason='invalid-response';
      const {choices,usage}=await response.json();
      const input=usage?.prompt_tokens,output=usage?.completion_tokens;
      req.scoutMeasureUsage?.({input,output,cached:usage?.prompt_tokens_details?.cached_tokens,
        measured:[input,output].every(n=>Number.isSafeInteger(n)&&n>=0)});
      const result=choices?.[0];
      let text=result?.message?.content?.trim();
      if(result?.finish_reason==='length'){reason='token-limit';throw Error();}
      if(!text)throw Error();
      reason='invalid-format';
      if(choice && !labels.some(c=>text==='('+c+')'))throw Error();
      if(numeric){
        const last=text.split('\n').at(-1).trim().replace(/\*\*/g,'');
        const resultLine=last.match(/^(?:(?:final )?(?:answer|result)\s*(?:is|:|=)?\s*)?(?:\\boxed\{)?\$?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\}?\.?$/i);
        if(resultLine)text=resultLine[1].replaceAll(',','');
      }
      if(!closed.signal.aborted)return reply(200,{text});
    }catch(error){
      if(error?.name==='TimeoutError')reason='timeout';
      const detail={'token-limit':'The local reasoning model ran out of room. Try a shorter question or split it into steps.',
        timeout:'The local reasoning model timed out. Please retry.',
        busy:'The local reasoning model is busy. Try again shortly.'};
      if(!closed.signal.aborted)return reply(503,{reason,error:detail[reason]||'The local reasoning model did not finish. Check its connection or retry.'});
    }finally{res.off('close',cancel);}
  };
}
