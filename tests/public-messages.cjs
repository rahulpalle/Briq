const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {chromium}=require('playwright');

(async()=>{
  const base=process.env.WORKSPACE_TEST_URL;
  if(!base)throw Error('Set WORKSPACE_TEST_URL to the deployment under test.');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const pages=[],suffix=randomBytes(5).toString('hex'),group='team-'+suffix;
  const names=['alex','sam','kim','lee'].map(name=>name+suffix);
  const password=randomBytes(24).toString('hex');
  const btn=(p,name)=>p.getByRole('button',{name,exact:true});
  async function select(p,label){await p.getByRole('button',{name:new RegExp(label)}).first().click();}
  const bodies=new Map();
  function fileBytes(name){
    if(!bodies.has(name))bodies.set(name,name==='agenda.bin'?randomBytes(10*1024*1024+37):name==='minutes.bin'?randomBytes(6*1024*1024+17):Buffer.from(name+' '+suffix));
    return bodies.get(name);
  }
  async function send(p,text,filename){
    const composer=p.locator('.slack-main .slack-composer');
    await composer.getByLabel('Message',{exact:true}).fill(text);
    if(filename)await composer.getByLabel('Attach files (64 MB total)').setInputFiles([filename].flat().map(name=>({name,mimeType:'text/plain',buffer:fileBytes(name)})));
    await composer.getByRole('button',{name:'Send',exact:true}).click();
    await p.locator('.slack-main').getByRole('log').getByText(text,{exact:true}).waitFor();
  }
  async function receive(p,text,filename){
    await p.getByRole('log').getByText(text,{exact:true}).waitFor();
    if(!filename)return;
    const link=p.getByRole('link',{name:filename,exact:true});
    const [download]=await Promise.all([p.waitForEvent('download'),link.click()]);
    assert.equal(download.suggestedFilename(),filename);const chunks=[];
    for await(const c of await download.createReadStream())chunks.push(c);
    assert.ok(Buffer.concat(chunks).equals(fileBytes(filename)), 'attachment bytes changed');return link.getAttribute('href');
  }
  async function signIn(p,name){
    await p.addInitScript(value=>{
      localStorage.setItem('synchronous.displayName',value);
      localStorage.setItem('briq.preferences.local',JSON.stringify({handle:value}));
    },name);
    await p.goto(base+'/#messages');
    if(await p.getByRole('button',{name:'Continue',exact:true}).count()){
      await p.getByLabel('Username',{exact:true}).fill(name);
      await btn(p,'Continue').click();
    }else if(await p.getByLabel('Password',{exact:true}).count()){
      await p.getByLabel('Username',{exact:true}).fill(name);await p.getByLabel('Password',{exact:true}).fill(password);
      await btn(p,'Create account').click();
    }
    await btn(p,'New message').waitFor();
  }
  try{
    for(const name of names){
      const ctx=await browser.newContext(),p=await ctx.newPage();pages.push(p);p.setDefaultTimeout(65000);
      p.on('pageerror',e=>console.error('Browser error:',e.message));
      await signIn(p,name);
    }
    const [a,b,c,d]=pages;
    await btn(a,'New message').click();await a.getByLabel('Recipient',{exact:true}).fill(names[1]);await btn(a,'Open conversation').click();
    await send(a,'Direct hello');await select(b,names[0]);await receive(b,'Direct hello');await send(b,'Direct reply');await receive(a,'Direct reply');
    console.log('PASS two independent users received direct messages in both directions');
    await btn(a,'New channel').click();await a.getByLabel('Channel name',{exact:true}).fill(group);await a.getByLabel('People',{exact:true}).fill(names.slice(1,3).join(', '));
    await btn(a,'Create channel').click();await send(a,'From Alex',['agenda.bin','budget.csv']);
    await select(b,group);const link=await receive(b,'From Alex','agenda.bin');await receive(b,'From Alex','budget.csv');
    await send(b,'From Sam','minutes.bin');await receive(a,'From Sam','minutes.bin');await select(c,group);await receive(c,'From Alex','agenda.bin');await receive(c,'From Sam','minutes.bin');
    await b.getByRole('log').locator('li').filter({hasText:'From Alex'}).getByRole('button',{name:'Reply'}).click();
    await b.locator('.slack-thread .slack-composer').getByLabel('Message',{exact:true}).fill('Threaded reply');
    await b.locator('.slack-thread .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await receive(a,'Threaded reply');
    await Promise.all([send(a,'Concurrent A'),send(b,'Concurrent B')]);
    await receive(b,'Concurrent A');await receive(a,'Concurrent B');
    const denied=await d.request.get(base+link);assert.equal(denied.status(),404);
    console.log('PASS channel received attachments both ways, exact bytes verified; third member received both; outsider denied');
    await a.getByRole('button',{name:'Members',exact:true}).click();
    await a.getByLabel('Add member',{exact:true}).fill(names[3]);
    await btn(a,'Add').click();await select(d,group);await receive(d,'From Alex','budget.csv');
    await send(d,'New member received the files');await receive(a,'New member received the files');
    await a.getByRole('button',{name:'Members',exact:true}).click();
    console.log('PASS two-file message, adding a channel member, and delivery to the new member');
    await a.getByRole('button',{name:'React',exact:true}).first().click();
    await a.getByRole('button',{name:/👍/}).waitFor();
    await send(a,'Ping @'+names[1]);
    await b.getByRole('button',{name:'Mentions',exact:true}).click();
    await b.getByText('Ping @'+names[1]).waitFor();
    await a.getByRole('button',{name:'Members',exact:true}).click();
    await a.locator('.slack-browse-row').filter({hasText:names[3]}).getByRole('button',{name:'Remove',exact:true}).click();
    await d.getByRole('button',{name:group,exact:false}).waitFor({state:'hidden'});
    console.log('PASS reactions, mentions, and membership revoke');
  }catch(error){for(const p of pages)console.log('Status:',await p.locator('.messages-status:visible').allTextContents().catch(()=>[]));throw error;}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
