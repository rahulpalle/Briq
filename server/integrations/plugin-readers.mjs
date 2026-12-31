// Fixed upstream routes. Only task list identifiers come from the browser.
const graph = 'https://graph.microsoft.com/v1.0/me/';
const tasks = 'https://tasks.googleapis.com/tasks/v1/';
const google = (name, scope) => ['google',name,'https://www.googleapis.com/auth/'+scope];
const microsoft = (name, scope) => ['microsoft',name,'https://graph.microsoft.com/'+scope];
export const readerOAuth = {
  zoom:{auth:'https://zoom.us/oauth/authorize',token:'https://zoom.us/oauth/token'},
  typeform:{auth:'https://api.typeform.com/oauth/authorize',token:'https://api.typeform.com/oauth/token'},
  slack:{auth:'https://slack.com/oauth/v2/authorize',token:'https://slack.com/api/oauth.v2.access'},
  discord:{auth:'https://discord.com/oauth2/authorize',token:'https://discord.com/api/oauth2/token'},
  box:{auth:'https://account.box.com/api/oauth2/authorize',token:'https://api.box.com/oauth2/token'},
  canva:{auth:'https://www.canva.com/api/oauth/authorize',token:'https://api.canva.com/rest/v1/oauth/token'},
  linear:{auth:'https://linear.app/oauth/authorize',token:'https://api.linear.app/oauth/token'},
  todoist:{auth:'https://app.todoist.com/oauth/authorize',token:'https://api.todoist.com/oauth/access_token'},
  dropbox:{auth:'https://www.dropbox.com/oauth2/authorize',token:'https://api.dropboxapi.com/oauth2/token'},
  github:{auth:'https://github.com/login/oauth/authorize',token:'https://github.com/login/oauth/access_token'},
  gitlab:{auth:'https://gitlab.com/oauth/authorize',token:'https://gitlab.com/oauth/token'},
  asana:{auth:'https://app.asana.com/-/oauth_authorize',token:'https://app.asana.com/-/oauth_token'}
};
export const readerAccounts = {
  zoom:['zoom','Zoom',''],
  typeform:['typeform','Typeform','forms:read'],
  slack:['slack','Slack','channels:read'],
  discord:['discord','Discord','guilds'],
  box:['box','Box','root_readonly'],
  canva:['canva','Canva','design:meta:read'],
  linear:['linear','Linear','read'],
  todoist:['todoist','Todoist','data:read'],
  dropbox:['dropbox','Dropbox','files.metadata.read'],
  github:['github','GitHub',''],
  gitlab:['gitlab','GitLab','read_api'],
  asana:['asana','Asana','workspaces:read'],
  googletasks: google('Google Tasks','tasks.readonly'),
  googlechat: google('Google Chat','chat.spaces.readonly'),
  googlemeet: google('Google Meet','meetings.space.readonly'),
  todo: microsoft('Microsoft To Do','Tasks.Read'),
  planner: microsoft('Microsoft Planner','Tasks.Read'),
  teams: microsoft('Microsoft Teams','Team.ReadBasic.All'),
  sharepoint: microsoft('Microsoft SharePoint','Sites.Read.All')
};

