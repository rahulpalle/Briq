const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

// First selector is the primary label. The rest are stacked details and timestamps.
const lists={
  mail:['.mail-list-item','.mail-sender-name','.mail-summary strong','.mail-snippet','time'],
  messages:['.message-list-entry','strong','.message-section-row > span:not(.comm-avatar,.message-list-meta)','time'],
  recent:['.space-file-row','.space-file-name','.space-file-blurb','.space-file-kind','.space-file-time'],
  meetings:['.meeting-entry','.meeting-subject','.meeting-snippet','time'],
  tasks:['.task-inline','.preview-task-row strong','.task-row-description','.task-row-worked']
};

async function checkTaskBadges(page){
  const rows=page.locator('.task-inline');
  const badges=await rows.evaluateAll(nodes=>nodes.map(node=>{
    const badge=node.querySelector('.task-row-status');
    const icon=badge.querySelector('svg');
    const rect=badge.getBoundingClientRect();
    const center=el=>{
      const box=el.getBoundingClientRect();
      return box.y+box.height/2;
    };
    const title=node.querySelector('.preview-task-row strong');
    const description=node.querySelector('.task-row-description');
    const titleBox=title.getBoundingClientRect(),descriptionBox=description.getBoundingClientRect();
    const aligned=(a,b)=>Math.abs(center(a)-center(b))<1;
    return {
      status:badge.dataset.status,label:badge.title,text:badge.textContent,
      color:getComputedStyle(icon).color,shape:icon.innerHTML,x:rect.x,
      projectShape:node.querySelector('.task-row-project svg').innerHTML,
      aligned:aligned(icon,badge) && aligned(badge,node) && rect.right<titleBox.left &&
        titleBox.left===descriptionBox.left && titleBox.right===descriptionBox.right &&
        aligned(title,node.querySelector('.task-row-worked')) && aligned(description,node.querySelector('.toolbar-more')),
      round:rect.width===rect.height && rect.width>0,
      visible:icon.getBoundingClientRect().width>0
    };
  }));
  const names=['Active','Backlog','Completed','Queue','Unstarted'];
  assert.equal(await rows.locator('.task-row-project:visible').count(),0);
  assert.ok(await rows.locator('.task-row-description').first().evaluate(el=>
    el.scrollWidth>el.clientWidth && getComputedStyle(el).textOverflow==='ellipsis'));
  assert.deepEqual(badges.map(b=>b.status).sort(),names);
  assert.equal(new Set(badges.map(b=>b.shape)).size,names.length);
  assert.equal(new Set(badges.map(b=>b.color)).size,names.length);
  for(const b of badges){
    if(b.status==='Backlog')assert.notEqual(b.shape,b.projectShape);
    assert.equal(b.label,b.status);
    assert.equal(b.text,b.status);
    assert.equal(b.x,badges[0].x);
    assert.ok(b.round && b.aligned && b.visible,b.status);
  }
  await page.setViewportSize({width:1300,height:740});
  assert.equal(await rows.locator('.task-row-project:visible').count(),badges.length);
  const wide=await rows.locator('.task-row-status').evaluateAll(nodes=>nodes.map(node=>[
    node.innerText,getComputedStyle(node).color,node.querySelector('svg').getClientRects().length
  ]));
  assert.deepEqual(wide,badges.map(b=>[b.status,b.color,0]));
  await page.setViewportSize({width:344,height:740});
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome'});
    const page=await browser.newPage({viewport:{width:344,height:740},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
      if(window!==top)return;
      if(location.pathname!=='/mail')window.synchronousStaticPreview=true;
      window.briqNativeMeetings=true;
      const updated=Date.now();
      const tasks=['To do','In progress','Done','To do','To do'].map((status,i)=>({
        id:'task-'+i,title:'Review checklist '+i,status,workedAt:updated-i*60000,
        description:'Review the outstanding items with the team before the next planning meeting.',
        bucket:[undefined,'Queue','Backlog','Queue','Backlog'][i]
      }));
      localStorage.setItem('synchronous.files',JSON.stringify([
        {id:'team',type:'Folder',name:'Operations',parent:null,updated,tasks:tasks.slice(0,3)},
        {id:'review',type:'Folder',name:'Weekly review and project planning',parent:null,updated,tasks:tasks.slice(3)},
        {id:'brief',type:'Note',name:'Launch brief',parent:null,updated,content:'Confirm the dates',starred:true,tabPinned:true},
        {id:'plan',type:'Note',name:'Launch and rollout planning for next quarter',parent:null,updated,content:'Review the full checklist with the project leads before Friday.'}
      ]));
      localStorage.setItem('synchronous.records',JSON.stringify([{
        id:'sync',type:'meeting',title:'Team sync',body:'Review next steps',
        when:new Date(updated-3600000).toISOString(),end:new Date(updated-1800000).toISOString()
      }]));
    });
    const rooms=['Taylor','Sam'].map((name,i)=>({
      id:'room'+i,kind:'direct',name,members:['alex',name],last:'See you soon',updated:Date.now()-i*86400000,unread:i
    }));
    const items=rooms.map(r=>({
      id:r.id,from:r.name+' <sender@example.test>',subject:'Team sync',preview:r.last,
      date:new Date(r.updated).toISOString(),unread:!!r.unread
    }));
    const status={gmail:{configured:true,connected:true,connectionId:'fixture_account',email:'alex@example.test'}};
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==='/api/collab')return route.fulfill({json:{
        user:'alex',name:'Alex',email:'alex@example.test',rooms,channels:[],members:[],workspaces:[]
      }});
      if(url.pathname.startsWith('/api/accounts/')){
        const action=url.pathname.split('/').pop();
        return route.fulfill({json:{status,list:{items}}[action]||{}});
      }
      return route.continue();
    });
    for(const [path,[row,...labels]] of Object.entries(lists)){
      await page.goto(origin+'/'+path,{waitUntil:'domcontentloaded'});
      const rows=page.locator(row);
      await rows.nth(['mail','messages'].includes(path)?1:0).waitFor({timeout:10000});
      for(const mode of ['light','dark']){
        await page.evaluate(theme=>synchronousTheme.set(theme),mode);
        const styles=await rows.evaluateAll((nodes,labels)=>nodes.map(node=>labels.map(selector=>{
          const el=node.querySelector(selector);
          if(!el?.getClientRects().length)throw Error('Missing visible '+selector);
          const css=getComputedStyle(el);
          return [css.fontSize,css.fontWeight,css.color];
        })),labels);
        for(const [name,...details] of styles){
          assert.deepEqual(name.slice(0,2),['13px',['mail','recent'].includes(path)?'600':'500'],path+' '+mode+' title');
          details.forEach(([size,weight,color],i)=>{
            assert.deepEqual([size,weight],['11px','400'],path+' '+mode+' '+labels[i+1]);
            assert.equal(color,details[0][2]);
            assert.notEqual(color,name[2]);
          });
        }
        const preview=path==='mail'?'.mail-summary':labels[1];
        const ends=await rows.evaluateAll((nodes,preview)=>nodes.map(row=>
          row.getBoundingClientRect().right-row.querySelector(preview).getBoundingClientRect().right
        ),preview);
        assert.ok(ends.every(end=>Math.abs(end-76)<1),path+' compact row spacing '+ends);
        if(path==='recent'){
          const markers=rows.locator('.space-file-markers').first();
          assert.equal(await markers.count(),1);
          assert.equal(await markers.isVisible(),false);
          const positions=await rows.evaluateAll(nodes=>nodes.map(row=>{
            const title=row.querySelector('.space-file-name>span').getBoundingClientRect();
            const preview=row.querySelector('.space-file-blurb').getBoundingClientRect();
            const icon=row.querySelector('.space-file-kind svg').getBoundingClientRect();
            const menu=row.querySelector('.file-actions,.space-file-options').getBoundingClientRect();
            const center=rect=>rect.top+rect.height/2;
            return {
              x:icon.left,size:[icon.width,icon.height],gap:title.left-icon.right,
              starts:title.left-preview.left,ends:title.right-preview.right,
              iconOffset:center(icon)-center(row.getBoundingClientRect()),menuOffset:center(menu)-center(preview)
            };
          }));
          for(const pos of positions){
            assert.equal(pos.x,positions[0].x);
            assert.deepEqual(pos.size,[18,18]);
            assert.equal(pos.gap,13);
            assert.equal(pos.starts,0);
            assert.equal(pos.ends,0);
            assert.ok(Math.abs(pos.iconOffset)<1 && Math.abs(pos.menuOffset)<1);
          }
          const kinds=rows.locator('.space-file-kind');
          const snapshot=()=>kinds.evaluateAll(els=>els.map(el=>{
            const label=el.querySelector('span');
            return {
              icon:el.querySelector('svg').getBoundingClientRect().width>0,
              named:!!el.title && el.title===label.textContent,
              compact:label.offsetWidth<=1 && getComputedStyle(label).clipPath!=='none'
            };
          }));
          for(const kind of await snapshot())assert.deepEqual(kind,{icon:true,named:true,compact:true});
          await page.setViewportSize({width:1300,height:740});
          assert.equal(await markers.isVisible(),true);
          for(const kind of await snapshot())assert.deepEqual(kind,{icon:true,named:true,compact:true});
          await page.setViewportSize({width:344,height:740});
        }
        if(path==='tasks')await checkTaskBadges(page);
      }
      console.log(path+' stacked typography passed in both themes');
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
