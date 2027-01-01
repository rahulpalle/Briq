const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');

test(async({page,call,type,pane,wait,shot})=>{
  // Drive the real call animation from a saturated, local audio meter.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{AnalyserNode.prototype.getFloatTimeDomainData=data=>data.fill(.25);});
  await type('Open a capacity planner');
  const expand=pane('Visual 1').getByTitle('Expand file to fullscreen',{exact:true});
  await expand.waitFor();await wait();
  const measure=async()=>{
    const stats=await call.evaluate(d=>{
      const box=el=>el.getBoundingClientRect(),g=d.querySelector('.voice-glow'),b=box(g),dlg=box(d);
      const cx=b.x+b.width/2,cy=b.y+b.height/2;
      const r=b.height*1.24/2;
      const obstacles=[...d.querySelectorAll('.voice-buttons,.voice-caption,form:not([hidden]),.live-confirm,output')];
      return {gap:cy-r-box(d.querySelector('.scout-live')).bottom,inside:cx+r<=dlg.right && cy+r<=dlg.bottom,
        peak:box(g.children[1]).height/b.height,
        clear:obstacles.map(box).every(a=>a.width===0||a.height===0||cx-r>=a.right||cy-r>=a.bottom||cy+r<=a.top)};
    });
    assert(stats.gap>=10 && stats.inside && stats.clear,JSON.stringify(stats)+' '+JSON.stringify(page.viewportSize()));
    return stats;
  };
  let smallest=Infinity,checks=0;
  for(const theme of ['dark','light']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);
    for(const mode of ['Fullscreen','Window']){
      if(await call.getAttribute('data-view')!==mode){
        await call.locator('.voice-options').click();
        await call.locator('#voice-views').getByRole('button',{name:mode,exact:true}).click();
      }
      for(const [width,height] of [[1490,1040],[1920,1400],[1024,780],[761,700],[390,844],[320,640],[844,390]]){
        await page.setViewportSize({width,height});
        await page.waitForTimeout(120);
        const {gap}=await measure();
        smallest=Math.min(smallest,gap);checks++;
        // Exercise both crowded footer rows without creating any account action.
        await call.locator('.voice-key').click();
        await measure();
        await call.locator('footer').evaluate(footer=>{
          const el=document.createElement('div');
          el.className='live-confirm';
          el.innerHTML='<span></span><button>Cancel</button><button>Confirm</button>';
          el.querySelector('span').textContent='Long approval summary '.repeat(15);
          footer.prepend(el);
        });
        await measure();
        await call.locator('.live-confirm').evaluate(el=>el.remove());
        await call.locator('.voice-key').click();
        if(width===1490 && mode==='Fullscreen'){
          await page.waitForFunction(()=>{
            const g=document.querySelector('#scout-voice .voice-glow');
            return g.children[1].getBoundingClientRect().height>g.getBoundingClientRect().height*1.22;
          });
          assert((await measure()).peak>1.19);
          await shot('peak-'+theme);
          await expand.click();
          await page.waitForTimeout(400);
          await measure();
          await pane('Visual 1').getByTitle('Restore file layout',{exact:true}).click();
        }
      }
      await page.setViewportSize({width:1490,height:1040});
    }
  }
  await type('Clear all the screens');
  await page.waitForFunction(()=>!document.querySelector('#scout-voice').hasAttribute('data-live-mail'));
  await page.waitForTimeout(520);
  const orb=await call.locator('.voice-glow').boundingBox(),d=await call.boundingBox();
  assert(Math.abs(orb.x+orb.width/2-d.x-d.width/2)<1);
  console.log('PASS',checks,'theme, viewport and mode combinations. Minimum peak gap',smallest,'px, expanded and centered states checked.');
}).catch(e=>{console.error(e);process.exitCode=1;});
