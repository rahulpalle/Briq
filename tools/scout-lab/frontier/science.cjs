// Deterministic final-line check for four public numeric tasks. No partial credit.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {digest}=require('./bank.cjs');
function gradeScience(text,expected){
  const lines=text.trim().split('\n');
  if(/\d[\s*$\\{}]+\d/.test(lines.at(-1)))return false;
  const final=lines.at(-1).replace(/[\s*$]/g,'').replace(/\\(?:\(|\)|\[|\]|boxed|theta)/g,v=>v==='\\theta'?'theta':'').replace(/[{}]/g,'');
  if(lines.filter(l=>/final\s*answer/i.test(l)).length!==1)return false;
  const result=final.match(/^finalanswer[:=]?(?:(?:r|theta|s)=)?(-?\d+(?:\.\d+)?)\.?$/i);
  return !!result && Number(result[1])===expected;
}
if(require.main===module){
  const root=process.argv[2];
  const data=fs.readFileSync(path.join(root,'public.json'));
  assert.equal(digest(data),'2bca8c66b5ac0eb8cab3abe82541d7db1640081e8c8880a1a092714abf8b9737');
  const targets=[19,10,1.56,0.2];
  const rows=JSON.parse(data).rows.filter(t=>t.i===3).map((t,i)=>({...t,science:targets[i]}));
  assert.equal(rows.length,4);
  fs.writeFileSync(path.join(root,'physics.json'),JSON.stringify({rows}),{flag:'wx',mode:0o600});
}
module.exports={gradeScience};
