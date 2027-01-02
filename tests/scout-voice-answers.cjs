const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');

let answer;
const queryModel=async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:answer}]}]});

test(async({page,call,type,wait,shot})=>{
  const panes=call.locator('iframe[data-scout-view]:visible');
  const prompts=[
    ['plain','When is the review?',date=>'The review is on '+date+'.'],
    ['emphasis','When is the next review?',date=>'The next review is on __'+date+'__.'],
    ['ordered','What are our next steps?',date=>'1. Review the plan on '+date+'.\n2. Confirm the release date.'],
    ['headline','What is the plan for the project?',date=>'## Launch plan\nReview the plan on '+date+'.']
  ];
  let day=10;
  for(const count of [0,2,4]){
    if(await panes.count()){
      await type('Close all views');
      await panes.first().waitFor({state:'detached'});
      await wait();
    }
    if(count){
      await type(count===2?'Show tasks and calendar':'Show Home, Calendar, Tasks and Mail');
      await panes.nth(count-1).waitFor();
      await wait();
    }
    for(const [kind,question,reply] of prompts){
      const date='May '+day++;
      answer=reply(date);
      const [speech]=await Promise.all([
        page.waitForRequest(r=>r.url().endsWith('/api/scout-voice') && r.postDataJSON()?.speak?.includes(date)),
        type(question)
      ]);
      await wait();
      await page.waitForFunction(date=>assistantConversation().content.at(-1).text.includes(date),date);
      await page.locator('#scout-voice[data-state=Listening]').waitFor();

      // A saved, spoken answer can still be hidden inside a workspace receipt.
      const plain=kind==='plain'||kind==='emphasis';
      const result=call.locator(plain || count ? '.voice-caption' : '.voice-panel');
      await result.filter({hasText:date}).waitFor();
      assert.equal(await call.locator('.scout-rich-reply:visible').count(),plain?0:1);
      if(kind==='emphasis'){
        assert.equal(await result.locator('strong').innerText(),date);
        assert.doesNotMatch(speech.postDataJSON().speak,/__/);
      }
      if(kind==='ordered')assert.equal(await result.locator('ol li').count(),2);
      if(kind==='headline')await result.getByRole('heading',{name:'Launch plan'}).waitFor();
      assert.equal(await panes.count(),count);
      assert.equal(await call.locator('.scout-live[inert]:visible').count(),0);
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>synchronousTheme.set(theme),theme);
        assert.ok(await result.evaluate(el=>el.clientHeight>0 && el.scrollWidth<=el.clientWidth+1));
        assert.ok((await result.innerText()).includes(date));
        await shot(count+'-'+kind+'-'+theme);
      }
      console.log('PASS',count,'views,',kind,'visible, saved and sent to speech');
    }
  }
},null,{queryModel}).catch(error=>{console.error(error);process.exitCode=1});
