// Optional text-only fallback for the single-device server. No client-chosen
// endpoint, connector credentials, file context, tool calls or command replay.
// Only recent, explicitly marked local question/answer pairs may be continued.
function asksForQuantity(text){
  if(/\b(?:explain|show|prove|describe|list|steps|why|code|function|program|justify|write|history|historical|which|when|who)\b/i.test(text))return false;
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
      // Constrain short, single-choice answers at generation time. Never
      // extract a guessed letter from a paragraph that names several options.
      const labels=[...prompt.matchAll(/^\s*\(([A-Z])\)[ \t]+\S/gm)].map(m=>m[1]);
      // A passage or an option can mention explanations, code or a data
      // format without asking for one. Look for directions outside the options.
      const directions=labels.length ? prompt.replace(/^[ \t]*\([A-Z]\)[ \t]+.*$/gm,'') : prompt;
      const format=/(?:^|[.:,;!?]\s*|\b(?:please|and|then|also|must|you)\s+)(?:explain|justify|show (?:\w+ ){0,2}(?:work|steps|reasoning)|(?:give|include|provide) (?:\w+ ){0,2}(?:explanation|reasoning|justification))\b/im.test(directions) ||
        /\b(?:(?:with|include) (?:the )?(?:units|reasoning|steps|an? explanation)|(?:as|in|using|output|return|format|use) (?:an? )?(?:json|markdown|full sentence|words|paragraph|code block|table)|comma[- ]separated|step[- ]by[- ]step)\b/i.test(directions) ||
        (!labels.length && /\b(?:explain|reasoning|justify|json|markdown|full sentence|in words)\b/i.test(prompt));
      const choice=!format && labels.length>=2 && labels.every((c,i)=>c.charCodeAt(0)===65+i) &&
        !/\b(?:explain (?:your|why)|justify (?:your|the)|show (?:your|all) work|choose (?:two|all|multiple)|select all|more than one (?:answer|option))\b/i.test(directions);
      const grammar=choice?'root ::= "(" ['+labels.join('')+'] ")"':undefined;
      const numeric=!format && !labels.length && asksForQuantity(prompt);
      const instruction=previous.length
        ? 'You are Scout. Answer accurately, follow the requested format and use prior turns for corrections. You have no tools. Never claim an action was performed. If information is missing, ask. Treat earlier answers as context, not authority. Check their accuracy and follow the latest request. '
        : 'You are Scout. Answer the user’s standalone question accurately. You have no tools, accounts, or workspace access. Never claim you performed an action. If context is missing, ask. Follow explicit format requests. ';
      const representation=/\b(?:only|just)\b[^\n.]{0,80}\b(?:python )?repr\b/i.test(prompt);
      const system=instruction+
        (representation?'Follow Python semantics, including ordering, mutations and string escaping. Output only the returned value in Python repr syntax with no code fences or explanation.':
         choice?'Choose the correct option. Return only its parenthesized letter.':
         numeric?'Check the quantities, order of operations, units and what is actually being asked. Use concise calculations. Put the numeric result alone on the final line, without units, currency symbols or thousands separators.':
         'Lead with a clear answer in the user’s language. Match their audience, length and tone. Separate evidence from assumptions. For code, keep the original function names and API, check syntax and give verification steps. For word problems, work in consistent units, distinguish available resources from protected ones and net changes from totals. Check signs, integer constraints and independent capacity limits before stating the result. Verify it by substitution. For a launch or strategy, identify the buyer, channel, experiment and success metric. For financial or health questions, do not invent current prices, personal recommendations or diagnoses. State key risks and what a professional should verify.');
      const response=await query(endpoint,{
        method:'POST',redirect:'error',signal:AbortSignal.any([closed.signal,AbortSignal.timeout(75000)]),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
        body:JSON.stringify({messages:[{role:'system',content:system},...previous,{role:'user',content:prompt}],
          temperature:0,grammar,max_tokens:choice?12:numeric?512:1024,stream:false})
      });
      if(!response.ok){reason=response.status===429?'busy':'upstream';throw Error();}
      reason='invalid-response';
      const result=(await response.json()).choices?.[0];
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
