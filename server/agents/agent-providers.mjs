import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import shared from '../../src/features/agents/agent-events.js';
import {mailText} from './agent-web.mjs';
const {localClock}=shared;

const fail=(message,status=502)=>{throw Object.assign(Error(message),{status});};
const address=value=>/[^\s<>,"]+@[^\s<>,"]+/.exec(String(value || ''))?.[0] || '';
const names={gmail:'Gmail',outlook:'Outlook',google:'Google Calendar',microsoft:'Outlook Calendar',notion:'Notion'};

// Calls the same provider handler the browser uses, on behalf of one account.
export function providerBridge({handle,origin}){
  return function open(account,cookie){
    let queue=Promise.resolve(),status,pages;
    const host=new URL(origin).host;
    async function once(path,params,data){
      const query=new URLSearchParams(Object.entries(params || {}).filter(([,v])=>v));
      const req=Object.assign(Readable.from(data?[Buffer.from(JSON.stringify(data))]:[]),{method:data?'POST':'GET',url:path+(query.size?'?'+query:''),
        workspaceAccount:account,headers:{host,...(cookie?{cookie}:{}),...(data?{origin,'x-workspace-calendar':'1','content-type':'application/json'}:{})}});
      let code=200,out='';
      const res={setHeader(){},writeHead(value){code=value;},end(value){out=String(value || '');}};
      await handle(req,res,path);
      let value;
      try{value=JSON.parse(out);}catch{fail('The connected account did not answer.');}
      if(code>=300)fail(value.error || 'The connected account could not complete the request.',code);
      return value;
    }
    // One call at a time, because refreshing a token rewrites the account record.
    const request=(path,params,data)=>{
      const run=queue.then(async()=>{
        try{return await once(path,params,data);}
        catch(error){
          const conflict=error.status===412 || /conflict|precondition/i.test((error.constructor?.name || '')+' '+(error.message || ''));
          if(error.status && !conflict || data && conflict)fail(error.status && !conflict?error.message:'The connected account could not complete the request.',conflict?502:error.status);
          if(!conflict)fail('The connected account is unavailable right now.');
          return once(path,params,data).catch(next=>fail(next.status?next.message:'The connected account is unavailable right now.',next.status || 502));
        }
      });
      queue=run.catch(()=>{});
      return run;
    };
    const accounts=()=>status ||= request('/api/accounts/status').catch(error=>{status=null;throw error;});
    async function mailboxes(){
      const all=await accounts();
      return ['gmail','outlook'].flatMap(provider=>(all[provider]?.mailboxes || []).map(box=>({provider,box:box.connectionId,email:box.email || '',label:box.email || names[provider]})));
    }
    const rows=(box,items,folder='inbox')=>(items || []).map(item=>({id:box.provider+':'+item.id,box:box.box,from:item.fromName || item.from || '',
      address:address(item.from),to:folder==='sent' || folder==='all'?String(item.to || '').slice(0,300):'',thread:String(item.threadId || '').slice(0,300),
      subject:String(item.subject || '').slice(0,300),date:item.date || '',at:Date.parse(item.date) || 0,unread:item.unread===true,starred:item.starred===true,
      body:String(item.preview || '').slice(0,400)}));
    const split=row=>{const at=row.id.indexOf(':');return {provider:row.id.slice(0,at),id:row.id.slice(at+1)};};
    const mailPath=(row,action)=>'/api/accounts/'+split(row).provider+'/'+action;
    async function each(load){
      const boxes=(await mailboxes()).slice(0,3);
      if(!boxes.length)fail('No mailbox is connected. Connect Gmail or Outlook in Mail.',404);
      const out=[],errors=[];
      for(const box of boxes){try{out.push(...await load(box));}catch(error){errors.push(error);}}
      if(errors.length===boxes.length)throw errors[0];
      return out.sort((a,b)=>b.at-a.at);
    }
    return {
      async connected(){
        const all=await accounts();
        return {mail:await mailboxes(),calendar:['google','microsoft'].filter(key=>all[key]?.connected).map(key=>names[key]),notion:Boolean(all.notion?.connected)};
      },
      mailboxes,
      async mail(folder='inbox',{pages=folder==='inbox'?2:1,q=''}={}){
        return (await each(async box=>{
          const list=[];let cursor='';
          for(let page=0;page<pages;page++){
            let result;
            try{result=await request('/api/accounts/'+box.provider+'/list',{folder,q,cursor,connection:box.box});}
            catch(error){if(page)break;throw error;}
            list.push(...rows(box,result.items,folder));
            if(!result.next || result.next===cursor)break;
            cursor=result.next;
          }
          return list;
        })).slice(0,40);
      },
      searchMail:q=>each(async box=>rows(box,(await request('/api/accounts/'+box.provider+'/list',{folder:'all',q:q.slice(0,160),connection:box.box})).items,'all')),
      async message(row){
        const item=await request(mailPath(row,'message'),{id:split(row).id,connection:row.box});
        return {from:item.from,to:item.to,replyTo:item.details?.replyTo || undefined,subject:item.subject,date:item.date,
          canUnsubscribe:Boolean(item.details?.unsubscribe) || undefined,
          attachments:(item.attachments || []).filter(file=>!file.cid).map(file=>file.name).slice(0,10),
          body:(item.html?mailText(item.body):String(item.body || '')).slice(0,9000) || item.preview || ''};
      },
      async archive(row){await request(mailPath(row,'archive'),{connection:row.box},{id:split(row).id,undo:false,connectionId:row.box});},
      async sendMail(target,{subject,body}){
        const box=(await mailboxes()).find(item=>item.provider===target.provider && item.box===target.box);
        if(!box)fail('The mailbox this automation sends from is no longer connected.',409);
        const base='/api/accounts/'+box.provider+'/';
        const draft=await request(base+'draft',{connection:box.box},{connectionId:box.box,to:target.to,subject,body,html:false,returnMessageId:true});
        if(!draft.id)fail('The mailbox did not save the draft.');
        const params={connection:box.box},identity={id:draft.id,connectionId:box.box};
        try{
          const sent=await request(base+'send',params,{...identity,returnMessageId:true});
          if(sent?.ok===true && (!draft.lookup || (box.provider==='gmail' && sent.messageId)))return sent;
        }catch(error){
          if(error.status>=400 && error.status<500 && error.status!==408)throw error;
        }
        // Never replay a write after an ambiguous response, even when a
        // scheduled job cannot ask its owner to check Sent immediately.
        if(draft.lookup)for(const delay of [0,800,2000]){
          if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
          try{
            const receipt=await request(base+'send-status',params,{...identity,lookup:draft.lookup});
            if(receipt?.ok===true && receipt.recovered===true && receipt.messageId)return receipt;
          }catch(error){
            if(error.status>=400 && error.status<500 && ![404,408].includes(error.status))break;
          }
        }
        fail('Delivery was not confirmed. Check Drafts and Sent before sending again.',502);
      },
      async events(zone,now=Date.now()){
        const all=await accounts(),keys=['google','microsoft'].filter(key=>all[key]?.connected);
        if(!keys.length)fail('No Google or Outlook calendar is connected.',404);
        const out=[];
        for(const key of keys){
          const {events}=await request('/api/calendars/'+key+'/events',{start:iso(now-2*86400000),end:iso(now+14*86400000)});
          for(const event of events || []){
            const startAt=Date.parse(event.start),endAt=Date.parse(event.end);
            if(!Number.isFinite(startAt))continue;
            out.push({id:createHash('sha256').update(key+event.id).digest('hex').slice(0,24),title:String(event.title).slice(0,300),
              type:!event.allDay && (event.join || event.guests?.length>1)?'meeting':'event',
              when:event.allDay?event.start:localClock(zone,startAt).stamp,end:event.allDay?event.end:Number.isFinite(endAt)?localClock(zone,endAt).stamp:'',
              startAt,endAt:endAt>startAt?endAt:startAt+1800000,location:String(event.location || '').slice(0,200),
              notes:[names[key],...(event.guests?.length?['Guests: '+event.guests.slice(0,15).join(', ')]:[]),...(event.needsRsvp?['You have not replied to this invitation.']:[])].join('. ')});
          }
        }
        return out;
      },
      async notion({id,find}){
        if(id){
          const known=(await this.notionPages()).find(page=>page.id===id);
          if(known?.kind==='database'){
            const {rows:table}=await request('/api/notion/table',{id});
            return {title:known.title,rows:table.slice(0,80),total:Math.max(0,table.length-1)};
          }
          const page=await request('/api/notion/content',{id});
          return {title:page.title,url:page.web,content:String(page.content || '').slice(0,9000),todos:(page.items || []).slice(0,30)};
        }
        const words=String(find || '').toLowerCase().split(/\s+/).filter(Boolean);
        const pages=(await this.notionPages()).filter(page=>!words.length || words.some(word=>page.title.toLowerCase().includes(word)));
        return {pages:pages.slice(0,30).map(({id,title,kind})=>({id,title,kind})),hint:pages.length?'Read one by passing its id as topic.':'No matching page among the 150 most recent.'};
      },
      notionPages(){
        return pages ||= (async()=>{
          const list=[];let cursor='';
          for(let i=0;i<3;i++){const data=await request('/api/notion/pages',{cursor});list.push(...data.pages);if(!data.cursor)break;cursor=data.cursor;}
          return list;
        })().catch(error=>{pages=null;throw error;});
      }
    };
  };
}
const iso=at=>new Date(at).toISOString();
