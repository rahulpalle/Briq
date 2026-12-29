// Check the installed Office runtime, including its worker stderr bridge.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[]}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome'});
    for(const theme of ['dark','light']){
      const page=await browser.newPage({deviceScaleFactor:2,viewport:{width:1254,height:892}});
      const logs=[],errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('console',message=>{
        if(/^(?:QRect\(|QObject::connect\()/.test(message.text())){
          logs.push({level:message.type(),text:message.text()});
        }
      });
      await page.addInitScript(mode=>{
        if(window!==top)return;
        if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
        localStorage.setItem('synchronous.theme',mode);
      },theme);
      await page.goto('http://127.0.0.1:'+server.address().port+'/file/sample-5',{waitUntil:'commit'});
      const canvas=page.frameLocator('.office-frame:not([data-opening])').locator('#qtcanvas');
      await canvas.waitFor({timeout:90000});
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme);
      await page.setViewportSize({width:1366,height:835});
      await canvas.focus();
      await page.keyboard.type('Office diagnostic check ');
      await page.keyboard.press('Control+s');
      await page.waitForFunction(()=>files.some(f=>f.officeExcerpt?.includes('Office diagnostic check')));
      assert.deepEqual(errors,[]);
      assert(logs.some(message=>message.text.startsWith('QRect(')),'Expected Qt geometry output');
      for(const message of logs)assert.equal(message.level,'debug',message.text);

      // Similar-looking errors must still be reported in full.
      const probe='QObject::connect(QWindow, QtFrame): unexpected failure';
      const reported=page.waitForEvent('console',message=>message.text()===probe);
      await canvas.evaluate((el,text)=>el.ownerDocument.defaultView.Module.printErr(text),probe);
      assert.equal((await reported).type(),'error');
      await page.close();
      console.log(theme,'passed. Opened, resized and saved a document and verified stderr routing.');
    }
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
