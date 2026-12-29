const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome'});
    for(const theme of ['light','dark']){
      const reduce=theme==='light';
      const page=await browser.newPage({viewport:{width:1440,height:810},colorScheme:theme,
        reducedMotion:reduce?'reduce':'no-preference'});
      page.setDefaultTimeout(10000);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.route('https://**/*',r=>r.abort());
      async function openHome(){
        await page.goto(origin+'/home',{waitUntil:'domcontentloaded'});
        await page.waitForFunction(()=>[document,...Array.from(document.querySelectorAll('iframe.live-tab-body'),f=>f.contentDocument)]
          .some(doc=>doc?.querySelector('.workspace-hub .hub-grid .hub-card')?.getClientRects().length));
        const doc=await page.locator('.workspace-hub:visible').count()?page:page.frameLocator('iframe.live-tab-body:visible');
        const home=doc.locator('.workspace-hub:visible');
        await home.getByRole('button',{name:'Rearrange widgets',exact:true}).click();
        await home.locator('.hub-grid.reordering').waitFor();
        return home;
      }
      let home=await openHome();
      const cards=()=>home.locator('.hub-card:visible');
      const order=()=>cards().evaluateAll(nodes=>nodes.map(node=>node.dataset.widget));
      const original=await order();
      const [first,second,below]=await Promise.all([0,1,4].map(i=>cards().nth(i).boundingBox()));
      const dx=second.x-first.x,dy=below.y-first.y;
      assert(dx>0 && dy>0);
      const move=(x,y)=>page.mouse.move(first.x+46+x,first.y+57+y,{steps:4});
      const tick=()=>home.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const grab=async()=>{
        await move(0,0);
        await page.mouse.down();
        await move(dx*.3,9);
        await tick();
        const held=await home.locator('.hub-dragging').boundingBox();
        assert.ok(Math.abs(held.x-first.x-dx*.3)<1 && Math.abs(held.y-first.y-9)<1);
        assert.equal((await cards().nth(1).boundingBox()).x,second.x);
      };
      await grab();
      await move(dx*.8,9);
      await tick();
      assert.equal(await cards().nth(1).evaluate(el=>getComputedStyle(el).transitionProperty.includes('translate')),!reduce);
      await page.waitForTimeout(220);
      assert.equal((await cards().nth(1).boundingBox()).x,first.x,'neighbor moves before release');
      await move(0,dy);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await page.waitForTimeout(220);
      assert.deepEqual(await order(),original);
      assert.deepEqual(await cards().first().boundingBox(),first);
      await grab();
      await move(12,dy-18);
      await page.mouse.up();
      const expected=original.slice();
      expected.splice(4,0,expected.shift());
      assert.deepEqual(await order(),expected);
      home=await openHome();
      assert.deepEqual(await order(),expected,'drop persists');
      await home.getByRole('button',{name:'Move earlier '+original[0],exact:true}).click();
      assert.equal((await order())[3],original[0]);
      await page.setViewportSize({width:390,height:720});
      await page.waitForTimeout(260);
      const before=await order(),one=await cards().first().boundingBox(),two=await cards().nth(1).boundingBox();
      assert.equal(one.x,two.x);
      await page.mouse.move(one.x+36,one.y+26);
      await page.mouse.down();
      await page.mouse.move(two.x+36,two.y+26,{steps:6});
      await page.mouse.up();
      assert.deepEqual(await order(),[before[1],before[0],...before.slice(2)]);
      assert.equal(await home.locator('.hub-dragging').count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(theme,'Home live reorder, cancel, drop, persistence, arrows and single column passed');
    }
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