const routes = {
  zoom: () => ['https://api.zoom.us/v2/users/me/meetings?type=scheduled&page_size=100','meetings',m=>[m.topic,m.timezone,m.start_time]],
  typeform: () => ['https://api.typeform.com/forms?page_size=100','items',f=>[f.title,'',f.last_updated_at]],
  slack: () => ['https://slack.com/api/conversations.list?types=public_channel&exclude_archived=true&limit=100','channels',c=>['#'+c.name,c.purpose?.value]],
  discord: () => ['https://discord.com/api/v10/users/@me/guilds?limit=200',null,g=>[g.name]],
  box: () => ['https://api.box.com/2.0/folders/0/items?limit=100','entries',f=>[f.name,f.type]],
  canva: () => ['https://api.canva.com/rest/v1/designs','items',d=>[d.title || d.id]],
  linear: () => ['https://api.linear.app/graphql','nodes',i=>[i.identifier+' '+i.title,i.state?.name],
    {query:'query { viewer { assignedIssues(first: 50) { nodes { identifier title state { name } } pageInfo { hasNextPage } } } }'}],
  todoist: () => ['https://api.todoist.com/api/v1/tasks?limit=50','results',t=>[t.content,'',t.due?.date]],
  dropbox: () => ['https://api.dropboxapi.com/2/files/list_folder','entries',f=>[f.name,f['.tag'],f.server_modified],{path:'',limit:100}],
  github: () => ['https://api.github.com/user/repos?visibility=public&sort=updated&per_page=100',null,r=>[r.full_name,r.description,r.updated_at]],
  gitlab: () => ['https://gitlab.com/api/v4/projects?membership=true&simple=true&per_page=100',null,r=>[r.path_with_namespace,r.visibility,r.last_activity_at]],
  asana: () => ['https://app.asana.com/api/1.0/workspaces?limit=100','data',w=>[w.name]],
  googletasks: id => id
    ? [tasks+'lists/'+id+'/tasks?maxResults=100','items',t=>[t.title,t.status,t.due]]
    : [tasks+'users/@me/lists?maxResults=100','items',t=>[t.title,'','',t.id]],
  googlechat: () => ['https://chat.googleapis.com/v1/spaces?pageSize=100','spaces',s=>[s.displayName || s.name,s.spaceType]],
  googlemeet: () => ['https://meet.googleapis.com/v2/conferenceRecords?pageSize=100','conferenceRecords',r=>[r.space || r.name,r.endTime?'Ended':'In progress',r.startTime]],
  todo: id => id
    ? [graph+'todo/lists/'+id+'/tasks?$select=title,status,dueDateTime','value',t=>[t.title,t.status,t.dueDateTime?.dateTime?.slice(0,10)]]
    : [graph+'todo/lists','value',t=>[t.displayName,'','',t.id]],
  planner: () => [graph+'planner/tasks','value',t=>[t.title,(t.percentComplete ?? 0)+'% complete',t.dueDateTime]],
  teams: () => [graph+'joinedTeams','value',t=>[t.displayName,t.description]],
  sharepoint: () => [graph+'followedSites','value',s=>[s.displayName || s.name,s.webUrl]]
};
const text = value => typeof value==='string' ? value.slice(0,1024) : '';
export async function readPlugin(provider,action,req,input,account,upstream,json) {
  if(req.method!=='GET' || action!=='list')return json(404,{error:'Unknown plugin action.'});
  const list=input.searchParams.get('list');
  if(list!==null && (!['googletasks','todo'].includes(provider) || !/^[A-Za-z0-9_+=-]{1,1024}$/.test(list)))
    return json(400,{error:'Choose a task list.'});
  const [url,key,project,body]=routes[provider](list && encodeURIComponent(list));
  const headers={'User-Agent':'Briq',Accept:'application/json',Authorization:'Bearer '+account.token};
  if(body)headers['Content-Type']='application/json';
  const response=await upstream(url,{headers,method:body?'POST':'GET',body:JSON.stringify(body),
    redirect:'error',signal:AbortSignal.timeout(15000)});
  if(response.status===401)throw Object.assign(new Error('Reconnect your account.'),{status:401});
  if(response.status===403)return json(403,{error:'Check API enablement, account permissions and administrator consent.'});
  if(response.status===429)return json(429,{error:'Provider rate limit reached. Try again later.'});
  if(!response.ok)return json(502,{error:'The provider could not load these records.'});
  const payload=await response.json();
  const data=provider==='linear'?payload.data?.viewer?.assignedIssues:payload;
  if(!data || payload.ok===false || payload.errors?.length)return json(502,{error:'Unable to retrieve records.'});
  const rows=key===null ? data : data[key] ?? (provider.startsWith('google')?[]:null);
  if(!Array.isArray(rows))return json(502,{error:'Unexpected provider response.'});
  const items=rows.map(row=>{
    const [title,detail,date,id]=project(row);
    return {title:text(title)||'Untitled',detail:text(detail),date:text(date),list:text(id)};
  });
  return json(200,{items,partial:Boolean(data.next_page_token || data.page_count>1 || data.response_metadata?.next_cursor || data.continuation || data.total_count>rows.length ||
    (provider==='discord' && rows.length===200) || data.pageInfo?.hasNextPage || data.has_more || data.next_cursor || data.nextPageToken || data['@odata.nextLink'] || data.next_page ||
    response.headers.get('link')?.includes('rel="next"'))});
}
