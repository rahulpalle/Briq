import {catalogKeys,isCatalogAccount,catalogRequest,catalogStatus} from './catalog-accounts.mjs';
import { readerOAuth, readerAccounts, readPlugin } from './plugin-readers.mjs';
import { oneNotePages } from './onenote-pages.mjs';
import { notionPages } from './notion-pages.mjs';
import { handleConnectedApp } from './cloud-apps.mjs';
import { randomBytes, createHash, createHmac } from 'node:crypto';

const catalogs = {
  google: {name:'Google Calendar',auth:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',
    scope:'https://www.googleapis.com/auth/calendar.events',events:'https://www.googleapis.com/calendar/v3/calendars/primary/events'},
  microsoft: {name:'Outlook Calendar',auth:'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token:'https://login.microsoftonline.com/common/oauth2/v2.0/token',scope:'https://graph.microsoft.com/Calendars.ReadWrite',events:'https://graph.microsoft.com/v1.0/me/events'}
};
catalogs.onenote = {...catalogs.microsoft,name:'OneNote',scope:'https://graph.microsoft.com/Notes.ReadWrite'};
catalogs.notion = {name:'Notion',auth:'https://api.notion.com/v1/oauth/authorize',token:'https://api.notion.com/v1/oauth/token',scope:''};
const connectedApps = {
  ...readerAccounts,
  drive: ['google','Google Drive','https://www.googleapis.com/auth/drive.readonly'],
  onedrive: ['microsoft','OneDrive','https://graph.microsoft.com/Files.Read'],
  gmail: ['google','Gmail','https://www.googleapis.com/auth/gmail.modify'],
  outlook: ['microsoft','Outlook','https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read']
};
for (const [key,[provider,name,scope]] of Object.entries(connectedApps)) {
  catalogs[key] = {...(catalogs[provider] || readerOAuth[provider]),name,scope};
}
const mailboxId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
function mailboxGrants(entry) {
  if (!entry) return [];
  const boxes = Array.isArray(entry.mailboxes) ? entry.mailboxes : entry.token || entry.refresh ? [entry] : [];
  return boxes.filter(box => box && (box.token || box.refresh));
}
function storedMailbox(box) {
  const copy = {...box};
  delete copy.pages;
  return copy;
}
function formTokenRequest(provider,config,fields) {
  const headers={Accept:'application/json'};
  const body=new URLSearchParams(fields);
  if(provider==='zoom'){
    headers.Authorization='Basic '+Buffer.from(config.client_id+':'+config.client_secret).toString('base64');
  }else{
    body.set('client_id',config.client_id);
    body.set('client_secret',config.client_secret);
  }
  return {method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(15000)};
}
const nonce = () => randomBytes(32).toString('base64url');
const utc = value => new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + 'Z').toISOString();
function localEvent(provider,event) {
  const google = provider === 'google';
  const allDay = google ? Boolean(event.start?.date) : event.isAllDay;
  const stamp = side => allDay ? (event[side].date || event[side].dateTime.slice(0,10)) : utc(event[side].dateTime);
  return {id:event.id,etag:google ? event.etag : event['@odata.etag'],title:(google ? event.summary : event.subject) || 'Untitled event',
    private:['private','confidential','personal'].includes(google ? event.visibility : event.sensitivity),
    start:stamp('start'),end:stamp('end'),allDay,location:google ? event.location || '' : event.location?.displayName || '',
    availability:(google ? event.transparency === 'transparent' : event.showAs === 'free') ? 'free' : 'busy',
    guests:(event.attendees || []).map(a => google ? a.email : a.emailAddress?.address).filter(Boolean),
    join:google ? event.hangoutLink || event.conferenceData?.entryPoints?.find(entry => entry.entryPointType === 'video')?.uri : event.onlineMeeting?.joinUrl,web:google ? event.htmlLink : event.webLink,
    editable:google ? !event.locked && !!event.organizer?.self : event.isOrganizer === true,
    ...((google
      ? (event.attendees || []).some(person=>person.self && !person.organizer && person.responseStatus==='needsAction')
      : event.isOrganizer===false && event.responseStatus?.response==='notResponded') && {needsRsvp:true}) };
}
function eventPayload(provider,event,creating) {
  const timing = value => event.allDay ? {date:value} : {dateTime:new Date(value).toISOString()};
  if (provider === 'google') {
    const dto = {summary:event.title.trim(),location:event.location || '',start:timing(event.start),end:timing(event.end),transparency:event.availability === 'free' ? 'transparent' : 'opaque'};
    if (creating) {
      if (typeof event.description === 'string' && event.description) dto.description = event.description;
      dto.attendees = event.guests.map(email => ({email}));
      if (event.video) dto.conferenceData = {createRequest:{requestId:event.requestId,conferenceSolutionKey:{type:'hangoutsMeet'}}};
      // Google event IDs use lowercase base32hex characters. The client's stable UUID makes retries idempotent.
      dto.id = event.requestId.replaceAll('-','');
    }
    return dto;
  }
  const stamp = value => ({dateTime:event.allDay ? value + 'T00:00:00' : new Date(value).toISOString().slice(0,-1),timeZone:'UTC'});
  const dto = {subject:event.title.trim(),location:{displayName:event.location || ''},start:stamp(event.start),end:stamp(event.end),
    isAllDay:event.allDay,showAs:event.availability === 'free' ? 'free' : 'busy'};
  if (creating) {
    if (typeof event.description === 'string' && event.description) dto.body = {contentType:'text',content:event.description};
    dto.transactionId = event.requestId;
    dto.attendees = event.guests.map(address => ({emailAddress:{address},type:'required'}));
    if (event.video) { dto.isOnlineMeeting = true; dto.onlineMeetingProvider = 'teamsForBusiness'; }
  }
  return dto;
}

