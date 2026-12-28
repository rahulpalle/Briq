const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'call-card-'));
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',meetingOrigin:null,
    meetingNetworkConfig:{},meetingArchiveDirectory:dir}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  const errors=[];
  try{
    browser=await chromium.launch({channel:'chrome'});
    for(const theme of ['light','dark']){
      const page=await browser.newPage({viewport:{width:1200,height:760},deviceScaleFactor:2});
      page.setDefaultTimeout(16000);
      page.on('pageerror',e=>errors.push(e.stack));
      await page.addInitScript(mode=>{
        if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
        if(window===top)localStorage.setItem('synchronous.theme',mode);
      },theme);
      await page.route('https://**/*',r=>r.abort());
      const room=randomUUID(),secret=randomUUID(),now=Date.now();
      const conversation={id:'texts',name:'Sam Lee',kind:'direct',members:['alex','sam'],last:'Audio call',updated:now};
      const items=[
        {id:'1',author:'alex',message:'',sent:now-60000,call:{room:randomUUID(),media:'audio'}},
        {id:'2',author:'alex',message:'',sent:now,call:{room,media:'video'}}
      ];
      const session={user:'alex',name:'Alex Rivera',email:'alex@example.test'};
      const responses={session,bootstrap:{...session,rooms:[conversation]},inbox:{rooms:[conversation]},
        directory:{members:[{id:'sam',name:'Sam Lee'},{id:'alex',name:'Alex Rivera'}]},
        channels:{channels:[]},workspaces:{workspace:'default',workspaces:[{id:'default',kind:'work',name:'Work'}]},
        history:{room:conversation,items,since:now}};
      await page.route('**/api/collab?*',r=>r.fulfill({json:responses[new URL(r.request().url()).searchParams.get('action')]||{}}));
      await page.goto(origin+'/messages',{waitUntil:'domcontentloaded',timeout:45000});
      await page.locator('.message-list-entry').getByRole('button',{name:'Sam Lee',exact:true}).waitFor();
      // Use the actual local meeting service for attendance, including the last departure.
      async function post(action,data,peer){
        const headers={'content-type':'application/json',origin};
        if(peer)Object.assign(headers,{'x-participant':peer.id,authorization:'Bearer '+peer.token});
        const response=await fetch(origin+'/api/meetings/'+room+'/'+action,{method:'POST',headers,body:JSON.stringify(data)});
        const result=await response.json();
        assert.ok(response.ok,action+' '+result.error);
        return result;
      }
      await post('reserve',{secret});
      const host=await post('join',{name:'Alex',hostKey:secret,start:true});
      let browserJoins=0;
      page.on('request',r=>{if(r.url().endsWith('/join'))browserJoins++;});
      await page.locator('.message-list-entry').getByRole('button',{name:'Sam Lee',exact:true}).click();
      await page.mouse.move(0,0);
      const audio=page.locator('.message-call-card').filter({hasText:'Audio call'});
      const video=page.locator('.message-call-card').filter({hasText:'Video call'});
      const ended=card=>card.getByRole('button',{name:'Ended',exact:true,disabled:true});
      const live=video.getByRole('button',{name:'Join',exact:true,disabled:false});
      await ended(audio).waitFor();
      await live.waitFor();
      async function shot(name){
        if(!process.env.PROOF)return;
        const a=await audio.boundingBox(),b=await video.boundingBox();
        await page.screenshot({path:join(process.env.PROOF,name+'-'+theme+'.png'),animations:'disabled',
          clip:{x:a.x-28,y:a.y-20,width:a.width+56,height:b.y+b.height-a.y+40}});
      }
      await shot('live');
      const failure=page.waitForResponse(r=>r.url().endsWith(room+'/role') && r.status()===503);
      await page.route('**/api/meetings/'+room+'/role',r=>r.fulfill({status:503,json:{}}),{times:1});
      await failure;
      assert.ok(await live.isVisible());
      await post('leave',{},host);
      await ended(video).waitFor();
      assert.ok(await ended(audio).isVisible());
      assert.equal(browserJoins,0);
      assert.deepEqual(errors,[]);
      await shot('ended');
      console.log(theme,'empty audio call, live video call, transient error and automatic Ended passed');
      await page.close();
    }
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
