const {createServer}=require('node:http');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({colorScheme:process.env.ORG_THEME||'dark'});
    page.setDefaultTimeout(5000);
    await page.addInitScript(theme=>{if(self===top)localStorage.setItem('synchronous.theme',theme)},process.env.ORG_THEME||'dark');
    const {PGlite}=require('@electric-sql/pglite');
    const db=new PGlite();
    const owner=crypto.randomUUID(),member=crypto.randomUUID();
    await db.exec(`create role anon;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamp,deleted_at timestamp);
      create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
      insert into auth.users values ('${owner}','owner@example.org',now(),null),('${member}','member@example.org',now(),null);`);
    for(const migration of ['20261229000100_workspace_organizations','20261229000200_organization_workspace','20261229000300_native_workspace_records','20261230000100_organization_permissions']){
      await db.exec(require('node:fs').readFileSync('supabase/migrations/'+migration+'.sql','utf8'));
    }
    await db.exec(`set role authenticated; set test.actor='${owner}'`);
    await page.exposeFunction('orgRequest',async(op,id,input)=>{
      const result=await db.query('select public.briq_organizations($1,$2,$3) as data',[op,id,input]);
      return result.rows[0].data;
    });
    await page.exposeFunction('syncRecords',async(org,changes=[])=>{
      return (await db.query('select public.briq_workspace_records($1,$2) data',[org,JSON.stringify(changes)])).rows[0].data;
    });
    const errors=[];page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
    await page.addInitScript(owner=>{
      window.briqIdentity??={id:owner,email:'owner@example.org'};
      window.briqOrganizations=window.orgRequest;window.briqWorkspaceRecords=window.syncRecords;
    },owner);
    await page.goto('http://127.0.0.1:'+server.address().port+'/organizations');
    const content=page.locator('#local-workspace');
    if(process.env.ORG_SCREENSHOT){
      await content.getByText('No organizations yet').waitFor();
      await page.screenshot({path:process.env.ORG_SCREENSHOT+'.empty.png'});
    }
    const dialog=page.locator('dialog.organization-dialog[open]');
    await content.getByText('New organization',{exact:true}).click();
    await dialog.getByPlaceholder('Organization name').fill('Studio');
    await dialog.locator('button[type=submit]').click();
    await content.getByText('Studio',{exact:true}).click();
    await content.getByText('Invite',{exact:true}).click();
    await dialog.getByPlaceholder('Briq account email').fill('member@example.org');
    await dialog.locator('button[type=submit]').click();
    await content.getByText('Pending',{exact:true}).waitFor();
    assert.ok(await content.getByText('member@example.org',{exact:true}).isVisible());
    const side=label=>page.locator('#contextual-browser').getByRole('button',{name:label,exact:true}).click();
    const add=async(section,placeholder,value,action)=>{
      await side(section);
      if(action!=='Send')await content.getByRole('button',{name:action}).click();
      const host=action==='Send'?content:dialog;
      await host.getByPlaceholder(placeholder).fill(value);
      await host.getByRole('button',{name:action}).click();
      await content.getByText(value,{exact:true}).waitFor();
    };
    await add('Teams','Team name','Engineering','Create team');
    await content.getByLabel('Assign member').selectOption(owner);
    await content.getByText('owner@example.org ×').waitFor();
    await side('Roles');
    await content.getByRole('button',{name:'Create role'}).click();
    await dialog.getByPlaceholder('Role name').fill('Reviewer');
    await dialog.getByLabel('Permission preset').selectOption('1');
    await dialog.getByLabel('CRM',{exact:true}).selectOption('2');
    await dialog.locator('button[type=submit]').click();
    await content.getByText('Reviewer',{exact:true}).first().waitFor({state:'attached'});
    await side('Teams');
    await content.getByLabel('Team role for Engineering').selectOption({label:'Reviewer'});
    await page.waitForFunction(()=>!document.querySelector('#local-workspace [aria-busy=true]'));
    await side('Audit log');
    await content.getByText('Team access · Engineering · Reviewer').waitFor();
    await content.getByText('Created team · Engineering').waitFor();
    await side('Overview');
    await content.getByText('Open workspace').click();
    await page.waitForURL('http://127.0.0.1:'+server.address().port+'/');
    const base=new URL(page.url()).origin;
    await page.locator('.workspace-picker').first().waitFor({state:'attached'});
    assert.equal(await page.evaluate(()=>activeOrganization.name),'Studio');
    if(process.env.ORG_SCREENSHOT)await page.screenshot({path:process.env.ORG_SCREENSHOT+'.home.png'});
    await page.goto(base+'/messages');
    await content.getByPlaceholder('Message everyone in Studio').fill('Hello everyone');
    await content.getByRole('button',{name:'Send'}).click();
    await content.getByText('Hello everyone',{exact:true}).waitFor();
    if(process.env.ORG_SCREENSHOT)await page.screenshot({path:process.env.ORG_SCREENSHOT+'.chat.png'});
    await page.goto(base+'/space/shared');
    await content.getByLabel('Choose file').setInputFiles({name:'brief.txt',mimeType:'text/plain',buffer:Buffer.from('Hello')});
    await content.getByText('brief.txt',{exact:true}).waitFor();
    await page.goto(base+'/crm');
    await page.waitForFunction(()=>typeof workspaceReady!=='undefined' && !!activeOrganization?.name);
    await page.evaluate(async()=>{
      await workspaceReady;
      await crmCommit([],[{id:'a',kind:'company',name:'Test company'}]);
      save([{...create('Folder','Launch'),tasks:[{id:'task',title:'Review',status:'To do'}]}]);
      workspaceStorage.setItem('synchronous.records',JSON.stringify([{id:'draft',type:'draft',title:'Private draft'},{id:'event',type:'meeting',title:'Review',when:'2030-01-01T10:00',meetingArchiveAccess:'private-key',meetingStats:{attendanceToken:'token'}}]));
      await workspaceStorage.flushFiles();
    });
    const remote=(await db.query('select public.briq_workspace_records($1) data',[await page.evaluate(()=>activeOrganization.id)])).rows[0].data;
    assert.equal(remote.events.length,1);
    assert.equal(remote.events[0].meetingArchiveAccess,undefined);
    assert.equal(remote.events[0].meetingStats,undefined);
    await page.reload();
    await page.evaluate(async()=>{await workspaceReady;});
    assert.deepEqual(await page.evaluate(()=>[crmRead()[0].name,files[0].tasks[0].title,workspaceRecords.length]),['Test company','Review',2]);
    assert.equal(await page.evaluate(()=>workspaceRecords.find(r=>r.id==='event').meetingStats.attendanceToken),'token');
    for(const route of ['Calendar','Tasks','Meetings','Email','Docs','Sheets','Slides','Notes','Agents','Simulations','Code','Folders','Shared','CRM','Organizations']){
      await page.evaluate(route=>navigate(route),route);
      assert.equal(await page.evaluate(()=>activeOrganization.name),'Studio');
    }
    const picker=page.locator('#contextual-browser .workspace-picker');
    const menu=page.locator('#workspace-switch-menu');
    const choose=async(name,path)=>{
      await picker.click();
      await menu.getByRole('button',{name,exact:true}).click();
      await page.waitForURL(url=>url.pathname===path || url.pathname.startsWith(path+'/'));
      await page.waitForFunction(name=>document.querySelector('.workspace-picker')?.textContent===name,name);
    };
    await page.goto(base+'/calendar');
    await picker.click();
    await menu.getByRole('button',{name:'Studio',exact:true}).waitFor();
    if(process.env.ORG_SCREENSHOT)await page.screenshot({path:process.env.ORG_SCREENSHOT+'.switch.png'});
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    await choose('Personal','/calendar');
    assert.deepEqual(await page.evaluate(()=>[activeOrganization,crmRead().length,files.some(x=>x.name==='Launch'),workspaceRecords.length]),[null,0,false,0]);
    await page.goto(base+'/crm/company');
    await choose('Studio','/crm');
    assert.equal(await page.evaluate(()=>crmRead()[0].name),'Test company');
    await side('People directory');
    await content.getByRole('heading',{name:'Members'}).waitFor();
    await page.goto(base+'/docs');
    await choose('Personal','/docs');
    await page.goto(base+'/tasks');
    await choose('Studio','/tasks');
    await side('Admin center');
    await content.getByRole('heading',{name:'Overview'}).waitFor();
    const group=await page.evaluate(()=>activeOrganization.id);
    const reviewer=(await db.query("select public.briq_organizations('list',$1,'') data",[group])).rows[0].data[0].roles[0];
    await db.query("select public.briq_organizations('member-role',$1,$2)",[group,JSON.stringify({member,role:reviewer.id})]);
    await db.exec("set test.actor='"+member+"'");
    await db.query("select public.briq_organizations('accept',$1,'')",[group]);
    await page.addInitScript(({member,group})=>{
      window.briqIdentity={id:member,email:'member@example.org'};
      if(self===top)sessionStorage.setItem('briq.activeWorkspace.'+member,group);
    },{member,group});
    await page.goto(base+'/messages');
    await content.getByText('Hello everyone',{exact:true}).waitFor();
    assert.equal(await content.getByPlaceholder('Message everyone in Studio').count(),0);
    await page.goto(base+'/docs');
    await content.getByText('Access restricted').waitFor();
    // Exercise a member who can collaborate but cannot change calendar or shared files.
    const asActor=async id=>db.exec("set test.actor='"+id+"'");
    const request=async(op,args={})=>(await db.query('select public.briq_organizations($1,$2,$3) data',
      [op,group,JSON.stringify(args)])).rows[0].data[0];
    await asActor(owner);
    const settings={name:'Marketing Associate',permissions:{Doc:2,Sheet:0,folders:2,events:1,crm:0,messages:2,files:1}};
    const marketing=(await request('save-role',settings)).roles.find(r=>r.name===settings.name);
    await request('member-role',{member,role:marketing.id});
    const team=(await request('team',{title:'Marketing'})).items.find(i=>i.title==='Marketing');
    await request('team-role',{id:team.id,role:reviewer.id});
    await asActor(member);
    await page.goto(base+'/crm');
    await content.getByText('Access restricted').waitFor();
    await page.goto(base+'/sheets');
    await content.getByText('Access restricted').waitFor();
    await page.goto(base+'/docs');
    await page.evaluate(async()=>{await workspaceReady;});
    assert.equal(await page.evaluate(()=>workspaceAccess('Docs')),2);
    await page.goto(base+'/messages');
    await content.getByPlaceholder('Message everyone in Studio').fill('Marketing update');
    await content.getByRole('button',{name:'Send'}).click();
    await content.getByText('Marketing update',{exact:true}).waitFor();
    await assert.rejects(request('file',{title:'Denied',data:'QQ=='}),/Edit/);
    const sync=async changes=>(await db.query('select public.briq_workspace_records($1,$2) data',
      [group,JSON.stringify(changes)])).rows[0].data;
    const event={type:'event',id:'blocked',when:'2030-01-01T10:00'};
    await assert.rejects(sync([{collection:'events',id:event.id,after:event}]),/Edit/);
    const folder=(await sync([])).folders[0];
    await sync([{collection:'folders',id:folder.id,before:folder,after:{...folder,tasks:[...folder.tasks,{id:'brief',title:'Write brief'}]}}]);
    await asActor(owner);
    assert.ok((await request('list')).items.some(i=>i.kind==='message'&&i.title==='Marketing update'));
    assert.ok((await sync([])).folders[0].tasks.some(t=>t.title==='Write brief'));
    await request('assign',{id:team.id,member});
    await asActor(member);
    await page.goto(base+'/crm');
    await page.evaluate(async()=>{await workspaceReady;});
    assert.equal(await page.evaluate(()=>crmRead()[0].name),'Test company');
    await asActor(owner);
    await request('unassign',{id:team.id,member});
    await asActor(member);
    await page.reload();
    await content.getByText('Access restricted').waitFor();
    assert.deepEqual(errors,[]);
    await db.close();
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exit(1)});
