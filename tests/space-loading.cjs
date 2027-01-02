const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium, webkit} = require('playwright');
const {PNG} = require('playwright-core/lib/utilsBundle');

async function verify(browser, base, theme) {
  const page = await browser.newPage({viewport:{width:1280,height:820},colorScheme:theme});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(12000);
  const context = page.locator('.preview-context');
  const sidebar = () => context.evaluate(el=>({
    text:el.innerText, current:el.querySelector('[aria-current]')?.ariaLabel,
    width:el.getBoundingClientRect().width, left:el.getBoundingClientRect().left,
    app:document.querySelector('.preview-rail [aria-current]')?.ariaLabel
  }));
  const shot = async name=>{
    if(process.env.SPACE_SCREENSHOTS)await page.screenshot({path:process.env.SPACE_SCREENSHOTS+'/'+name+'-'+theme+'.png'});
  };
  async function moving(startup) {
    const frame=()=>page.evaluate(boot=>{
      const style=getComputedStyle(document.querySelector((boot?'#workspace-startup':'.office-notice')+' .briq-loading-ring'));
      return [style.animationName,style.transform,style.color,style.width];
    },startup);
    const [name,first,color,width]=await frame();
    assert.equal(name,'briq-loading-turn');
    assert.equal(width,'40px');
    assert.notEqual(color,await page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor));
    await page.waitForTimeout(110);
    assert.notEqual((await frame())[1],first);
  }
  await page.addInitScript(mode=>{
    if(window!==top)return;
    localStorage.setItem('synchronous.theme',mode);
    localStorage.setItem('synchronous.libraryView.Recent','grid');
    const updated=Date.now();
    const files=[
      {id:'brief',name:'Project brief',type:'Doc',content:'Our plan for the next release.',starred:true},
      {id:'note',name:'Launch notes',type:'Note',content:'Review the schedule.',tabPinned:true},
      {id:'chat',name:'Product discussion',type:'Chat',content:[],assistantChat:true,starred:true},
      {id:'team',name:'Operations',type:'Folder'},
      {id:'plan',name:'Team plan',type:'Doc',content:'Next steps.',parent:'team'}
    ];
    if(!localStorage.getItem('synchronous.files'))
      localStorage.setItem('synchronous.files',JSON.stringify(files.map((file,i)=>({parent:null,updated:updated-i*1000,...file}))));
  },theme);
  // WebKit waits for stylesheets before first paint. Hold the app script there.
  let resumeShell,resumeOffice;
  const shell=new Promise(resolve=>resumeShell=resolve);
  const office=new Promise(resolve=>resumeOffice=resolve);
  const resource=browser.browserType()===webkit?'**/app.js':'**/style.css';
  await page.route(resource,async route=>{await shell;await route.continue().catch(()=>{});},{times:1});
  await page.route(/\/office\/runtime\/soffice(?:\.[a-f0-9]+)?\.js(?:\?|$)/,async route=>{
    await office;await route.continue().catch(()=>{});
  });
  const ready=()=>page.waitForSelector('html:not([data-workspace-startup]) .preview-context h2');
  const file=name=>page.locator('.library-card-open:visible,.space-file-name:visible').filter({hasText:name}).first().click();
  try{
    await page.goto(base+'/recent',{waitUntil:'commit'});
    await page.waitForSelector('#workspace-startup .briq-loading-ring');
    await moving(true);
    await shot('Startup');
    resumeShell();
    await ready();
    const library=await sidebar();
    assert.equal(library.current,'Library');
    await shot('Space');
    await file('Project brief');
    const progress=page.locator('.office-frame[data-opening]');
    await progress.waitFor({state:'attached'});
    assert.equal(await page.locator('.office-readonly-preview,.office-progressive,.office-startup-text,.office-notice:visible').count(),0);
    assert.deepEqual(await sidebar(),library);
    await shot('Opening');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.ok(await progress.evaluate(el=>el.inert));
    await page.emulateMedia({reducedMotion:'no-preference'});
    resumeOffice();
    await page.locator('.office-frame:not([data-opening])').waitFor({timeout:90000});
    assert.deepEqual(await sidebar(),library);
    assert.equal(await progress.isVisible(),false);
    // Editor chrome can precede the first painted page by a few frames.
    const canvas=page.frameLocator('.office-frame').locator('#qtcanvas');
    const deadline=Date.now()+12000;
    for(;;){
      const {data}=PNG.sync.read(await canvas.screenshot({scale:'css'}));
      const bg=data[0];
      if(data.some((value,i)=>i%4===0 && Math.abs(value-bg)>80))break;
      assert.ok(Date.now()<deadline,'The document should paint in the native frame');
      await page.waitForTimeout(120);
    }
    await shot('Ready');
    await context.getByRole('button',{name:'Pinned',exact:true}).click();
    await page.locator('.space-file-name:visible,.library-card-open:visible').first().waitFor();
    const pinned=await sidebar();
    assert.equal(pinned.current,'Pinned');
    await file('Launch notes');
    await page.frameLocator('.live-tab-body:visible').locator('#file-path input').waitFor();
    await page.waitForFunction(()=>document.querySelector('.live-tab-body:not([hidden])')?.contentDocument?.readyState==='complete');
    assert.deepEqual(await sidebar(),pinned);
    await page.reload();
    await ready();
    await page.frameLocator('.live-tab-body:visible').locator('#file-path input').waitFor();
    assert.deepEqual(await sidebar(),pinned);
    await context.getByRole('button',{name:'Starred',exact:true}).click();
    const tab=page.frameLocator('.live-tab-body:visible');
    const chat=tab.locator('.space-file-name:visible,.library-card-open:visible').filter({hasText:'Product discussion'});
    await chat.waitFor();
    const starred=await sidebar();
    assert.equal(starred.current,'Starred');
    await chat.click();
    await tab.locator('#assistant-prompt').waitFor();
    assert.deepEqual(await sidebar(),starred);
    await page.locator('.preview-rail [data-group="Home"]').click();
    await context.locator('h2').filter({hasText:'Chat'}).waitFor();
    await page.goto(base+'/folder/team');
    await ready();
    const folder=await sidebar();
    assert.equal(folder.current,'Operations');
    await file('Team plan');
    await page.locator('#file-path input').waitFor();
    assert.deepEqual(await sidebar(),folder);
    assert.deepEqual(errors,[]);
    console.log('PASS',theme,'startup, native opening, reduced motion, editor, pinned note, starred chat and folder');
  }finally{
    resumeShell();resumeOffice();await page.close();
  }
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=process.env.WEBKIT?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH});
    for(const mode of ['dark','light'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
