const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {join}=require('node:path');
const pages=['Mail','CRM','Calendar','Tasks'];
async function test(){
  const preview=spawn(process.execPath,['tests/scout-live-mail-preview.mjs'],{
    stdio:['ignore','pipe','inherit'],env:{...process.env,PREVIEW_PORT:0}
  });
  const errors=[],writes=[],geometry=new Set();
  let browser,page,utterance,checked=0;
  const queued=[];
  const shot=async name=>{
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,'views-'+name+'.png')});
  };
  try{
    const url=await new Promise((ok,fail)=>{
      preview.stdout.once('data',d=>ok(String(d).trim()));
      preview.once('exit',()=>fail(Error('Preview stopped')));
    });
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'dark',reducedMotion:'reduce'});
    page.setDefaultTimeout(90000);
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message);});
    await page.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==new URL(url).origin)return route.abort();
      if(u.pathname==='/api/scout-voice'){
        const payload=req.postDataJSON();
        if(payload.audio)return route.fulfill({json:{text:queued.shift()||utterance}});

      }
      if(u.pathname.startsWith('/api/accounts/')&&req.method()==='POST')writes.push(u.pathname);
      return route.continue();
    });
    await page.addInitScript(()=>{
      if(self!==top)return;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=type=>this.port.onmessage({data:{type,audio:new Int16Array(4000)}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
    await page.getByText('Preview fullscreen Mail').waitFor();
    await page.evaluate(()=>{
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      synchronousTheme.set('dark');
      document.querySelector('#scout-voice header button[style]')?.remove();
    });
    const call=page.locator('#scout-voice');
    const pane=name=>call.locator('iframe[data-scout-view="'+name+'"]').contentFrame();
    const mail=pane('Mail');
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await call.locator('.voice-full').click();
    await page.locator('#scout-voice[data-view=Fullscreen]').waitFor();
    const parent=page.url();
    assert.equal(new URL(parent).pathname,'/call');
    const type=text=>call.evaluate((d,value)=>{
      const form=d.querySelector('footer form');form.querySelector('input').value=value;form.requestSubmit();
    },text);
    const voice=async text=>{
      utterance=text;
      await page.evaluate(()=>{clip('start');clip('end');});
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state!=='Transcribing');
    };
    const ready=async expected=>{
      await page.waitForFunction(order=>{
        const all=[...document.querySelectorAll('.scout-live iframe')].filter(f=>!f.hidden)
          .sort((a,b)=>Number(a.dataset.slot)-Number(b.dataset.slot));
        return all.length===order.length && all.every((f,i)=>f.dataset.scoutView===order[i] &&
          f.contentDocument?.readyState==='complete' && f.contentDocument.querySelector('body.workspace-shell.scout-pane .pane-head'));
      },expected,{timeout:120000});
    };
    const verify=async (expected,command,spoken=false)=>{
      if(command)await (spoken?voice:type)(command);
      await ready(expected);
      const actual=await page.evaluate(()=>{
        const surface=document.querySelector('.scout-live'),box=surface.getBoundingClientRect();
        const frames=[...surface.querySelectorAll('iframe')];
        const visible=frames.filter(f=>!f.hidden).sort((a,b)=>a.dataset.slot-b.dataset.slot);
        const errors=[];
        if(document.querySelector('#scout-voice > header .live-views,#scout-voice > header [aria-controls="live-picker"]') ||
           /\d+ (views?|of \d+)/.test(document.querySelector('#scout-voice > header').innerText))errors.push('Unexpected view count');
        if(frames.length>4)errors.push('More than four mounted');
        let area=0;
        const rects=[];
        for(const f of visible){
          const r=f.getBoundingClientRect(),d=f.contentDocument;
          const name=f.dataset.scoutView;
          const reader=name==='Mail'&&d.querySelector('.comm-mail-surface.drill .comm-reader-actions');
          const head=reader||d.querySelector('.pane-head');
          if(!reader && Math.abs(head.getBoundingClientRect().top)>1){
            const positions=[];
            for(let a=head;a;a=a.parentElement)positions.push([a.tagName,a.className,a.getBoundingClientRect().top]);
            errors.push(name+' toolbar offset '+JSON.stringify(positions));
          }
          if(r.width<280||r.height<145||r.left<box.left-1||r.right>box.right+1||r.top<box.top-1||r.bottom>box.bottom+1)errors.push(name+' outside frame');
          area+=r.width*r.height;
          for(const previous of rects){
            if(r.left<previous.right && r.right>previous.left && r.top<previous.bottom && r.bottom>previous.top)errors.push('Overlapping views');
          }
          rects.push(r);
          if(d.documentElement.dataset.theme!==document.documentElement.dataset.theme)errors.push(name+' wrong theme');
          const labels=[];
          for(const b of head.querySelectorAll('button')){
            if(!b.offsetWidth || b.closest('[popover]'))continue;
            const rect=b.getBoundingClientRect();
            if(rect.left<-.5 || rect.right>f.clientWidth+.5)errors.push(name+' clipped '+b.ariaLabel);
            if(!b.ariaLabel && !b.title && !b.innerText.trim())errors.push(name+' unnamed control');
            labels.push(b.ariaLabel||b.title);
          }
          if(labels.length<3)errors.push(name+' missing actions '+labels);
        }
        const gap=parseFloat(getComputedStyle(surface).gap);
        if(gap!==10)errors.push('Unexpected card spacing');
        for(const f of visible){
          if(getComputedStyle(f).borderRadius!=='16px')errors.push('Missing card corners');
          if(f.contentDocument.querySelector('.pane-name svg'))errors.push('Unexpected icon in title');
        }
        // Check the usable area, excluding the gutters. The primary card in
        // the three-pane layout spans both rows and has no horizontal gap.
        let expectedArea=box.width*box.height;
        if(visible.length===2)expectedArea-=gap*(surface.classList.contains('stacked')?box.width:box.height);
        if(visible.length===3)expectedArea-=gap*(box.height+rects[1].width);
        if(visible.length===4)expectedArea=(box.width-gap)*(box.height-gap);
        if(Math.abs(area-expectedArea)>box.width+box.height)errors.push('Unused grid slot');
        if(document.querySelector('#scout-voice footer').getBoundingClientRect().top<box.bottom-.5)errors.push('Footer overlap');
        return {errors,seen:visible.map(f=>f.dataset.scoutView)};
      });
      for(const issue of actual.errors)if(!geometry.has(issue)){geometry.add(issue);console.error(command,issue);}
      assert.deepEqual(actual.seen,expected);
      assert.equal(page.url(),parent);
      checked++;
    };
    // Capture both voice turns synchronously, before the first transcript
    // is available. The second turn must extend the current layout.
    await openPicker();
    const picker=call.locator('.live-picker');
    const choices=await page.evaluate(()=>scoutLiveViews.choices);
    assert.equal(await picker.locator('.live-choice button[aria-pressed=false]').count(),choices.length);
    assert.equal(await picker.locator('.live-choice svg').count(),choices.length);
    await picker.getByRole('button',{name:'Add Calendar',exact:true}).click();
    await ready(['Calendar']);
    await openPicker();
    await picker.getByRole('button',{name:'Mail',exact:true}).click();
    await ready(['Calendar','Mail']);
    await call.locator('.live-close').click();
    await call.locator('.scout-live').waitFor({state:'detached'});
    await dismissPicker();
    queued.push('Open mail','Now open calender in splitscreen');
    await page.evaluate(()=>{clip('start');clip('end');clip('start');clip('end');});
    await verify(['Mail','Calendar']);
    await mail.locator('[data-id="mail1"]').first().waitFor();
    await pane('Calendar').locator('.fc-list-event').first().waitFor();
    await shot('mail-calendar');
    await verify(['Mail','Calendar','Bots'],'Open bots in split screen',true);
    const bots=pane('Bots');
    await bots.getByRole('button',{name:'Search agents',exact:true}).click();
    await bots.locator('.automation-search:visible').waitFor();
    await bots.getByRole('button',{name:'Search agents',exact:true}).click();
    await shot('mail-calendar-bots');
    await verify(['Mail','Calendar','Bots','Tasks'],'Open tasks alongside it');
    await verify(['Mail','Calendar','Bots','Tasks'],'Open agents in split screen');
    await verify(['Mail','Calendar','Bots','Tasks'],'Open CRM in split screen');
    await call.locator('.voice-caption').filter({hasText:'four views'}).waitFor();
    await verify(['Mail','Calendar','Bots'],'Close tasks');
    await verify(['Mail','Bots'],'Close calendar',true);
    await page.setViewportSize({width:390,height:844});
    await verify(['Mail','Bots']);
    await shot('mail-bots-mobile');
    await page.setViewportSize({width:1440,height:900});
    await verify(['Mail'],'Keep only Mail');
    await verify(['Mail','Bots'],'Can you open agents side-by-side?');
    await verify(['Mail','Calendar'],'Open Mail, then open Calendar in split screen',true);
    await page.evaluate(()=>synchronousTheme.set('light'));
    await verify(['Calendar','Bots'],'Show Calendar and Bots');
    await shot('calendar-bots-light');
    await page.evaluate(()=>synchronousTheme.set('dark'));
    await type('Back to the call');
    await call.locator('.scout-live').waitFor({state:'detached'});
    console.log('PASS rapid voice, typed and spoken native Mail, Calendar, Bots splits, search and capacity');
    await verify(['Mail'],'Show me my inbox',true);
    await mail.locator('[data-id="mail1"]').first().waitFor();
    await shot('1-dark');
    await verify(pages.slice(0,2),'Add CRM',true);
    await pane('CRM').getByText('Noah Park',{exact:true}).first().click();
    await pane('CRM').locator('.crm-detail').waitFor();
    await shot('2-dark');
    await verify(pages.slice(0,3),'Also show my calendar',true);
    await pane('Calendar').locator('.fc-list-event').first().waitFor();
    await shot('3-dark');
    await verify(pages,'Add tasks',true);
    await shot('4-dark');
    const reply=expected=>page.waitForFunction(value=>{
      const m=assistantConversation()?.content?.at(-1);
      return m?.role==='assistant'&&m.text===value;
    },expected,{timeout:15000});
    await voice('What is 18% of 2400?');
    await reply('432');
    // The first real turn saves /chat/new. View commands must stay on that thread.
    const threadId=await page.evaluate(()=>assistantConversation().id);
    assert.equal(await page.evaluate(()=>workspaceNavigation.currentParams().get('chat')),threadId);
    assert.equal(page.url(),parent);
    await type('Double that');
    await reply('864');
    await ready(pages);
    console.log('PASS full-screen spoken question and typed follow-up with four views open');
    console.log('PASS simulated speech 1 → 2 → 3 → 4');
    await page.evaluate(()=>{for(const f of document.querySelectorAll('.scout-live iframe'))f.contentWindow.keepView=f.dataset.scoutView;});
    for(const theme of ['dark','light']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await page.waitForTimeout(600);
      for(let i=1;i<=4;i++){
        for(let j=1;j<=4;j++){
          await verify(pages.slice(0,i),'Show '+i+' views');
          await verify(pages.slice(0,j),'Switch to '+j+' screens');
          if(theme==='light'&&i===4)await shot(j+'-light');
        }
      }
      for(const key of pages){
        const order=[key,...pages.filter(p=>p!==key)];
        await verify(order,'Show '+order.join(', '));
      }
      await verify(pages,'Show mail, CRM, calendar, and tasks');
      console.log('PASS all size pairs and promotions',theme);
    }
    assert.equal(await page.evaluate(()=>[...document.querySelectorAll('.scout-live iframe')].every(f=>f.contentWindow.keepView===f.dataset.scoutView)),true);
    await pane('CRM').locator('.crm-detail').waitFor();
    await call.evaluate(dialog=>{
      const form=dialog.querySelector('footer form');
      for(const text of ['Show only CRM','Add Mail','Show four views','Keep Calendar and Tasks','Show just my Mail',
        'Add my calendar','Show Mail, CRM, Calendar and Tasks']){
        form.querySelector('input').value=text;form.requestSubmit();
      }
    });
    await verify(pages);
    await verify(pages,'Add Notes');
    await call.locator('.voice-caption').filter({hasText:'four views'}).waitFor();
    await verify(['CRM','Tasks'],'Keep only the second and fourth views');
    await verify(pages,'Restore the previous layout');
    await verify(['Tasks','CRM','Calendar','Mail'],'Swap the first and last views');
    await verify(['Tasks','CRM','Calendar','Mail'],'Add Calendar');
    await verify(['Mail','CRM','Calendar'],'Show Mail and CRM and Calendar');
    await verify(['CRM','Calendar'],'Close Mail');
    await verify(['Calendar'],'Only Calendar');
    await verify(['Calendar','Tasks'],'Show tasks too');
    await verify(['Calendar','CRM'],'Replace Tasks with CRM');
    await verify(pages,'Show Mail, CRM, Calendar and Tasks');
    console.log('PASS named replacement, restore, nonadjacent subset, swap, repeat, four-view cap');
    await type('Show the second email');
    await mail.locator('.scout-pointed[data-id=mail1]').waitFor();
    await verify(['CRM','Calendar','Tasks','Mail'],'Show CRM, Calendar, Tasks and Mail');
    await type('Show the second email');
    await call.locator('.scout-pointer:visible').waitFor();
    assert.equal(await call.evaluate(el=>{
      const m=el.querySelector('[data-scout-mail]').getBoundingClientRect(),p=el.querySelector('.scout-pointer').getBoundingClientRect();
      return p.left>=m.left&&p.right<=m.right&&p.top>=m.top&&p.bottom<=m.bottom;
    }),true);
    await type('Open the second email');
    await mail.locator('.comm-reader-actions h1').filter({hasText:'Design review'}).waitFor();
    await verify(['CRM'],'Only CRM');
    await verify(['CRM','Mail'],'Add Mail');
    await mail.locator('.comm-reader-actions h1').filter({hasText:'Design review'}).waitFor();
    await type('Reply to the second one and tell them Friday works');
    await mail.locator('.compose-editor:visible').filter({hasText:'Friday works'}).waitFor();
    await type('Send it');
    await call.locator('.live-confirm').waitFor();
    await verify(['CRM'],'Close Mail');
    await call.locator('.live-confirm').waitFor({state:'hidden'});
    await verify(pages,'Show Mail, CRM, Calendar, Tasks');
    await mail.locator('.compose-editor:visible').filter({hasText:'Friday works'}).waitFor();
    await type('Confirm send');
    assert.deepEqual(writes,[]);
    console.log('PASS pointer in fourth slot, retained message and draft, stale approval blocked');
    async function openPicker(){
      await call.locator('.voice-options').click();
      await call.getByRole('button',{name:'Manage views',exact:true}).click();
      const picker=call.locator('.live-picker');
      await picker.waitFor();
      assert.ok(await picker.evaluate(panel=>{
        const bounds=panel.getBoundingClientRect();
        return bounds.left>=0 && bounds.top>=0 && bounds.right<=innerWidth && bounds.bottom<=innerHeight &&
          panel.scrollWidth===panel.clientWidth &&
          [...panel.querySelectorAll('button')].every(button=>{
            const rect=button.getBoundingClientRect();
            return rect.width>=32 && rect.left>=bounds.left && rect.right<=bounds.right;
          });
      }),'All view controls must fit inside the picker');
      assert.equal(await call.locator('#voice-views').isVisible(),false);
    }
    async function dismissPicker(){
      await openPicker();
      await page.keyboard.press('Escape');
      await call.locator('.live-picker').waitFor({state:'hidden'});
      assert.equal(await call.isVisible(),true);
      assert.ok(await call.locator('.voice-options').evaluate(el=>el===document.activeElement));
    }
    await page.setViewportSize({width:390,height:844});
    await verify(['Mail','CRM']);
    await shot('phone');
    await dismissPicker();
    await verify(['Calendar','Mail'],'Make Calendar primary');
    await verify(['Mail','CRM'],'Show Mail, CRM, Calendar and Tasks');
    await page.setViewportSize({width:844,height:390});
    await verify(['Mail','CRM']);
    await dismissPicker();
    await page.setViewportSize({width:1280,height:800});
    await verify(pages);
    await dismissPicker();
    await openPicker();
    await call.getByRole('button',{name:'Remove CRM',exact:true}).click();
    await verify(['Mail','Calendar','Tasks']);
    await openPicker();
    await call.getByRole('button',{name:'Add CRM',exact:true}).click();
    await verify(['Mail','Calendar','Tasks','CRM']);
    await type('Show only CRM');
    await verify(['CRM']);
    await type('Add Calendar');
    await verify(['CRM','Calendar']);
    await type('Switch to four screens');
    await verify(['CRM','Calendar','Mail','Tasks']);
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await call.locator('.scout-live').waitFor({state:'detached'});
    await openPicker();
    assert.equal(await picker.locator('[aria-pressed=true]').count(),0);
    await picker.getByRole('button',{name:'Add Mail',exact:true}).click();
    await call.locator('.voice-caption').filter({hasText:'Entire workspace and current page'}).waitFor();
    assert.equal(await call.locator('.scout-live').count(),0);
    await type('Open bots in split screen');
    await call.locator('.voice-caption').filter({hasText:'Entire workspace and current page'}).waitFor();
    assert.equal(await call.locator('.scout-live').count(),0);
    await call.locator('.end-voice').click();
    await page.waitForURL(new URL('/chat/'+threadId,parent).href);
    assert.equal(await call.locator('.live-picker,[aria-controls="live-picker"]').count(),0);
    assert.deepEqual(errors,[]);
    assert.deepEqual([...geometry],[]);
    assert.deepEqual(writes,[]);
    console.log('PASS responsive fallback, picker and permission cleanup.',checked,'validated layouts');
  }catch(error){
    if(page){
      console.error(await page.evaluate(()=>[document.querySelector('.voice-caption')?.textContent,...[...document.querySelectorAll('.scout-live iframe')].map(f=>[f.dataset.scoutView,f.hidden,f.contentDocument?.body?.innerText.slice(0,72)])]).catch(()=>null));
      await shot('failure').catch(()=>{});
    }
    throw error;
  }finally{await browser?.close();preview.kill();}
}
test().catch(error=>{console.error(error);process.exitCode=1;});
