// Optional text-only fallback for the single-device server. No client-chosen
// endpoint, connector credentials, file context, tool calls or command replay.
function asksForQuantity(text){
  if(/\b(?:explain|show|prove|describe|list|steps|why|code|function|program|justify|write|history|historical|which|when|who)\b/i.test(text))return false;
  const quantities=text.match(/\d+(?:[.,]\d+)*|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|dozen|twice|double|triple)\b/gi);
  if(!quantities?.length)return false;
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
    let prompt;
    try{
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>24000)return reply(413,{error:'Question too long.'});
        chunks.push(chunk);
      }
      ({prompt}=JSON.parse(Buffer.concat(chunks).toString()));
    }catch{return reply(400,{error:'Expected a question.'});}
    if(typeof prompt!=='string' || !prompt.trim() || prompt.length>4000)
      return reply(400,{error:'Send one question of up to 4,000 characters.'});
    const closed=new AbortController();
    const cancel=()=>closed.abort();
    res.once('close',cancel);
    try{
      // Constrain short, single-choice answers at generation time. Never
      // extract a guessed letter from a paragraph that names several options.
      const labels=[...prompt.matchAll(/^\s*\(([A-Z])\)[ \t]+\S/gm)].map(m=>m[1]);
      const choice=labels.length>=2 && labels.every((c,i)=>c.charCodeAt(0)===65+i) &&
        !/\b(?:explain (?:your|why)|justify (?:your|the)|show (?:your|all) work|choose (?:two|all|multiple)|select all|more than one (?:answer|option))\b/i.test(prompt);
      const grammar=choice?'root ::= "(" ['+labels.join('')+'] ")"':undefined;
      const numeric=!choice && !labels.length && asksForQuantity(prompt);
      const system='You are Scout. Answer the user’s standalone question accurately. You have no tools, accounts, or workspace access. Never claim you performed an action. If context is missing, ask. Follow explicit format requests. '+
        (choice?'Choose the correct option. Return only its parenthesized letter.':
         numeric?'Check the quantities and units. Write at most three short equations, then put the numeric result alone on the final line, without units, currency symbols or thousands separators.':
         'Answer directly. For code, preserve syntax and indentation. For factual questions, say when you are uncertain.');
      const response=await query(endpoint,{
        method:'POST',redirect:'error',signal:AbortSignal.any([closed.signal,AbortSignal.timeout(75000)]),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
        body:JSON.stringify({messages:[{role:'system',content:system},{role:'user',content:prompt}],
          temperature:0,grammar,max_tokens:choice?12:numeric?256:1024,stream:false})
      });
      if(!response.ok)throw Error();
      const result=(await response.json()).choices?.[0];
      let text=result?.message?.content?.trim();
      if(!text || result.finish_reason==='length')throw Error();
      if(choice && !labels.some(c=>text==='('+c+')'))throw Error();
      if(numeric){
        const last=text.split('\n').at(-1).trim().replace(/\*\*/g,'');
        const resultLine=last.match(/^(?:(?:final )?(?:answer|result)\s*(?:is|:|=)?\s*)?(?:\\boxed\{)?\$?(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\}?\.?$/i);
        if(resultLine)text=resultLine[1].replaceAll(',','');
      }
      if(!closed.signal.aborted)return reply(200,{text});
    }catch{
      if(!closed.signal.aborted)return reply(503,{error:'The local reasoning model did not finish. Check its connection or retry.'});
    }finally{res.off('close',cancel);}
  };
}
