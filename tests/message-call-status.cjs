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
      const code='ERERESIiQzOERFVVVVVVVQ';
      const invite='https://meet.briq.sh/'+code,legacy='https://www.briq.sh/join/'+code;
      const web='https://www.figma.com/design/abc/sample?view=2&mode=design#panel';
      const conversation={id:'texts',name:'Sam Lee',kind:'direct',members:['alex','sam'],last:'Audio call',updated:now};
      const items=[
        {id:'incoming',author:'sam',message:legacy,sent:now-360000},
        {id:'outgoing',author:'alex',message:invite,sent:now-300000},
        {id:'mixed',author:'sam',message:'See you here '+invite,sent:now-240000},
        {id:'other',author:'sam',message:'https://meet.briq.sh.example.org/'+code,sent:now-180000},
        {id:'invalid',author:'sam',message:'https://meet.briq.sh/'+'A'.repeat(22),sent:now-120000},
        {id:'web',author:'alex',message:web,sent:now-100000},
        {id:'web-reply',threadId:'web',author:'sam',message:'Looks good.',sent:now-95000,
          quote:{id:'web',author:'alex',message:web}},
        {id:'invite-reply',threadId:'incoming',author:'alex',message:'Joining soon.',sent:now-90000,
          quote:{id:'incoming',author:'sam',message:legacy}},
        {id:'mixed-reply',threadId:'mixed',author:'alex',message:'Thanks!',sent:now-85000,
          quote:{id:'mixed',author:'sam',message:'See you here '+invite}},
        {id:'1',author:'alex',message:'',sent:now-60000,call:{room:randomUUID(),media:'audio'}},
        {id:'2',author:'alex',message:'',sent:now,call:{room,media:'video'}}
      ];
      const session={user:'alex',name:'Alex Rivera',email:'alex@example.test'};
      const responses={session,bootstrap:{...session,rooms:[conversation]},inbox:{rooms:[conversation]},
        directory:{members:[{id:'sam',name:'Sam Lee'},{id:'alex',name:'Alex Rivera'}]},
        channels:{channels:[]},workspaces:{workspace:'default',workspaces:[{id:'default',kind:'work',name:'Work'}]},
        history:{room:conversation,items,since:now}};
      await page.route('**/api/collab?*',r=>{
        const action=new URL(r.request().url()).searchParams.get('action');
        if(action==='message-link' && r.request().postDataJSON().messageId==='web'){
          assert.deepEqual(r.request().postDataJSON(),{messageId:'web',icon:false});
          return r.fulfill({json:{title:'Briq mobile designs'}});
        }
        return r.fulfill({json:responses[action]||{}});
      });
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
      const message=id=>page.locator('[data-source-message="'+id+'"]');
      assert.equal(await page.locator('.message-meeting-link').count(),2);
      for(const [id,href,sender] of [['incoming',legacy,'Sam Lee'],['outgoing',invite,'You']]){
        const card=message(id).getByRole('link',{name:'Join Briq meeting shared by '+sender});
        assert.equal(await card.getAttribute('href'),href);
        assert.equal(await card.getAttribute('target'),'_blank');
        assert.equal(await card.locator('strong').textContent(),'Briq meeting');
        assert.equal(await card.locator('.invite-action').textContent(),'Join');
      }
      assert.equal(await message('other').locator('.message-web-link strong').textContent(),'meet.briq.sh.example.org');
      const site=message('web').getByRole('link',{name:'Briq mobile designs figma.com'});
      assert.equal(await site.getAttribute('href'),web);
      assert.equal(await site.getAttribute('target'),'_blank');
      await site.locator('img').evaluate(img=>img.decode());
      assert.equal(await site.evaluate(a=>a.querySelector('img').src===workspaceAppIcons['figma.com']),true);
      await page.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async text=>{window.copiedLink=text;}}));
      await message('web').hover();
      await message('web').locator('.message-options-trigger').click();
      await message('web').getByRole('button',{name:'Copy',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.copiedLink),web);
      await page.mouse.move(0,0);
      for(const id of ['mixed','invalid']){
        assert.equal(await message(id).locator('p').textContent(),items.find(m=>m.id===id).message);
      }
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
      assert.equal(await page.locator('.message-meeting-link .invite-action').first().textContent(),'Join');
      assert.equal(browserJoins,0);
      assert.deepEqual(errors,[]);
      await shot('ended');
      const thread=page.locator('.slack-thread');
      for(const [id,href,label,author] of [['web',web,'Briq mobile designs','Alex Rivera'],
        ['incoming',legacy,'Briq meeting','Sam Lee'],['mixed',null,'See you here '+invite,'Sam Lee']]){
        await message(id).hover();
        await message(id).locator('.message-options-trigger').click();
        await message(id).getByRole('button',{name:'Reply',exact:true}).click();
        const quote=thread.locator('blockquote.messages-quote');
        await quote.waitFor();
        if(href){
          const link=quote.getByRole('link');
          assert.equal(await link.getAttribute('href'),href);
          assert.equal(await link.getAttribute('target'),'_blank');
          assert.equal(await quote.locator('.message-quote-author').innerText(),author);
          assert.equal(await link.locator('strong').innerText(),label);
          assert.equal(await link.locator('div span').innerText(),new URL(href).hostname.replace(/^www\./,''));
          assert.ok(await link.locator('.message-call-glyph :is(img,svg)').isVisible());
          if(id==='incoming')assert.equal(await link.locator('.invite-action').innerText(),'Join');
          else assert.ok(await link.locator('.web-link-arrow').isVisible());
          assert.ok(await quote.evaluate(block=>{
            const author=block.querySelector('.message-quote-author').getBoundingClientRect();
            const card=block.querySelector('a').getBoundingClientRect();
            const reply=block.nextElementSibling.getBoundingClientRect();
            const log=block.closest('.slack-log').getBoundingClientRect();
            return log.top<=author.top && author.bottom<=card.top && card.bottom<=reply.top && reply.bottom<=log.bottom;
          }));
        }else assert.equal(await quote.innerText(),author+' · '+label);
        await thread.getByRole('button',{name:'Close',exact:true}).click();
      }
      assert.equal(browserJoins,0);
      assert.deepEqual(errors,[]);
      console.log(theme,'quoted web links, meeting invites and plain-text replies passed');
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
