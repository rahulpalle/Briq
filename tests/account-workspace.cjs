const assert=require('node:assert/strict');
const {chromium}=require('playwright');

async function main(){
  const base=process.env.WORKSPACE_TEST_URL;
  if(!base)throw Error('Set WORKSPACE_TEST_URL to the public workspace under test.');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const pages=await Promise.all([1,2,3].map(()=>browser.newPage()));
    const [owner,editor,outsider]=pages;
    for(const [index,label] of ['OWNER','EDITOR','OUTSIDER'].entries()){
      const page=pages[index];
      const email=process.env['WORKSPACE_'+label+'_EMAIL'],password=process.env['WORKSPACE_'+label+'_PASSWORD'];
      assert.ok(email && password,'Provide completed-onboarding test credentials for '+label);
      await page.goto(base+'/sign-in.html#login');
      await page.getByLabel('Email',{exact:true}).fill(email);
      await page.getByLabel('Password',{exact:true}).fill(password);
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      await page.locator('#workspace-content').waitFor();
    }
    const identities=await Promise.all(pages.map(page=>page.evaluate(()=>window.briqIdentity)));
    assert.equal(new Set(identities.map(account=>account.id)).size,3);
    await editor.reload();
    assert.equal(await editor.evaluate(()=>window.briqIdentity.id),identities[1].id);
    await owner.evaluate(async()=>{
      const file={...create('Note','Account sharing check','An owner created this note.'),parent:null};
      save([...files,file]);await showFileAccess(file);
    });
    const dialog=owner.locator('dialog.access-dialog');
    await dialog.getByRole('button',{name:'Create restricted link'}).click();
    const link=await dialog.getByLabel('Restricted link').inputValue();
    const id=new URL(link).searchParams.get('sharedFile') || new URL(link).pathname.match(/^\/share\/([^/]+)\/file$/)?.[1];
    const api=async(page,action,data)=>{
      const url=base+'/api/collab?'+new URLSearchParams({action,space:'files',id});
      const response=data?await page.request.post(url,{headers:{origin:new URL(base).origin},data}):await page.request.get(url);
      return {status:response.status(),body:await response.json()};
    };
    assert.equal((await api(outsider,'file-open')).status,404);
    await dialog.getByLabel('Member email').fill(identities[1].email);
    await dialog.getByLabel('Access',{exact:true}).selectOption('editor');
    await dialog.getByRole('button',{name:'Grant access'}).click();
    await dialog.getByLabel('Role for '+identities[1].email).waitFor();
    await editor.goto(link);
    await editor.locator('dialog.access-dialog').getByRole('button',{name:'Open in editor'}).click();
    const content=editor.getByLabel('Content',{exact:true});
    await content.fill('Edited by the invited editor.');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await editor.waitForFunction(()=>[...sharedEditingSessions.values()].some(session=>session.status==='Shared · Saved'));
    const latest=await api(owner,'file-open');
    assert.equal(latest.body.file.content,'Edited by the invited editor.');
    assert.equal((await api(owner,'file-access',{member:identities[1].email,role:'viewer',revision:latest.body.revision})).status,200);
    assert.equal((await api(editor,'file-save',{revision:latest.body.revision+1,file:latest.body.file})).status,403);
    assert.equal((await api(owner,'file-access',{member:identities[1].email,role:'remove',revision:latest.body.revision+1})).status,200);
    assert.equal((await api(editor,'file-open')).status,404);
    console.log('PASS account identity after reload, restricted link, shared edit, view-only access and revocation');

    if(process.env.SCOUT_LIVE_MODEL==='1'){
      const page=outsider;
      await page.locator('#assistant').click();
      await page.evaluate(()=>loadAssistantModels());
      await page.getByRole('button',{name:'New Scout conversation'}).click();
      const model=await page.evaluate(()=>resolvedAssistantModel());
      assert.notEqual(model,'local');
      await page.locator('#assistant-file').setInputFiles({name:'stock.txt',mimeType:'text/plain',buffer:Buffer.from('Item: Maple clips. Count: 17.')});
      await page.getByRole('button',{name:'Remove attachment stock.txt'}).waitFor();
      await page.getByPlaceholder('Work with Scout').fill('Create a sheet named Stock Check with Item and Count columns. Copy the one item and its count from the attached file.');
      const post=page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).searchParams.get('action')==='scout',{timeout:90000});
      await page.locator('#assistant-send').click();
      const response=await post;
      assert.equal(response.request().postDataJSON().model,model);
      assert.equal(response.status(),200);
      await page.locator('.workspace-dialog').filter({hasText:/Stock Check|new sheet/i}).getByText('Apply',{exact:true}).click();
      const open=page.locator('#assistant-thread .assistant-file-link').last();
      await open.waitFor({timeout:60000});
      assert.equal(await page.locator('#assistant-thread .assistant-progress').count(),0);
      await open.click();
      await page.waitForFunction(()=>activeEditor?.readFile?.()?.type==='Sheet',null,{timeout:60000});
      const cells=await page.evaluate(async()=>{
        const file=activeEditor.readFile();
        if(!file.officeBlob)return JSON.stringify(file.content);
        const lib=await chartLibrary('workbook');
        const book=lib.read(await (await savedOfficeBlob(file)).arrayBuffer());
        return JSON.stringify(lib.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1}));
      });
      assert.match(cells,/Maple clips/i);assert.match(cells,/17/);
      console.log('PASS real '+model+' read the attachment, created the sheet, cleared progress and opened the expected cells');
    }
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
