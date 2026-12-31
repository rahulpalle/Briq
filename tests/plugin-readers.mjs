import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalendarProviders} from '../server/integrations/calendar-providers.mjs';
import {readerAccounts} from '../server/integrations/plugin-readers.mjs';

const origin='https://workspace.example';
const fixtures={
  zoom:['api.zoom.us/v2/users/me/meetings',{meetings:[{topic:'Example'}]}],
  typeform:['api.typeform.com/forms',{items:[{title:'Example'}]}],
  slack:['slack.com/api/conversations.list',{ok:true,channels:[{name:'Example'}]}],
  discord:['discord.com/api/v10/users/@me/guilds',[{name:'Example'}]],
  canva:['api.canva.com/rest/v1/designs',{items:[{title:'Example'}]}],
  box:['api.box.com/2.0/folders/0/items',{entries:[{name:'Example'}]}],
  dropbox:['api.dropboxapi.com/2/files/list_folder',{entries:[{name:'Example'}]}],
  linear:['api.linear.app/graphql',{data:{viewer:{assignedIssues:{nodes:[{identifier:'L-1',title:'Example'}]}}}}],
  todoist:['api.todoist.com/api/v1/tasks',{results:[{content:'Example'}]}],
  github:['api.github.com/user/repos',[{full_name:'Example'}]],
  gitlab:['gitlab.com/api/v4/projects',[{path_with_namespace:'Example'}]],
  asana:['app.asana.com/api/1.0/workspaces',{data:[{name:'Example'}]}],
  googletasks:['tasks.googleapis.com/tasks/v1/users/@me/lists',{items:[{title:'Example',id:'abc'}]}],
  googlechat:['chat.googleapis.com/v1/spaces',{spaces:[{displayName:'Example'}]}],
  googlemeet:['meet.googleapis.com/v2/conferenceRecords',{conferenceRecords:[{space:'Example'}]}],
  todo:['graph.microsoft.com/v1.0/me/todo/lists',{value:[{displayName:'Example',id:'abc'}]}],
  planner:['graph.microsoft.com/v1.0/me/planner/tasks',{value:[{title:'Example'}]}],
  teams:['graph.microsoft.com/v1.0/me/joinedTeams',{value:[{displayName:'Example'}]}],
  sharepoint:['graph.microsoft.com/v1.0/me/followedSites',{value:[{displayName:'Example'}]}]
};
for(const [key,[vendor,name,scope]] of Object.entries(readerAccounts)){
  test(name+' consent, read, denied request and disconnect',async()=>{
    const prefix='SYNCHRONOUS_'+vendor.toUpperCase()+'_CLIENT_';
    const path='/api/accounts/'+key+'/';
    const [route,data]=fixtures[key];
    let cookie='',denied=false;
    const handle=createCalendarProviders({workspaceOrigin:origin,env:{[prefix+'ID']:'client',[prefix+'SECRET']:'secret'},
      upstream:async(target,options)=>{
        const url=new URL(target);
        if(url.pathname.endsWith('token') || url.pathname.endsWith('oauth.v2.access')){
          if(key==='zoom'){
            assert.equal(options.headers.Authorization,'Basic '+Buffer.from('client:secret').toString('base64'));
            assert.equal(options.body.has('client_secret'),false);
          }
          assert.equal(options.body.get('redirect_uri'),origin+path+'callback');
          const auth={access_token:'private-token',expires_in:3600};
          return Response.json(key==='slack'?{ok:true,authed_user:auth}:auth);
        }
        assert.equal(options.headers.Authorization,'Bearer private-token');
        assert.equal(options.redirect,'error');
        if(denied)return new Response('private upstream error',{status:403});
        if(url.pathname.endsWith('/abc/tasks'))return Response.json({[key==='todo'?'value':'items']:[{title:'Example task'}]});
        assert.equal(url.host+url.pathname,route);
        return Response.json(data);
      }});
    async function call(action,method='GET'){
      const headers={origin,cookie,'x-workspace-calendar':'1'};
      const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0];},
        writeHead(status,h){this.status=status;this.location=h.Location;},end(v){if(v)this.data=JSON.parse(v);}};
      await handle({url:path+action,method,headers},res,path+action.split('?')[0]);
      assert.doesNotMatch(JSON.stringify(res),/private-token|private upstream error/);
      return res;
    }
    assert.equal((await call('list')).status,401);
    const auth=new URL((await call('connect')).location);
    assert.equal(auth.searchParams.get(key==='slack'?'user_scope':'scope'),scope || null);
    assert.equal(auth.searchParams.get('redirect_uri'),origin+path+'callback');
    assert.equal((await call('callback?state=invalid&code=x')).status,400);
    const callback='callback?code=x&state='+auth.searchParams.get('state');
    assert.equal((await call(callback)).location,'/plugins');
    assert.equal((await call(callback)).status,400);
    assert.equal((await call('status')).data.connected,true);
    assert.equal((await call('list')).data.items[0].title,key==='linear'?'L-1 Example':key==='slack'?'#Example':'Example');
    if(['googletasks','todo'].includes(key))assert.equal((await call('list?list=abc')).data.items[0].title,'Example task');
    assert.equal((await call('list?list=..')).status,400);
    assert.equal((await call('send','POST')).status,404);
    denied=true;
    assert.equal((await call('list')).status,403);
    assert.equal((await call('disconnect','POST')).status,200);
    assert.equal((await call('list')).status,401);
  });
}

for(const vendor of ['google','microsoft']){
  test(vendor+' calendar still connects and reads events through shared OAuth handler',async()=>{
    const prefix='SYNCHRONOUS_'+vendor.toUpperCase()+'_CLIENT_';
    const path='/api/calendars/'+vendor+'/';
    const handle=createCalendarProviders({workspaceOrigin:origin,env:{[prefix+'ID']:'client',[prefix+'SECRET']:'secret'},
      upstream:async(target,options)=>{
        if(new URL(target).pathname.endsWith('/token')){
          assert.equal(options.body.get('client_secret'),'secret');
          assert.equal(options.body.get('redirect_uri'),origin+path+'callback');
          assert.ok(options.body.get('code_verifier'));
          return Response.json({access_token:'calendar-token',expires_in:3600});
        }
        assert.equal(options.headers.Authorization,'Bearer calendar-token');
        const event={id:'fixture',subject:'Planning',summary:'Planning',
          start:{dateTime:'2026-12-10T10:00:00Z'},end:{dateTime:'2026-12-10T11:00:00Z'}};
        return Response.json({[vendor==='google'?'items':'value']:[event]});
      }});
    let cookie='';
    async function call(action){
      const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0];},
        writeHead(status,h){this.status=status;this.location=h.Location;},end(v){if(v)this.data=JSON.parse(v);}};
      await handle({url:path+action,method:'GET',headers:{cookie}},res,path+action.split('?')[0]);
      return res;
    }
    const auth=new URL((await call('connect')).location);
    assert.equal((await call('callback?code=test&state='+auth.searchParams.get('state'))).location,'/#calendar-connected');
    const result=await call('events?start=2026-12-01&end=2026-12-31');
    assert.equal(result.data.events[0].title,'Planning');
  });
}