export function createCalendarProviders({env = process.env, upstream = fetch, workspaceOrigin, grants,browserSession,framerReader} = {}) {
  const sessions = new Map(), refreshing=new Map(), pageCaches=new Map();
  const credentials = Object.fromEntries(Object.keys(catalogs).map(key => {
    const prefix = 'SYNCHRONOUS_' + (key === 'onenote' ? 'microsoft' : connectedApps[key]?.[0] || key).toUpperCase();
    return [key,{client_id:env[prefix + '_CLIENT_ID'],client_secret:env[prefix + '_CLIENT_SECRET']}];
  }));
  async function handle(req,res,pathname) {
    const clock = Date.now();
    for (const [id,item] of sessions) if (item.expires < clock) sessions.delete(id);
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)sync_cal=([A-Za-z0-9_-]+)/)?.[1];
    let session = sessions.get(cookie);
    if (session && session.user!==req.workspaceAccount) session=undefined;
    const json = async(status,body) => {
      await session?.persist?.();
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));
    };
    const pageProvider = /^\/api\/(onenote|notion)\//.exec(pathname)?.[1];
    const notePath = Boolean(pageProvider);
    const appPath = pathname.startsWith('/api/accounts/');
    const [, , , segment, subaction] = pathname.split('/');
    const provider = notePath ? pageProvider : segment, action = notePath ? segment : subaction;
    const listAccounts=pathname==='/api/accounts/status' && req.method==='GET';
    if (appPath ? !listAccounts && !isCatalogAccount(provider) && !Object.hasOwn(connectedApps,provider) : !notePath && !['google','microsoft','status'].includes(provider))
      return json(404,{error:'Unknown account.'});
    const origin = workspaceOrigin || 'http://' + req.headers.host;
    const input = new URL(req.url,origin);
    const manual=appPath && isCatalogAccount(provider);
    const authorizing=manual && action==='authorize' && req.method==='POST';
    if(authorizing && (!/^https:\/\//.test(origin) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)))
      return json(403,{error:'Use HTTPS to connect apps.'});
    if(browserSession){
      session=await browserSession(req,res,authorizing || action==='connect' && Boolean(credentials[provider]?.client_id && credentials[provider]?.client_secret));
    }else if (!session && (authorizing || provider === 'status' || action === 'status' || action === 'connect')) {
      if (sessions.size > 1024) return json(429,{error:'Calendar service is busy.'});
      const id = nonce();
      session = {user:req.workspaceAccount,accounts:{},pending:{},expires:clock + 8*3600000};
      sessions.set(id,session);res.setHeader('Set-Cookie','sync_cal=' + id + '; HttpOnly; SameSite=Lax; Path=/api; Max-Age=28800'+(origin.startsWith('https:')?'; Secure':''));
    }
    const persistent=Boolean(grants && req.workspaceAccount);
    const durable=persistent || Boolean(session?.accountBound && req.workspaceAccount);
    const load=key=>persistent?grants.get(req.workspaceAccount,key):session?.accounts[key];
    const store=(key,value)=>{if(persistent)grants.set(req.workspaceAccount,key,value);else session.accounts[key]=value;};
    const forget=key=>{if(persistent)grants.remove(req.workspaceAccount,key);else delete session.accounts[key];};
    const mailboxStatus = (key,entry) => {
      const configured = Boolean(credentials[key].client_id && credentials[key].client_secret);
      const boxes = mailboxGrants(entry);
      let dirty = false;
      for (const box of boxes) if (!box.connectionId) {box.connectionId = nonce(); dirty = true;}
      if (dirty) store(key, Array.isArray(entry?.mailboxes) ? {mailboxes:boxes.map(storedMailbox)} : entry);
      const live = boxes.filter(box => box.expires > clock || box.refresh);
      const primary = live[0];
      return {configured, connected:live.length > 0, ...(primary?.connectionId ? {connectionId:primary.connectionId} : {}),
        ...(primary?.email ? {email:primary.email} : {}),
        mailboxes:live.map(box => ({connectionId:box.connectionId, ...(box.email ? {email:box.email} : {})}))};
    };
    const status = key => {
      const entry=load(key);
      if(isCatalogAccount(key)){
        if(entry && entry.expires<=clock)forget(key);
        return catalogStatus(key,env,entry,clock);
      }
      if (['gmail','outlook'].includes(key)) return mailboxStatus(key,entry);
      const connected = Boolean(entry && (entry.expires>clock || entry.refresh));
      return {configured:Boolean(credentials[key].client_id && credentials[key].client_secret),connected,...(connected && entry?.email ? {email:entry.email} : {})};
    };
    if (listAccounts) return json(200,Object.fromEntries([...Object.keys(catalogs),...catalogKeys].map(key=>[key,status(key)])));
    if ((appPath || notePath) && action === 'status') return json(200,status(provider));
    if (provider === 'status') return json(200,Object.fromEntries(['google','microsoft'].map(key => [key,status(key)])));
    if(manual){
      if(req.method!=='GET' && (req.headers.origin!==origin || req.headers['x-workspace-calendar']!=='1'))
        return json(403,{error:'Open this connection in Briq.'});
      if(!session && !persistent)return json(401,{error:'Check server connection storage and sign in again.'});
      if(action==='disconnect' && req.method==='POST'){
        forget(provider);
        return json(200,{ok:true});
      }
      return catalogRequest(provider,action,req,env,load,store,forget,upstream,json,framerReader);
    }
    if (!Object.hasOwn(catalogs,provider))return json(404,{error:'Unknown account.'});
    const service = catalogs[provider], config = credentials[provider];
    if (action==='connect' && (!config.client_id || !config.client_secret))return json(503,{error:service.name+' credentials are not configured on this server.'});
    if (!session && (!persistent || action==='callback'))return json(401,{error:'Connect the account first.'});
    if (req.method !== 'GET' && (req.headers.origin !== origin || req.headers['x-workspace-calendar'] !== '1'))
      return json(403,{error:'Open the calendar in Synchronous.'});
    const isMailbox=['gmail','outlook'].includes(provider);
    if (action === 'disconnect' && req.method === 'POST') {
      const target = isMailbox ? input.searchParams.get('connection') : '';
      if (target && !mailboxId(target)) return json(400,{error:'Unknown mailbox.'});
      if (target) {
        const left = mailboxGrants(load(provider)).filter(box => box.connectionId !== target).map(storedMailbox);
        if (!left.length) forget(provider);
        else store(provider, left.length === 1 ? left[0] : {mailboxes:left});
      } else forget(provider);
      if(session)delete session.pending[provider];
      return json(200,{ok:true});
    }
    if (!config.client_id || !config.client_secret) return json(503,{error:service.name + ' credentials are not configured on this server.'});
    const redirect_uri = origin + (notePath ? '/api/' + provider : (appPath ? '/api/accounts/' : '/api/calendars/') + provider) + '/callback';
    const returnPath = Object.hasOwn(readerAccounts,provider) ? '/plugins' : appPath ? '/#account-' + provider : notePath ? '/#notes-account' : '/#calendar-connected';
    const redirect = async url => {await session?.persist?.();res.writeHead(302,{Location:url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();};
    if (action === 'connect' && req.method === 'GET') {
      const state = nonce(), verifier = nonce();
      session.pending[provider] = {state,verifier,expires:clock + 600000,settings:input.searchParams.get('return')==='settings'};
      const target = new URL(service.auth);
      if (provider === 'notion') {
        target.search = new URLSearchParams({client_id:config.client_id,response_type:'code',owner:'user',redirect_uri,state});
        return redirect(target.href);
      }
      target.search = new URLSearchParams({client_id:config.client_id,response_type:'code',scope:service.scope,redirect_uri,state,
        code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
      if(Object.hasOwn(readerOAuth,provider)){
        target.searchParams.delete('prompt');
        if(provider==='canva')target.searchParams.set('code_challenge_method','s256');
        if(provider==='slack'){
          target.searchParams.set('user_scope',service.scope);
          target.searchParams.delete('scope');
        }
        if(provider==='dropbox' && durable)target.searchParams.set('token_access_type','offline');
        if(!service.scope)target.searchParams.delete('scope');
      }else if(service.auth===catalogs.google.auth && (durable || provider==='google')){
        target.searchParams.set('include_granted_scopes','true');
        target.searchParams.set('prompt','consent select_account');
        if(durable)target.searchParams.set('access_type','offline');
      }else if(durable)target.searchParams.set('scope',service.scope+' offline_access');
      return redirect(target.href);
    }
    try {
      if (action === 'callback' && req.method === 'GET') {
        const pending = session.pending[provider];
        if (!pending || pending.expires < clock || input.searchParams.get('state') !== pending.state) return json(400,{error:'Authorization expired. Reconnect from the workspace.'});
        delete session.pending[provider];
        if (!input.searchParams.get('code')) return redirect(pending.settings?'/#settings-connections':appPath || notePath ? returnPath : '/#calendar-auth-cancelled');
        const notion = provider === 'notion';
        const result = await upstream(service.token, notion ? {method:'POST',headers:{
          Authorization:'Basic ' + Buffer.from(config.client_id + ':' + config.client_secret).toString('base64'),
          'Content-Type':'application/json','Notion-Version':'2026-12-01'
        },body:JSON.stringify({grant_type:'authorization_code',code:input.searchParams.get('code'),redirect_uri}),signal:AbortSignal.timeout(15000)}
          : formTokenRequest(provider,config,{grant_type:'authorization_code',
          redirect_uri,code:input.searchParams.get('code'),code_verifier:pending.verifier}));
        const responseData = await result.json();
        const auth = provider==='slack' ? responseData.authed_user || {} : responseData;
        if (!result.ok || !auth.access_token) return json(401,{error:'Authorization failed. Check the OAuth registration and callback address.'});
        const grant={token:auth.access_token,refresh:durable?auth.refresh_token:undefined,expires:clock + Number(auth.expires_in || (notion ? 30*86400 : 3600))*1000};
        if (notion) {
          const email = auth.owner?.user?.person?.email;
          if (typeof auth.workspace_name === 'string' && auth.workspace_name.trim()) grant.email = auth.workspace_name.trim().slice(0,120);
          else if (typeof email === 'string' && email.includes('@') && email.length <= 320) grant.email = email;
        }
        if (appPath && ['gmail','outlook'].includes(provider)) {
          // A verified mailbox identity lets the same account recover device drafts after signing in again.
          // An unavailable profile still allows mail access, with recovery confined to this grant.
          grant.connectionId=nonce();
          try {
            const profile=await upstream(provider==='gmail' ? 'https://gmail.googleapis.com/gmail/v1/users/me/profile' :
              'https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName', {headers:{Authorization:'Bearer '+auth.access_token},redirect:'error',signal:AbortSignal.timeout(5000)});
            if (profile.ok) {
              const person=await profile.json(), email=provider==='gmail' ? person.emailAddress : person.mail || person.userPrincipalName;
              const id=provider==='gmail' ? email?.toLowerCase() : person.id;
              if(typeof id==='string' && id && id.length<=512) {
                grant.connectionId=createHmac('sha256',config.client_secret).update(JSON.stringify(['mail-recovery-v1',req.workspaceAccount || null,provider,id])).digest('base64url');
                if(typeof email==='string' && email.includes('@')) grant.email=email;
              }
            }
          } catch { /* A missing profile must not fail the authorized mailbox connection. */ }
        }
        if (!appPath && !notePath && (provider === 'google' || provider === 'microsoft')) {
          // The calendar scope can name the primary calendar without a separate profile permission.
          try {
            const profile = await upstream(provider === 'google'
              ? 'https://www.googleapis.com/calendar/v3/calendars/primary?fields=id'
              : 'https://graph.microsoft.com/v1.0/me/calendar?$select=owner',
              {headers:{Authorization:'Bearer '+auth.access_token},redirect:'error',signal:AbortSignal.timeout(5000)});
            if (profile.ok) {
              const person = await profile.json();
              const email = provider === 'google' ? person.id : person.owner?.address;
              if (typeof email === 'string' && email.includes('@') && email.length <= 320) grant.email = email;
            }
          } catch { /* A missing calendar name must not fail the authorized connection. */ }
        }
        if (isMailbox) {
          const existing = mailboxGrants(load(provider)).filter(box => box.expires > clock || box.refresh);
          const match = grant.email ? existing.findIndex(box => box.email?.toLowerCase() === grant.email.toLowerCase()) : -1;
          if (match >= 0) existing[match] = {...storedMailbox(existing[match]), token:grant.token, refresh:grant.refresh || existing[match].refresh, expires:grant.expires, email:grant.email, connectionId:existing[match].connectionId || grant.connectionId};
          else {
            if (existing.length >= 8) return json(409,{error:'Disconnect a mailbox before connecting another.'});
            existing.push(grant);
          }
          store(provider, existing.length === 1 ? storedMailbox(existing[0]) : {mailboxes:existing.map(storedMailbox)});
        } else store(provider,grant);
        return redirect(pending.settings?'/#settings-connections':returnPath);
      }
      const requested = isMailbox ? input.searchParams.get('connection') || '' : '';
      if (requested && !mailboxId(requested)) return json(400,{error:'Unknown mailbox.'});
      const pickMailbox = () => {
        if (!isMailbox) return load(provider);
        const boxes = mailboxGrants(load(provider)).filter(box => box.expires > Date.now() || box.refresh);
        return requested ? boxes.find(box => box.connectionId === requested) : boxes[0];
      };
      let account = pickMailbox();
      if (isMailbox && requested && !account) return json(404,{error:'That Google account is not connected.'});
      if(durable && account?.refresh && account.expires<=clock+30000){
        const key=req.workspaceAccount+'/'+provider+'/'+(account.connectionId || '');
        const starting=account;
        if(!refreshing.has(key)){
          const renew=(async()=>{
            const response=await upstream(service.token, provider==='notion' ? {method:'POST',headers:{
              Authorization:'Basic ' + Buffer.from(config.client_id + ':' + config.client_secret).toString('base64'),
              'Content-Type':'application/json','Notion-Version':'2026-12-01'
            },body:JSON.stringify({grant_type:'refresh_token',refresh_token:starting.refresh}),redirect:'error',signal:AbortSignal.timeout(15000)}
              : formTokenRequest(provider,config,{grant_type:'refresh_token',refresh_token:starting.refresh}));
            const data=await response.json();
            const current=load(provider);
            const boxes=isMailbox ? mailboxGrants(current) : null;
            const currentBox=boxes ? boxes.find(item => (starting.connectionId && item.connectionId===starting.connectionId) || item.refresh===starting.refresh) : current;
            // A disconnect or fresh consent wins over an already-running refresh.
            if(!currentBox || currentBox.refresh!==starting.refresh || currentBox.token!==starting.token)return;
            if(!response.ok || !data.access_token){
              if(data.error==='invalid_grant'){
                if(boxes && boxes.length>1){
                  const left=boxes.filter(item => item!==currentBox).map(storedMailbox);
                  store(provider,left.length===1 ? left[0] : {mailboxes:left});
                } else forget(provider);
                return;
              }
              throw Error('Account refresh unavailable.');
            }
            const updated={...storedMailbox(currentBox),token:data.access_token,refresh:data.refresh_token || currentBox.refresh,expires:Date.now()+Number(data.expires_in || 3600)*1000};
            if(boxes){
              const next=boxes.map(item => item===currentBox ? updated : storedMailbox(item));
              store(provider,Array.isArray(current?.mailboxes) || next.length>1 ? {mailboxes:next} : updated);
            } else store(provider,updated);
          })().finally(()=>refreshing.delete(key));
          refreshing.set(key,renew);
        }
        await refreshing.get(key);account=pickMailbox();
      }
      if (!account || account.expires <= clock) return json(401,{error:'Reconnect your ' + service.name + ' account.'});
      if (appPath) {
        const cacheId=(req.workspaceAccount || cookie || 'local')+'/'+provider+'/'+(account.connectionId || 'default');
        let pages=pageCaches.get(cacheId);
        if(!pages){pages=new Map();pageCaches.set(cacheId,pages);if(pageCaches.size>256)pageCaches.delete(pageCaches.keys().next().value);}
        account.pages=pages;
        try {
          if(Object.hasOwn(readerAccounts,provider))return await readPlugin(provider,action,req,input,account,upstream,json);
          return await handleConnectedApp(provider,action,req,res,input,account,upstream,json,config.client_secret);
        } catch (error) {
          if (error.status === 401 && account.token) {
            const boxes = isMailbox ? mailboxGrants(load(provider)) : [];
            if (boxes.length > 1) {
              const left = boxes.filter(box => box.token !== account.token).map(storedMailbox);
              if (left.length) store(provider, left.length === 1 ? left[0] : {mailboxes:left});
              else forget(provider);
            } else if (boxes[0]?.token === account.token || load(provider)?.token === account.token) forget(provider);
          }
          return json(error.status || 502,{error:error.status ? error.message : service.name + ' could not complete the request.'});
        }
      }
      if (notePath) return provider === 'notion' ? await notionPages(action,req,input,account.token,upstream,json) : await oneNotePages(action,req,input,account.token,upstream,json);
      const headers = {Authorization:'Bearer ' + account.token,'Content-Type':'application/json',Prefer:'outlook.timezone="UTC"'};
      const read = (url,options={}) => upstream(url,{headers,...options,redirect:'error',signal:AbortSignal.timeout(20000)});
      const google = provider === 'google';
      if (action === 'events' && req.method === 'GET') {
        const start = new Date(input.searchParams.get('start')), end = new Date(input.searchParams.get('end'));
        if (!(end > start) || (end-start) > 370*86400000) return json(400,{error:'Choose a valid calendar range.'});
        let url = new URL(google ? service.events : 'https://graph.microsoft.com/v1.0/me/calendarView');
        url.search = new URLSearchParams(google ? {timeMin:start.toISOString(),timeMax:end.toISOString(),singleEvents:'true',maxResults:'2500'} :
          {startDateTime:start.toISOString(),endDateTime:end.toISOString(),$top:'500',$select:'id,subject,start,end,isAllDay,location,attendees,showAs,webLink,onlineMeeting,isCancelled,isOrganizer,responseStatus,changeKey,sensitivity'});
        const events = [];
        for (let page=0; page<50; page++) {
          const response = await read(url); if (!response.ok) return failed(response);
          const data = await response.json();
          events.push(...(google ? data.items : data.value).filter(event => event.status !== 'cancelled' && !event.isCancelled).map(event => localEvent(provider,event)));
          if (google && data.nextPageToken) url.searchParams.set('pageToken',data.nextPageToken);
          else if (!google && data['@odata.nextLink']) {
            const next = new URL(data['@odata.nextLink']);
            if (next.origin !== 'https://graph.microsoft.com') throw Error();
            url = next;
          } else return json(200,{events});
        }
        return json(422,{error:'Too many events. Choose a shorter calendar view.'});
      }
      if (action !== 'events' || !['POST','PATCH','DELETE'].includes(req.method)) return json(405,{error:'Unknown calendar action.'});
      const chunks=[]; let bytes=0;
      for await (const chunk of req) {bytes+=chunk.length;if(bytes>64000)return json(413,{error:'Event is too large.'});chunks.push(chunk);}
      let data; try {data = JSON.parse(Buffer.concat(chunks).toString());} catch {return json(400,{error:'Invalid event.'});}
      const creating = req.method === 'POST';
      if (!data || (!creating && (typeof data.id !== 'string' || !data.id || !data.etag))) return json(400,{error:'Reopen this event before editing.'});
      const url = new URL(service.events + (creating ? '' : '/' + encodeURIComponent(data.id)));
      if (!creating) headers['If-Match'] = data.etag;
      let body;
      if (req.method !== 'DELETE') {
        if (typeof data.title !== 'string' || !data.title.trim() || !Array.isArray(data.guests) || typeof data.allDay !== 'boolean' ||
            !(new Date(data.end)>new Date(data.start)) || (creating && !/^[a-f0-9-]{36}$/.test(data.requestId)) ||
            (data.allDay && ![data.start,data.end].every(v => /^\d{4}-\d\d-\d\d$/.test(v))))
          return json(400,{error:'Enter a title, start, and later end.'});
        const dto = eventPayload(provider,data,creating);
        if (creating) body = JSON.stringify(dto);
        else {
          // Unedited provider fields may carry room identities, other availability modes or the original time zone.
          const keys = {title:google ? 'summary' : 'subject',location:'location',availability:google ? 'transparency' : 'showAs',start:'start',end:'end'};
          if (!Array.isArray(data.changed) || data.changed.some(key => !Object.hasOwn(keys,key) && key !== 'allDay'))
            return json(400,{error:'Choose fields to update.'});
          const patch = {};
          for (const key of data.changed) {
            if (key === 'allDay') {
              patch.start = dto.start;patch.end = dto.end;
              if (!google) patch.isAllDay = dto.isAllDay;
            } else patch[keys[key]] = dto[keys[key]];
          }
          if (!Object.keys(patch).length) return json(200,{ok:true});
          body = JSON.stringify(patch);
        }
      }
      if (google) {url.searchParams.set('sendUpdates','all');if (creating && data.video) url.searchParams.set('conferenceDataVersion','1');}
      const result = await read(url,{method:req.method,body}); if (!result.ok) return failed(result);
      return json(200,{ok:true});
      async function failed(response) {
        const status = response.status;
        let reason = '', detail = '';
        try {
          const body = await response.json();
          const error = body?.error;
          if (error && typeof error === 'object') {
            reason = String(error.errors?.[0]?.reason || error.code || error.status || '');
            detail = typeof error.message === 'string' ? error.message : '';
          }
        } catch { /* Keep the status message when the provider body is not JSON. */ }
        if (status === 401 && load(provider)?.token===account.token) forget(provider);
        if (google && (reason === 'accessNotConfigured' || /has not been used in project|it is disabled/i.test(detail)))
          return json(403,{error:'Enable the Google Calendar API for this OAuth client, then reconnect.'});
        if (status === 403 && (/insufficient/i.test(reason) || /insufficient/i.test(detail)))
          return json(403,{error:'Reconnect and allow access to your calendar.'});
        const errors = {401:'Reconnect your calendar account.',403:'Your calendar account does not allow this action.',
          404:'The event was removed. Refresh the calendar.',409:'This event may already exist. Refresh the calendar.',412:'The event changed. Refresh it before editing.',429:'Calendar rate limit reached. Try again shortly.'};
        return json(errors[status] ? status : 502,{error:errors[status] || 'Your calendar provider could not complete this request.'});
      }
    } catch {return json(502,{error:'The calendar provider could not be reached.'});}
  }
  // Only expose session validity to the local Mail icon handler.
  handle.hasSession=async (req,res)=>{
    if(workspaceOrigin)return false;
    if(browserSession)return Boolean((await browserSession(req,res,false))?.localSession);
    const id=req.headers.cookie?.match(/(?:^|;\s*)sync_cal=([A-Za-z0-9_-]+)/)?.[1];
    const session=sessions.get(id);
    return Boolean(session && session.expires>Date.now() && session.user===req.workspaceAccount);
  };
  return handle;
}
