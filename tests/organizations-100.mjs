// Run from the repository root with CHROME_PATH set if using system Chrome.
// Each matrix write is checked independently from the owner's account.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const results=[];
async function check(group,name,expected,run){
  const start=performance.now();
  let actual;
  try{actual=await run()}catch(e){actual='Unexpected error '+e.message}
  const pass=actual===expected;
  results.push({group,name,expected,actual,pass,ms:Math.round(performance.now()-start)});
  if(!pass)console.error(name,expected,actual);
}
const db=new PGlite();
const users=Array.from({length:3},()=>randomUUID());
await db.exec(`create role anon;create role authenticated;create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamp,deleted_at timestamp);
create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;`);
for(const migration of ['20261229000100_workspace_organizations','20261229000200_organization_workspace','20261229000300_native_workspace_records','20261230000100_organization_permissions']){
  await db.exec(readFileSync('supabase/migrations/'+migration+'.sql','utf8'));
}
for(const [i,id] of users.entries())await db.query('insert into auth.users values($1,$2,now(),null)',[id,i+'@example.org']);
await db.exec('set role authenticated');
let org=null;
async function query(i,sql,params){
  await db.exec("set test.actor='"+users[i]+"'");
  return (await db.query(sql,params)).rows[0].data;
}
const call=(i,op='list',args='')=>query(i,'select public.briq_organizations($1,$2,$3) data',[op,org,typeof args==='string'?args:JSON.stringify(args)]);
const group=async(...args)=>(await call(...args)).find(g=>g.id===org);
const sync=(i,changes=[])=>query(i,'select public.briq_workspace_records($1,$2) data',[org,JSON.stringify(changes)]);
const member=users[1];
org=(await call(0,'create','Studio'))[0].id;
const test=(name,expected,run)=>check('Membership and administration',name,expected,run);
const reject=(name,pattern,run)=>test(name,pattern,async()=>{
  try{await run();return 'Allowed'}catch(e){return e.message}
});
await test('Creator receives ownership',true,async()=>(await group(0)).owner);
await test('Outsider directory is empty',0,async()=>(await call(2)).length);
await reject('Outsider cannot accept without invitation','Invitation unavailable',()=>call(2,'accept'));
await reject('Unknown email cannot be invited','Verified account required',()=>call(0,'invite','missing@example.org'));
await call(0,'invite','1@example.org');
await test('Pending invite hides member directory',null,async()=>(await group(1)).members);
await reject('Pending member cannot sync records','Membership required',()=>sync(1));
await reject('Duplicate invitation rejected','Already invited or joined',()=>call(0,'invite','1@example.org'));
await test('Declining removes invitation',0,async()=>(await call(1,'decline')).length);
await call(0,'invite','1@example.org');
await test('Accepting reveals both members',2,async()=>(await group(1,'accept')).members.length);
await reject('Invitation cannot be replayed','Invitation unavailable',()=>call(1,'accept'));
await reject('Member cannot promote self','Owner required',()=>call(1,'promote',member));
await reject('Member cannot invite another account','Owner or admin required',()=>call(1,'invite','2@example.org'));
await reject('Member cannot create teams','Owner or admin required',()=>call(1,'team',{title:'Other'}));
await reject('Owner must transfer before leaving','Transfer ownership first',()=>call(0,'leave'));
await test('Promoted admin can create a team','Marketing',async()=>{
  await call(0,'promote',member);
  return (await group(1,'team',{title:'Marketing'})).items.find(x=>x.kind==='team').title;
});
const roleSpec={name:'Restricted',permissions:{}};
await reject('Admin cannot create a custom role','Owner required',()=>call(1,'save-role',roleSpec));
await call(0,'demote',member);
await test('Demoted admin loses audit visibility',false,async()=>(await group(1)).items.some(i=>i.kind==='audit'));
await reject('Unknown permission keys rejected','Invalid permissions',()=>call(0,'save-role',{...roleSpec,permissions:{bad:2}}));
await reject('Unsupported view-only level for Docs rejected','Invalid permissions',()=>call(0,'save-role',{...roleSpec,permissions:{Doc:1}}));
const role=(await group(0,'save-role',roleSpec)).roles[0].id;
const set=permissions=>call(0,'save-role',{...roleSpec,role,permissions});
await call(0,'member-role',{member,role});
await reject('Assigned role cannot be deleted','Role still assigned',()=>call(0,'delete-role',{role}));
const team=(await group(0)).items.find(i=>i.kind==='team').id;
const extra=(await group(0,'save-role',{name:'Sales',permissions:{crm:2}})).roles.find(r=>r.name==='Sales').id;
await call(0,'team-role',{id:team,role:extra});
await set({crm:1});
await call(0,'assign',{id:team,member});
await test('Team edit grant overrides base view',2,async()=>(await sync(1)).permissions.crm);
await test('Removing team membership restores base view',1,async()=>{
  await call(0,'unassign',{id:team,member});return (await sync(1)).permissions.crm;
});
await test('Owner retains full access',true,async()=>Object.values((await sync(0)).permissions).every(v=>v===2));
await test('Team role change is audited',true,async()=>(await group(0)).items.some(i=>i.kind==='audit'&&i.title.includes('Team access · Marketing · Sales')));
const crm={id:'conflict',name:'First',kind:'company'};
const insert={collection:'crm',id:crm.id,after:crm};
await sync(0,[insert]);
await reject('Duplicate record creates a conflict','Workspace record changed',()=>sync(0,[insert]));
await reject('Private meeting credentials rejected','Invalid workspace record',()=>sync(0,[{collection:'events',id:'secret',after:{id:'secret',type:'meeting',when:'2030-01-01',meetingStats:{}}}]));
const date='2030-01-01T09:00';
const hidden={id:'hidden',type:'meeting',when:date};
await sync(0,[{collection:'events',id:hidden.id,after:hidden}]);
await set({events:2});
await reject('Calendar editor cannot convert a restricted meeting','Edit access required',()=>sync(1,[{collection:'events',id:hidden.id,before:hidden,after:{...hidden,type:'event'}}]));
await test('Rejected batch rolls back earlier writes',false,async()=>{
  try{await sync(1,[{collection:'events',id:'batch',after:{id:'batch',type:'event',when:date}},insert])}
  catch(e){if(e.message!=='Edit access required')throw e}
  return (await sync(0)).events.some(r=>r.id==='batch');
});
const native={
  crm:{kind:'company',name:'Company'},folders:{type:'Folder',name:'Project',tasks:[]},
  events:{type:'event',when:date},meetings:{type:'meeting',when:date}
};
async function write(section,label,level,action,verify){
  const expected=level===2?'Saved':'Denied, unchanged';
  await check(section,label,expected,async()=>{
    let denied=false;
    try{await action()}catch(e){
      if(!['Edit access required','Access denied'].includes(e.message))throw e;
      denied=true;
    }
    const changed=await verify();
    return denied?(changed?'Denied but changed':'Denied, unchanged'):(changed?'Saved':'No change');
  });
}
for(const [key,fields] of Object.entries(native)){
  const collection=key==='meetings'?'events':key;
  for(const [level,label] of ['No access','View','Edit'].entries()){
    await set({[key]:level});
    const id=key+level;
    const record={...fields,id};
    const patch=(before,after)=>({collection,id,before,after});
    const read=async(i,idToFind=id)=>(await sync(i))[collection]?.find(r=>r.id===idToFind);
    await sync(0,[patch(null,record)]);
    await check(key,label+' · read',level>0,async()=>Boolean(await read(1)));
    const fresh=id+'new';
    await write(key,label+' · create',level,()=>sync(1,[{collection,id:fresh,after:{...record,id:fresh}}]),async()=>Boolean(await read(0,fresh)));
    const updated={...record,...(key==='folders'?{tasks:[{id:'task',title:'Review'}]}:key==='crm'?{name:'Updated'}:{title:'Updated'})};
    await write(key,label+' · '+(key==='folders'?'add task':'update'),level,()=>sync(1,[patch(record,updated)]),async()=>{
      const row=await read(0);
      return key==='folders'?row.tasks.length===1:key==='crm'?row.name==='Updated':row.title==='Updated';
    });
    const prior=await read(0);
    await write(key,label+' · delete',level,()=>sync(1,[patch(prior,null)]),async()=>!(await read(0)));
  }
}
for(const kind of ['message','file']){
  const key=kind+'s';
  for(const [level,label] of ['No access','View','Edit'].entries()){
    const title=kind+level;
    const find=async(i,name=title)=>(await group(i)).items.find(r=>r.kind===kind&&r.title===name);
    const create=name=>call(1,kind,{title:name,data:'QQ=='});
    await set({[key]:2});
    await create(title);
    const {id}=await find(0);
    await set({[key]:level});
    await check(key,label+' · '+(kind==='file'?'download':'read'),level>0,async()=>{
      if(kind==='message')return Boolean(await find(1));
      try{return await call(1,'download',{id})==='QQ=='}
      catch(e){if(e.message!=='Access denied')throw e;return false}
    });
    await write(key,label+' · create',level,()=>create(title+'new'),async()=>Boolean(await find(0,title+'new')));
    await write(key,label+' · delete own item',level,()=>call(1,'delete',{id}),async()=>!(await find(0)));
  }
}
await call(0,'remove',member);
await reject('Removed member loses native record access','Membership required',()=>sync(1));
await test('Removed workspace disappears from switcher data',0,async()=>(await call(1)).length);
await db.close();
console.log(results.length,'database checks completed');
for(const [file,description] of [
  ['organizations-db.mjs','Upgrade existing data, cross-organization isolation and ownership transfer'],
  ['organizations.cjs','Heading and divider remain stable during loading on mobile and desktop'],
  ['organizations-integration.cjs','Two accounts, workspace switching, Marketing grants and revocation'],
  ['local-login.cjs','Local identity, sign-out and login redirect']
]){
  await check('Regression suites',description,'Exit 0',()=>{
    const proc=spawnSync(process.execPath,['tests/'+file],{encoding:'utf8',timeout:120000});
    return proc.status===0?'Exit 0':(proc.error?.message||proc.stderr||'Exit '+proc.status).slice(-450);
  });
}
const passed=results.filter(r=>r.pass).length;
const lines=['# Briq Organizations test results','',new Date().toISOString()+' UTC · '+passed+' of '+results.length+' passed','',
  'Local PGlite with four migrations and synthetic identities. Browser suites use Playwright and the local server. No production requests are required. Each regression suite counts once. Cases share fixtures within a sequence.',
  '', 'Permission levels are 0 for no access, 1 for view and 2 for edit. Read checks report whether a record was available. Each write is verified separately from the owner account.',
  '', 'Run with `node tests/organizations-100.mjs` from the repo root. Set CHROME_PATH for system Chrome.',''];
let last;
for(const [index,r] of results.entries()){
  if(last!==r.group){
    last=r.group;
    lines.push('','## '+last,'','| # | Test | Expected | Actual | Result | ms |','|---|---|---|---|---|---|');
  }
  lines.push('| '+[index+1,r.name,r.expected,r.actual,r.pass?'PASS':'FAIL',r.ms].map(v=>String(v).replaceAll('|','\\|').replaceAll('\n',' ')).join(' | ')+' |');
}
writeFileSync('organizations-test-report.md',lines.join('\n')+'\n');
console.log(passed,'passed out of',results.length);
if(passed!==results.length||results.length!==100)process.exitCode=1;
