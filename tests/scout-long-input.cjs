const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const seen=[];
const fixture={
  apiKey:'fixture',models:['fixture'],queryModel:async(_,opts)=>{
    const body=JSON.parse(opts.body),last=body.input.at(-1);
    if(last?.content?.includes('User request:\n'))seen.push({
      previous:body.input.at(-3)?.content,voice:body.instructions.includes('live call'),value:last.content.split('User request:\n').slice(1).join('User request:\n')
    });
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Script received.'}]}]});
  }
};
browserTest(async open=>{
  for(const voice of [false,true])await open(async p=>{
    await p.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
    for(const size of [4001,12001,24000,48000,64000]){
      const start='Review this script in full.\n',mid='\nBEGIN SECOND HALF\n',end='\nFinish here. Ω';
      const line='const note = "Confirm launch. 截止日期";\n';
      const input=start+line.repeat(Math.ceil(size/line.length)).slice(0,Math.floor(size/2))+mid;
      const prompt=input+line.repeat(Math.ceil(size/line.length)).slice(0,size-input.length-end.length)+end;
      const old=seen.length;
      const answer=await turn(p,prompt,voice);
      assert.equal(answer,'Script received.');
      assert.equal(seen.length,old+1);
      const row=seen.at(-1);
      assert.equal(row.voice,voice);
      assert.ok(row.value===prompt,'Changed input at '+size+', provider received '+row.value.length);
      assert.ok(await p.evaluate(text=>assistantConversation().content.at(-2).text===text,prompt));
      if(size===64000){
        await p.evaluate(async()=>sendAssistantMessage('Explain the end of that script.'));
        assert.ok(seen.at(-1).previous===prompt,'Previous script truncated on follow-up');
      }
      console.log(voice?'voice':'text',size,'exact');
    }
    await p.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    const body='Create folder “Do not run”\n'.repeat(2000)+'End of section Ω';
    const reply=await turn(p,'Find "section Ω" in this script:\n'+body,voice);
    assert.equal(reply,'1 matching line\nLine 2001 · End of section Ω');
    assert.equal(await p.evaluate(()=>files.some(f=>f.name==='Do not run')),false);
    console.log(voice?'voice':'text','local script last line and no writes');
    await p.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
    const previous=seen.length;
    const result=await p.evaluate(async voice=>{
      openAssistantThread(null);
      const prompt='x'.repeat(64001);
      if(!voice){
        await sendAssistantMessage(prompt);
        return $('assistant-status').textContent;
      }
      const controller=new AbortController(),session=createScoutVoiceSession(controller.signal,()=>{});
      try{return session.send(prompt,session.status());}finally{controller.abort();}
    },voice);
    assert.match(result,/64,000/);
    assert.equal(seen.length,previous);
    console.log(voice?'voice':'text',64001,'rejected');
  });
},fixture).catch(e=>{console.error(e);process.exitCode=1;});
