const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const {validateAssistantActions}=require('../src/features/scout/assistant-actions.js');

const types=['Sheet','Chart','Note','Doc'];
function pack(label){
  return Array.from({length:32},(_,i)=>{
    const fileType=types[i%4],region=1+Math.floor(i/4);
    const name=label+' region '+region+' '+fileType;
    const rows=[['Month','Total'],['Jan',region],['Feb',region*7]];
    return fileType==='Note'?{action:'create_note',name,text:'Summary '+name}:
      {action:'write_file',fileType,name,text:JSON.stringify(fileType==='Doc'?'Brief '+name:rows)};
  });
}
const first=pack('North'),second=pack('South');
assert.throws(()=>validateAssistantActions([...first,second[0]]),/32 actions/);
for(const action of [{action:'rename',file:'a',name:'b'},{action:'draft_email',subject:'test'},{action:'schedule_event',title:'a',start:'2030-02-01'}]){
  assert.throws(()=>validateAssistantActions([...first.slice(0,12),action]),/twelve actions/);
}
console.log('PASS bulk creation retains limits on edits, drafts and events');
test(async({page,call,type,wait,pane})=>{
  page.setDefaultTimeout(45000);
  const check=async actions=>{
    const files=await page.evaluate(names=>JSON.parse(workspaceStorage.getItem('synchronous.files')).filter(f=>names.includes(f.name)),actions.map(a=>a.name));
    assert.equal(files.length,actions.length);
    assert.equal(new Set(files.map(f=>f.id)).size,actions.length);
    for(const a of actions){
      const file=files.find(f=>f.name===a.name);
      assert.equal(file.type,a.fileType||'Note');
      if(file.type==='Sheet')assert.deepEqual(file.content,JSON.parse(a.text).map(r=>r.map(String)));
      else if(file.type==='Chart')assert.deepEqual(file.content.rows.map(r=>r.map(String)),JSON.parse(a.text).slice(1).map(r=>r.map(String)));
      else assert.equal(file.content,file.type==='Note'?a.text:JSON.parse(a.text));
    }
  };
  for(const label of ['North','South']){
    await type('Build the regional pack for '+label+' with eight spreadsheets, eight charts, eight notes and eight documents.');
    await page.waitForFunction(label=>files.filter(f=>f.name?.startsWith(label+' region ')).length===32,label);
    await wait();
    await check(pack(label));
    for(const name of types){
      const title=pane(name+'s').locator('.scout-output-tools > span');
      await title.filter({hasText:label+' region 8 '+name}).waitFor();
    }
    assert.equal(await call.locator('.scout-live iframe:visible').count(),4);
    console.log('PASS '+label+' pack, 32 files and 4 latest previews');
  }
  const rejected=await page.evaluate(()=>{
    const before=files.length;
    const actions=Array.from({length:32},(_,i)=>({action:'write_file',fileType:'Doc',name:'Invalid '+i,text:'"content"'}));
    actions[31].name=actions[0].name;
    try{prepareAssistantActions(actions,null,[]);}catch(e){return files.length===before && /already exists/.test(e.message);}
    return false;
  });
  assert(rejected,'duplicate in last position must reject the full batch');
  await call.locator('.end-voice').click();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof files!=='undefined' && files.some(f=>f.name==='South region 8 Doc'));
  await check([...first,...second]);
  console.log('PASS all 64 saved files after reload and duplicate rejected atomically');
},prompt=>prompt.includes('North')?first:second).catch(e=>{console.error(e);process.exitCode=1;});
