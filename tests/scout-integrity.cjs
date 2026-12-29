const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

test('Search indexes file text without running formulas or including form responses',()=>{
  const {search}=require('../src/features/scout/scout-knowledge.js');
  const store=[
    {name:'Doc',type:'Doc',content:{html:'<p class="hiddenAttr">Renewal &amp; sales</p>'}},
    {name:'Sheet',type:'Sheet',content:{worksheets:[{name:'Renewal',rows:[['=1+1']]}]}},
    {name:'Board',type:'Database',content:{records:[{values:{name:'Renewal'}}]}},
    {name:'Survey',type:'Form',content:{fields:[{label:'Renewal date'}],responses:[{text:'HiddenResponse'}]}},
    {name:'Report',type:'Chart',content:{rows:[['Renewal',40]]}}
  ];
  const results=search(store,'renewal');
  assert.equal(results.total,5);
  assert.match(results.items.find(f=>f.name==='Sheet').excerpt,/=1\+1/);
  assert.doesNotMatch(JSON.stringify(results),/HiddenResponse|hiddenAttr/);
});

const actionSource=readFileSync(require.resolve('../src/features/scout/assistant-actions.js'),'utf8');
const recordKey='records',fileKey='synchronous.files';
const oldFiles=[{id:'first'}],oldRecords=[{id:'prior'}];
const nextFiles=[{id:'second'}],nextRecords=[{id:'new'}];

for(const failure of ['ignore files','ignore records','concurrent file save','concurrent record save','quota','none']){
  test('Verify workspace commits with '+failure,()=>{
    const data=new Map([[fileKey,JSON.stringify(oldFiles)],[recordKey,JSON.stringify(oldRecords)]]);
    const concurrent=JSON.stringify([{id:'other window'}]);
    const environment={
      recordsKey:recordKey,files:oldFiles,workspaceRecords:oldRecords,
      mergeChangedRecords:(_,next)=>next,
      workspaceStorage:{
        getItem:key=>data.get(key)??null,
        removeItem:key=>data.delete(key),
        setItem(key,value){
          if(failure==='ignore records'&&key===recordKey)return;
          if(key===fileKey){
            if(failure==='ignore files')return;
            if(failure==='quota')throw Error('Out of space');
            if(failure==='concurrent file save')value=concurrent;
            if(failure==='concurrent record save')data.set(recordKey,concurrent);
          }
          data.set(key,value);
        }
      }
    };
    const commit=runInNewContext(actionSource+'\n;commitScoutRecords',environment);
    if(failure==='none')commit(nextFiles,nextRecords,true);
    else assert.throws(()=>commit(nextFiles,nextRecords,true),/could not be verified|Out of space/);
    const saved=failure==='none';
    assert.equal(environment.files,saved?nextFiles:oldFiles);
    assert.equal(environment.workspaceRecords,saved?nextRecords:oldRecords);
    assert.equal(data.get(fileKey),failure==='concurrent file save'?concurrent:JSON.stringify(saved?nextFiles:oldFiles));
    assert.equal(data.get(recordKey),failure==='concurrent record save'?concurrent:JSON.stringify(saved?nextRecords:oldRecords));
  });
}

test('Recall respects opt-in, deduplicates entries and isolates project memories',()=>{
  const memorySource=readFileSync(require.resolve('../src/features/scout/scout-memory.js'),'utf8');
  const memories=[
    {project:'elsewhere',text:'Hidden billing detail',at:10},
    {project:'this',text:'Match this format',at:4},
    {project:null,text:'Use consistent billing periods.',at:3},
    {project:null,text:'Match this format',at:1}
  ];
  let enabled=false;
  const recall=runInNewContext(memorySource+'\n;scoutRecall',{
    workspaceStorage:{getItem:()=>JSON.stringify(memories)},
    workspacePreference:()=>String(enabled),scoutKnowledge:require('../src/features/scout/scout-knowledge.js')
  });
  assert.equal(recall('this','billing').length,0);
  enabled=true;
  const selected=Array.from(recall('this','billing'));
  assert.deepEqual(selected,['Use consistent billing periods.','Match this format']);
  assert.equal(recall(null,'billing').includes('Hidden billing detail'),false);
});
