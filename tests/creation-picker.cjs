const {chromium}=require('playwright');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:820}});
    page.setDefaultTimeout(30000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/browser');
    const dialog=page.locator('#creation-picker');
    const search=dialog.locator('input');
    const button=name=>dialog.getByRole('button',{name,exact:true});
    const plus=page.locator('#assistant-new');
    const categories=dialog.locator('.creation-categories button');
    const menu=dialog.locator('.creation-options');
    const options=button('New');
    const shot=async name=>{
      if(!process.env.PROOF)return;
      if(name.endsWith('-Messages'))await menu.getByText('Message',{exact:true}).hover();
      else await page.mouse.move(0,0);
      await page.waitForTimeout(450);
      await dialog.screenshot({path:process.env.PROOF+'/briq-new-'+name+'.png'});
    };
    const sidebarPlus=page.locator('.preview-rail #new');
    await sidebarPlus.click();
    await search.waitFor();
    await options.press('Space');
    await menu.waitFor();
    assert.equal(await options.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await plus.click();
    await search.waitFor();
    const checkSpacing=async()=>{
      const [above,below]=await dialog.evaluate(el=>{
        const box=selector=>el.querySelector(selector).getBoundingClientRect();
        const fade=box('.creation-art canvas');
        return [fade.top-box('.workspace-search-field').bottom,box('h2').top-fade.bottom];
      });
      assert(above>=11.9 && Math.abs(above-below)<1,'Fade spacing '+above+' / '+below);
    };
    const counts={Browser:1,Chat:1,Mail:4,Messages:3,Calendar:4,Meetings:2,Tasks:1,Space:11,Contacts:1,CRM:5,Organizations:1,Skills:1,Code:2,Simulations:6,Bots:5,Plugins:1};
    assert.deepEqual(await categories.allTextContents(),Object.keys(counts));
    const checkColor=async name=>{
      const colors=await dialog.locator('.creation-art').evaluate((art,name)=>{
        const ref=document.createElement('span');
        ref.className='workspace-tab-icon';
        ref.dataset.type=({Browser:'Search',Chat:'Chat'})[name] || 'Page';
        ref.dataset.glyph=({Browser:'globe',Chat:'scout',Mail:'mail',Messages:'message',Calendar:'calendar',
          Meetings:'video',Tasks:'form',Space:'folder',Contacts:'profile',CRM:'people',Organizations:'building',
          Skills:'skill',Code:'code',Simulations:'simulation',Bots:'agents',Plugins:'plug'})[name];
        document.body.append(ref);
        const color=getComputedStyle(ref).color;
        ref.remove();
        const ctx=document.createElement('canvas').getContext('2d');
        const luminance=value=>{
          ctx.fillStyle=value;
          ctx.fillRect(0,0,1,1);
          return [...ctx.getImageData(0,0,1,1).data.slice(0,3)].reduce((sum,v,i)=>{
            const n=v/255;
            return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
          },0);
        };
        const ink=luminance(getComputedStyle(art.querySelector('svg')).color);
        const tile=luminance(document.documentElement.dataset.theme==='light'?'#f7f7f7':'#202020');
        const ratio=(Math.max(ink,tile)+.05)/(Math.min(ink,tile)+.05);
        if(ratio<3)throw Error(name+' icon contrast '+ratio);
        return [color,getComputedStyle(art).color,getComputedStyle(art,'::after').color];
      },name);
      assert(colors.every(c=>c===colors[0]),name+' '+colors.join(' / '));
    };
    for(const mode of ['light','dark']){
      await page.evaluate(t=>window.synchronousTheme.set(t),mode);
      for(const [name,count] of Object.entries(counts)){
        await button(name).click();
        assert.equal(await dialog.locator('h2').innerText(),name);
        assert(await dialog.locator('.creation-card p').innerText());
        assert(await dialog.locator('.creation-art svg').isVisible());
        assert(await dialog.locator('.creation-art').evaluate(el=>getComputedStyle(el).backgroundImage.includes('linear-gradient')));
        assert(await dialog.locator('.creation-art').evaluate(el=>{
          const dots=getComputedStyle(el,'::after');
          const canvas=el.querySelector('canvas');
          const size=canvas.width;
          const pixels=canvas.getContext('2d').getImageData(0,0,size,size).data;
          const bg=getComputedStyle(el.closest('dialog')).backgroundColor;
          const matches=i=>'rgb('+pixels.slice(i,i+3).join(', ')+')'===bg;
          for(let i=0;i<size;i++){
            if(![i,size*(size-1)+i,i*size,i*size+size-1].every(p=>matches(4*p)))return false;
          }
          return dots.width===dots.height && dots.maskComposite.includes('intersect') && !matches(4*(size+1)*size/2);
        }),name);
        await checkColor(name);
        await checkSpacing();
        await options.click();
        assert.equal(await menu.locator('button').count(),count,name);
        assert.equal(await menu.getByText(/^New /).count(),0,name);
        assert.equal(await menu.locator('[aria-current]').count(),0);
        assert(!(await menu.innerText()).includes('✓'));
        assert.equal(await menu.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
        assert(await options.locator('svg').last().evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).b===-1));
        assert(!/import/i.test(await menu.innerText()),name);
        const centers=await dialog.locator('.creation-art,.creation-primary,.creation-primary span').evaluateAll(nodes=>nodes.map(el=>{
          const rect=el.getBoundingClientRect();
          return rect.x+rect.width/2;
        }));
        assert.equal(centers.length,3);
        assert(Math.max(...centers)-Math.min(...centers)<1,name+' '+centers);
        await shot(mode+'-'+name);
        const a=await dialog.locator('.creation-split').boundingBox(),b=await menu.boundingBox();
        assert(Math.abs(a.y+a.height-b.y)<1 && a.width===b.width);
        assert.equal(await menu.evaluate(el=>getComputedStyle(el).backgroundColor===getComputedStyle(el.parentElement).backgroundColor),true);
        await page.keyboard.press('Escape');
        assert(await dialog.isVisible());
      }
    }
    await button('Chat').click();
    for(const mode of ['light','dark']){
      await page.evaluate(t=>window.synchronousTheme.set(t),mode);
      await page.waitForFunction(t=>document.documentElement.dataset.theme===t && !document.activeViewTransition,mode);
      await checkColor('Chat');
    }
    await page.setViewportSize({width:375,height:760});
    await button('Space').click();
    await options.click();
    await checkSpacing();
    await shot('mobile');
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await search.fill('not a real action');
    assert(await dialog.getByText('No matching actions').isVisible());
    await search.fill('import');
    assert(await dialog.getByText('No matching actions').isVisible());
    await page.setViewportSize({width:1280,height:820});
    await search.fill('new folder');
    await search.press('Enter');
    await page.getByRole('dialog',{name:'New folder name'}).getByText('Cancel').click();
    await plus.click();
    await search.fill('drawing');
    await search.press('Enter');
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#editor').waitFor();
    await plus.click();
    await button('CRM').click();
    await options.click();
    await menu.getByText('Deal').click();
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#file-action-dialog[open]').getByText('New deal',{exact:true}).waitFor();
    await plus.click();
    await button('Messages').click();
    await options.click();
    await menu.getByText('Message',{exact:true}).click();
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').getByText('New message',{exact:true}).filter({visible:true}).first().waitFor();
    const beforeLogoClick=page.url();
    await page.locator('.briq-logo').click();
    assert.equal(page.url(),beforeLogoClick);
    await page.locator('.preview-rail [data-group="Browse"]').click();
    await page.waitForURL('**/browser');
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#search').waitFor();
    for(const mode of ['light','dark']){
      await page.evaluate(t=>window.synchronousTheme.set(t),mode);
      await page.mouse.move(0,600);
      await page.waitForTimeout(550);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/briq-home-'+mode+'.png'});
    }
    assert.deepEqual(errors,[]);
    console.log('New picker passed');
  }finally{await browser.close();server.closeAllConnections();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
