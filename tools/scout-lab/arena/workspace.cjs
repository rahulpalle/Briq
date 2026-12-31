const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const generate=require('../../../tests/scout-exam50-cases.cjs');
const groups={
  automation:[0,3,6,7,8,9,10,11,12,13,17,20,24,25,28,29,30,31,32,33],
  documents:[14,15,16,19,21],
  permissions:[18,22,23,26,27]
};
function cases(seed){
  const start=500+seed%100000;
  return Array.from({length:50},(_,offset)=>{
    const i=start+offset,source=generate(i);
    return {i,items:Object.entries(groups).flatMap(([category,indexes])=>indexes.map(n=>({...source[n],category})))};
  });
}
async function run(dir,seed,workers=2){
  assert(Number.isInteger(seed)&&seed>=0 && seed<2**32 && [1,2,3,4].includes(workers));
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  process.env.SCOUT_EXAM_DIR=dir;
  const {batch}=require('../../../tests/scout-exam50-work.cjs');
  const {browserTest}=require('../../../tests/scout-assessment-browser.cjs');
  const jobs=cases(seed).flatMap(({i,items})=>['text','voice'].map(mode=>({i,items,mode})));
  await browserTest(async open=>{
    await Promise.all(Array.from({length:workers},async()=>{
      while(jobs.length){
        const {i,items,mode}=jobs.shift(),file=path.join(dir,mode+'-'+i+'.json');
        if(fs.existsSync(file))continue;
        let rows;
        await open(async p=>{rows=await batch(p,i,mode,items);});
        assert.equal(rows.length,items.length);
        const out=rows.map(({name,pass,elapsed,issues,question,turns},j)=>({
          name,pass,elapsed,issues,id:question,turns,category:items[j].category,mode:mode==='text'?'chat':'call-transcript'
        }));
        fs.writeFileSync(file+'.partial',JSON.stringify(out),{mode:0o600});
        fs.renameSync(file+'.partial',file);
        console.log(i,mode,rows.filter(r=>r.pass).length,rows.filter(r=>!r.pass).map(r=>r.name+' '+r.issues).join(', '));
      }
    }));
  });
}
module.exports={cases};
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4]||2)).catch(e=>{console.error(e);process.exitCode=1;});
