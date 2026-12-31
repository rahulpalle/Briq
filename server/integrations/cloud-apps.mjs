import {BlockList} from 'node:net';
import {lookup} from 'node:dns/promises';
import {get} from 'node:https';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const drive = 'https://www.googleapis.com/drive/v3/files';
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me';
const graph = 'https://graph.microsoft.com/v1.0/me';
const formats = {
  document: ['docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  spreadsheet: ['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  presentation: ['pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  drawing: ['svg','image/svg+xml']
};
const importable = new Set(['doc','docx','odt','rtf','xlsx','xls','ods','pptx','ppt','odp','odg','svg','vsd','vdx','vsdx','csv']);
const fileKinds = {
  loop: {ext:new Set(['loop','fluid'])},
  whiteboard: {ext:new Set(['whiteboard'])},
  clipchamp: {ext:new Set(['clipchamp'])},
  form: {mime:'application/vnd.google-apps.form'},
  site: {mime:'application/vnd.google-apps.site'},
  vid: {mime:'application/vnd.google-apps.vid'},
  document: {mime:'application/vnd.google-apps.document', ext:new Set(['doc','docx','odt','rtf'])},
  spreadsheet: {mime:'application/vnd.google-apps.spreadsheet', ext:new Set(['xls','xlsx','ods','csv'])},
  presentation: {mime:'application/vnd.google-apps.presentation', ext:new Set(['ppt','pptx','odp'])},
  drawing: {mime:'application/vnd.google-apps.drawing', ext:new Set(['svg','odg','vsd','vdx','vsdx'])}
};
const fileLimit = 32 * 1024 * 1024;
const graphSelect = 'id,name,webUrl,file,folder,size,lastModifiedDateTime';
const driveFields = 'id,name,mimeType,modifiedTime,size,webViewLink,capabilities(canDownload)';
const messageFields = 'id,conversationId,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,webLink,isDraft,hasAttachments,flag';
const mailboxFolders = {inbox:['INBOX','inbox'],sent:['SENT','sentitems'],drafts:['DRAFT','drafts'],trash:['TRASH','deleteditems'],starred:['STARRED',null],important:['IMPORTANT',null],scheduled:['SCHEDULED','outbox'],archive:[null,'archive'],all:[null,null],spam:['SPAM','junkemail'],shared:[null,null]};

function fail(status,message) { throw Object.assign(new Error(message),{status}); }
function idPart(value) {
  if (typeof value !== 'string' || !value || value.length > 1024 || /[\x00-\x20/\\]/.test(value) || /^\.{1,2}$/.test(value)) fail(400,'Choose an item from the list.');
  return encodeURIComponent(value);
}
function checked(response) {
  if (!response.ok) {
    const message = {401:'Reconnect the account.',403:'The provider denied permission for this item.',404:'The item is no longer available.',429:'The provider rate limit was reached.'};
    fail(message[response.status] ? response.status : 502,message[response.status] || 'The provider could not complete the operation.');
  }
  return response;
}
async function bounded(body,max) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of body) {
    bytes += chunk.length;
    if (bytes > max) fail(413,'This item exceeds the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
// Resolve once and pin the public address on each hop. Never forward provider
// credentials, browser cookies or referer headers to a sender's image server.
const privateNetworks=new BlockList();
for (const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8',
  '169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24',
  '192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [address,bits]=subnet.split('/');
  privateNetworks.addSubnet(address,Number(bits));
}
async function mailImage(url,signal,hops=0) {
  if (url.protocol!=='https:' || url.username || url.password || url.port || hops>3 ||
      url.href.length>8192 || url.hostname.startsWith('[')) fail(400,'Unsupported image.');
  const {address}=await lookup(url.hostname,{family:4});
  if (privateNetworks.check(address)) fail(400,'Unsupported image.');
  const response=await new Promise((resolve,reject)=>{
    get(url,{agent:false,signal,family:4,lookup:(_host,_options,done)=>done(null,address,4)},
      resolve).on('error',reject);
  });
  if ([301,302,303,307,308].includes(response.statusCode) && response.headers.location) {
    response.destroy();
    return mailImage(new URL(response.headers.location,url),signal,hops+1);
  }
  const type=response.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (response.statusCode!==200 || !/^image\/(png|jpeg|gif|webp|avif)$/.test(type)) {
    response.destroy();
    fail(404,'Image unavailable.');
  }
  const bytes=await bounded(response,3*1024*1024);
  return {type,data:bytes.toString('base64')};
}

function cloudFile(raw,google) {
  const folder = google ? raw.mimeType === 'application/vnd.google-apps.folder' : !!raw.folder;
  const format = google && raw.mimeType?.startsWith('application/vnd.google-apps.') ? formats[raw.mimeType.slice('application/vnd.google-apps.'.length)] : null;
  const ext = format?.[0] || /\.([a-z\d]+)$/i.exec(raw.name)?.[1]?.toLowerCase();
  return {id:raw.id,name:raw.name,folder,ext:!folder && (format || !raw.mimeType?.startsWith('application/vnd.google-apps.')) && importable.has(ext) && raw.capabilities?.canDownload !== false ? ext : null,
    web:google ? raw.webViewLink : raw.webUrl,updated:google ? raw.modifiedTime : raw.lastModifiedDateTime};
}
function cleanGmailSnippet(value) {
  const named = {amp:'&',apos:"'",quot:'"',lt:'<',gt:'>',nbsp:' ',shy:'',zwnj:'',ensp:' ',emsp:' ',thinsp:' '};
  return (value || '').replace(/&(#[0-9]+|#x[0-9a-f]+|[a-z]+);/gi,(entity,key)=>{
    if (key[0] !== '#') return Object.hasOwn(named,key.toLowerCase()) ? named[key.toLowerCase()] : entity;
    const hex = key[1].toLowerCase() === 'x';
    const code = parseInt(key.slice(hex ? 2 : 1),hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }).replace(/[\u00ad\u034f\u200b\u2060\u200e\u200f\ufeff]/gu,'').replace(/(?:^|\s)[\u200c\u200d]+(?=\s|$)/gu,' ').replace(/[\s\u200c]{2,}/gu,' ').trim().replace(/\s+(…|\.{3})$/u,'$1');
}
function mailHeaderDetails(data,google) {
  const headers=(google ? data.payload?.headers : data.internetMessageHeaders) || [];
  const values=name=>headers.filter(h=>h.name.toLowerCase()===name).map(h=>h.value);
  const recipients=list=>(list || []).map(({emailAddress:{name,address}})=>
    name && name!==address ? JSON.stringify(name)+' <'+address+'>' : address).join(', ');
  const unsubscribe=Array.from((values('list-unsubscribe')[0] || '').matchAll(/<([^>]+)>/g),match=>match[1]);
  const received=values('received').find(line=>/\bfrom\s.+?\sby\s/i.test(line.replace(/\s+/g,' ')));
  const signature=values('dkim-signature')[0] || '';
  return {
    from:google ? values('from')[0] : recipients(data.from ? [data.from] : []),
    replyTo:google ? values('reply-to')[0] : recipients(data.replyTo),
    to:google ? values('to').join(', ') : recipients(data.toRecipients),
    cc:google ? values('cc').join(', ') : recipients(data.ccRecipients),
    bcc:google ? values('bcc').join(', ') : recipients(data.bccRecipients),
    mailedBy:values('return-path')[0]?.match(/@([\w.-]+)/)?.[1],
    signedBy:signature.match(/(?:^|;)\s*d=([\w.-]+)/i)?.[1],
    unsubscribe:unsubscribe.find(url=>/^https:\/\//i.test(url)) || unsubscribe.find(url=>/^mailto:/i.test(url)),
    tlsReported:/\b(?:ESMTPSA?|TLSv?1(?:\.\d)?)\b/i.test(received || '')
  };
}
function formatMessage(raw,google,rich=false) {
  if (!google) return {id:raw.id,threadId:raw.conversationId,starred:raw.flag?.flagStatus==='flagged',subject:raw.subject || '(No subject)',fromName:raw.from?.emailAddress?.name || '',from:raw.from?.emailAddress?.address || '',to:(raw.toRecipients || []).map(r=>r.emailAddress?.address).join(', '),
    date:raw.receivedDateTime,unread:raw.isRead === false,preview:raw.bodyPreview || '',body:raw.body?.content,html:raw.body?.contentType?.toLowerCase()==='html',web:raw.webLink};
  const headers = raw.payload?.headers || [];
  const header = key => headers.find(h=>h.name.toLowerCase()===key)?.value || '';
  const parts = [],attachments=[];
  function collect(part,location='0') {
    if(!part) return;
    const cid=part.headers?.find(h=>h.name.toLowerCase()==='content-id')?.value?.replace(/[<>]/g,'');
    if(part.filename || (cid && part.mimeType?.startsWith('image/'))) {
      if(part.body?.attachmentId || typeof part.body?.data==='string') attachments.push({name:part.filename || 'Inline image',cid,type:part.mimeType,size:part.body.size || 0,id:part.body.attachmentId || null,part:part.body.attachmentId?null:location});
      return;
    }
    if (['text/plain','text/html'].includes(part.mimeType) && part.body?.data) parts.push(part);
    (part.parts || []).forEach((child,i)=>collect(child,location+'.'+i));
  }
  collect(raw.payload);
  const plain = parts.filter(part=>part.mimeType==='text/plain');
  const htmlParts = parts.filter(part=>part.mimeType==='text/html');
  const selected = rich && htmlParts.length ? htmlParts : plain.length ? plain : parts.filter(part=>part.mimeType==='text/html');
  return {id:raw.id,threadId:raw.threadId,starred:raw.labelIds?.includes('STARRED'),subject:header('subject') || '(No subject)',from:header('from'),to:header('to'),date:raw.internalDate ? new Date(Number(raw.internalDate)).toISOString() : header('date'),
    unread:raw.labelIds?.includes('UNREAD'),preview:cleanGmailSnippet(raw.snippet),body:selected.map(part=>Buffer.from(part.body.data,'base64url').toString('utf8')).join('\n'),
    html:selected[0]?.mimeType==='text/html',attachments};
}
function googleMime(data,reply,receiptId) {
  const lines = ['MIME-Version: 1.0','To: ' + data.to.join(', ')];
  if(receiptId)lines.push('Message-ID: '+receiptId);
  for(const [name,addresses] of [['Cc',data.cc],['Bcc',data.bcc]]) if(addresses?.length) lines.push(name+': '+addresses.join(', '));
  if (reply) {
    const header = name => (reply.payload?.headers || []).find(h=>h.name.toLowerCase()===name)?.value || '';
    const messageId = header('message-id');
    if (/^<[^<>\s]+>$/.test(messageId)) {
      const references = header('references').match(/<[^<>\s]+>/g) || [];
      lines.push('In-Reply-To: '+messageId,'References: '+[...references.slice(-8),messageId].join(' '));
    }
  }
  // Fold UTF-8 subjects on character boundaries so each encoded word fits RFC 2047.
  const words = []; let word = '';
  for (const char of data.subject) {
    if (Buffer.byteLength(word+char) > 42) {words.push(word);word='';}
    word+=char;
  }
  if (word) words.push(word);
  lines.push('Subject: '+words.map(s=>'=?UTF-8?B?'+Buffer.from(s).toString('base64')+'?=').join('\r\n '));
  const wrap=value=>(value.match(/.{1,76}/g) || []).join('\r\n');
  const attachments=data.attachments || [];
  const boundary='Synchronous_'+randomUUID();
  if(attachments.length) lines.push('Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary);
  lines.push('Content-Type: '+(data.html===true?'text/html':'text/plain')+'; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(Buffer.from(data.body).toString('base64')));
  for(const file of attachments) {
    const fallback=file.name.replace(/[^a-zA-Z0-9._ -]/g,'_');
    const filename=encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
    lines.push('--'+boundary,'Content-Type: application/octet-stream','Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; filename="'+fallback+'";'," filename*=UTF-8''"+filename,'',wrap(file.base64));
  }
  if(attachments.length) lines.push('--'+boundary+'--','');
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

export async function handleConnectedApp(provider,action,req,res,input,account,upstream,json,cursorSecret) {
  const google = provider === 'drive' || provider === 'gmail';
  const storage = provider === 'drive' || provider === 'onedrive';
  const params = input.searchParams;
  const send = (url,method='GET',dto,extra={}) => upstream(url,{method,headers:{Authorization:'Bearer '+account.token,...(dto ? {'Content-Type':'application/json'} : {}),...extra},
    body:dto ? JSON.stringify(dto) : undefined,redirect:'manual',signal:AbortSignal.timeout(25000)});
  const read = async (url,method,dto,extra) => {
    const result = await send(url,method,dto,extra);
    if (google && !storage && result.status===403) {
      const details=await result.json().catch(()=>null);
      const reason=details?.error?.errors?.[0]?.reason;
      if (['rateLimitExceeded','userRateLimitExceeded','quotaExceeded'].includes(reason))
        fail(429,'Mail sync is paused.');
    }
    checked(result);
    return [202,204].includes(result.status) ? {} : JSON.parse((await bounded(result.body,16*1024*1024)).toString());
  };
  if (!storage && action==='inbox-unread' && req.method==='GET') {
    const mailbox=await read(google?gmail+'/labels/INBOX?fields=messagesUnread':graph+'/mailFolders/inbox?$select=unreadItemCount');
    const unread=google?mailbox.messagesUnread:mailbox.unreadItemCount;
    if(!Number.isSafeInteger(unread) || unread<0)fail(502,'The mailbox did not return a valid unread count.');
    return json(200,{unread});
  }
  if (action === 'list' && req.method === 'GET') {
    const parent = params.get('parent') || 'root', term = (params.get('q')||'').trim().slice(0,160), folder = params.get('folder') || 'inbox';
    const kind = params.get('kind') || '';
    if (storage && kind && (!Object.hasOwn(fileKinds, kind) || (google ? !fileKinds[kind].mime : !fileKinds[kind].ext))) fail(400,'Choose a file type.');
    const unreadOnly = !storage && params.get('unread')==='1';
    const category = JSON.stringify([parent,term,folder,kind,...(unreadOnly?['unread']:[])]);
    const cursor = params.get('cursor');
    // Bind mail continuations to this mailbox and query across server instances.
    const signature = payload => createHmac('sha256',cursorSecret)
      .update(JSON.stringify(['mail-list-v1',provider,req.workspaceAccount || '',account.connectionId,category,payload])).digest();
    let url;
    if (cursor && !storage && cursorSecret) {
      const [payload,mac,...extra]=cursor.split('.');
      const expected=signature(payload);
      const supplied=Buffer.from(mac || '', 'base64url');
      if(extra.length || supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) fail(400,'Invalid mailbox continuation.');
      url=new URL(Buffer.from(payload,'base64url').toString());
    } else if (cursor) {
      const page = account.pages?.get(cursor);
      if (!page || page.category!==category) fail(400,'Refresh the list to continue.');
      url = new URL(page.url);
    } else if (storage && google) {
      idPart(parent);
      const quote = v=>v.replaceAll('\\','\\\\').replaceAll("'","\\'");
      url = new URL(drive);
      const scope = term ? "name contains '"+quote(term)+"'" : "'"+quote(parent)+"' in parents";
      const typed = kind ? " and (mimeType = '"+fileKinds[kind].mime+"' or mimeType = 'application/vnd.google-apps.folder')" : '';
      url.search = new URLSearchParams({q:'trashed = false and '+scope+typed,
        fields:'nextPageToken,files('+driveFields+')',orderBy:'folder,name_natural',pageSize:'50',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});
    } else if (storage) {
      const path = parent==='root' ? 'root' : 'items/'+idPart(parent);
      url = new URL(graph+'/drive/'+(term ? "root/search(q='"+encodeURIComponent(term.replaceAll("'","''")).replaceAll("'","%27")+"')" : path+'/children'));
      url.searchParams.set('$select',graphSelect);url.searchParams.set('$top','50');
    } else {
      if (!Object.hasOwn(mailboxFolders,folder) && !(folder==='all' && term)) fail(400,'Choose a mailbox folder.');
      if(folder==='shared')fail(422,'This provider does not expose a shared-mail collection.');
      if (google) {
        url = new URL(gmail+(folder==='drafts' ? '/drafts' : '/messages'));
        url.searchParams.set('maxResults',folder==='inbox' && !term ? '20' : '15');
        if (folder!=='drafts' && mailboxFolders[folder][0]) url.searchParams.set('labelIds',mailboxFolders[folder][0]);
        if (unreadOnly) url.searchParams.append('labelIds','UNREAD');
        if (folder==='trash'||folder==='spam') url.searchParams.set('includeSpamTrash','true');
        if (term || folder==='archive') url.searchParams.set('q',[folder==='archive'?'-in:inbox -in:sent -in:drafts -in:spam -in:trash':'',term].filter(Boolean).join(' '));
      } else {
        url = new URL(!mailboxFolders[folder][1] ? graph+'/messages' : graph+'/mailFolders/'+mailboxFolders[folder][1]+'/messages');
        url.searchParams.set('$select',messageFields);url.searchParams.set('$top','25');
        if (term) url.searchParams.set('$search','"'+term.replace(/["\\]/g,' ')+'"');
        else if(unreadOnly)url.searchParams.set('$filter','isRead eq false');
        else if(folder==='starred' || folder==='important')url.searchParams.set('$filter',folder==='starred'?"flag/flagStatus eq 'flagged'":"importance eq 'high'");
        else url.searchParams.set('$orderby','receivedDateTime desc');
      }
    }
    const data = await read(url);
    let items;
    if (storage) {
      items = (google ? data.files : data.value).map(f=>cloudFile(f,google));
      if (kind && !google) items = items.filter(item => item.folder || fileKinds[kind].ext.has(item.ext || item.name?.split('.').at(-1).toLowerCase()));
    }
    else if (!google) items = data.value.map(m=>({...formatMessage(m,false),draftId:m.isDraft ? m.id : null}));
    else {
      const drafts = folder==='drafts', refs = (drafts ? data.drafts : data.messages) || [];
      const fetchItem=async ref=>{
        const id = drafts ? ref.message.id : ref.id;
        const endpoint = new URL(gmail+'/messages/'+idPart(id));
        endpoint.searchParams.set('format','metadata');
        for (const h of ['From','To','Subject','Date']) endpoint.searchParams.append('metadataHeaders',h);
        try {
          const item = formatMessage(await read(endpoint),true);
          // Keep pagination metadata-only. Full bodies belong to the reader.
          return {...item,draftId:drafts ? ref.id : null};
        }
        catch(error) {if(error.status===404)return null;throw error;}
      };
      items=[];
      for (let i=0;i<refs.length;i+=5) {
        const batch=await Promise.all(refs.slice(i,i+5).map(fetchItem));
        items.push(...batch.filter(Boolean));
      }
    }
    // Graph cannot combine $search with $filter. Keep following its search
    // cursor even when every item on this particular page was already read.
    if(unreadOnly)items=items.filter(item=>item.unread);
    let next;
    if (google && data.nextPageToken) {url.searchParams.set('pageToken',data.nextPageToken);next=url.href;}
    if (!google && data['@odata.nextLink']) {
      const candidate = new URL(data['@odata.nextLink']);
      if (candidate.origin!=='https://graph.microsoft.com') fail(502,'Unexpected provider page.');
      next=candidate.href;
    }
    let nextCursor;
    if (next && !storage && cursorSecret) {
      const payload=Buffer.from(next).toString('base64url');
      nextCursor=payload+'.'+signature(payload).toString('base64url');
    } else if (next) {
      account.pages ??= new Map();
      if (account.pages.size>=128) account.pages.delete(account.pages.keys().next().value);
      nextCursor=randomUUID();account.pages.set(nextCursor,{category,url:next});
    }
    return json(200,{items,next:nextCursor});
  }
  if (storage && action === 'content' && req.method === 'GET') {
    const id = idPart(params.get('id'));
    const base = google ? drive+'/'+id : graph+'/drive/items/'+id;
    const raw = await read(base + (google ? '?supportsAllDrives=true&fields='+encodeURIComponent(driveFields) : '?$select='+graphSelect));
    const item = cloudFile(raw,google);
    if (!item.ext) fail(415,'Open this file in its original application.');
    if (Number(raw.size)>fileLimit) fail(413,'Choose a file up to 32 MB.');
    const native = google && raw.mimeType?.startsWith('application/vnd.google-apps.');
    const endpoint = google ? native ? base+'/export?mimeType='+encodeURIComponent(formats[raw.mimeType.split('.').at(-1)][1]) : base+'?alt=media&supportsAllDrives=true' : base+'/content';
    let result = await send(endpoint);
    if (!google && [301,302,303,307,308].includes(result.status)) {
      const target = new URL(result.headers.get('location'));
      if (target.protocol!=='https:' || target.username || target.password) fail(502,'Invalid download address.');
      // Graph returns a signed, temporary URL. Never forward the user's access token to it.
      result=await upstream(target,{redirect:'error',signal:AbortSignal.timeout(25000)});
    }
    checked(result);
    const bytes = await bounded(result.body,fileLimit);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Workspace-Extension':item.ext,'X-Content-Type-Options':'nosniff'});
    res.end(bytes);return;
  }
  if (storage) fail(405,'Unknown cloud file action.');
  if (action === 'thread' && req.method === 'GET') {
    const id = idPart(params.get('id'));
    if (google) {
      const endpoint = new URL(gmail + '/threads/' + id);
      endpoint.searchParams.set('format', 'metadata');
      for (const key of ['From','To','Subject','Date']) endpoint.searchParams.append('metadataHeaders', key);
      const thread = await read(endpoint);
      return json(200, {items:(thread.messages || []).map(message => formatMessage(message, true))});
    }
    const endpoint = new URL(graph + '/messages');
    endpoint.searchParams.set('$filter', "conversationId eq '" + decodeURIComponent(id).replaceAll("'", "''") + "'");
    endpoint.searchParams.set('$select', messageFields);
    endpoint.searchParams.set('$top', '100');
    const result = await read(endpoint);
    return json(200, {items:result.value.map(message => formatMessage(message, false)), partial:!!result['@odata.nextLink']});
  }
  if (action==='message' && req.method==='GET') {
    const id = idPart(params.get('id'));
    const data = await read(google ? gmail+'/messages/'+id+'?format=full' : graph+'/messages/'+id+'?$select='+messageFields+',body,replyTo,ccRecipients,bccRecipients,internetMessageHeaders', 'GET',undefined,google ? {} : {Prefer:'outlook.body-content-type="html"'});
    const message=formatMessage(data,google,true);
    message.details=mailHeaderDetails(data,google);
    if(!google && (data.hasAttachments || /cid:/i.test(message.body))) {
      let next=graph+'/messages/'+id+'/attachments?$select=id,name,size,isInline,contentType&$top=100';
      message.attachments=[];
      for(let page=0;next && page<5;page++) {
        // An unavailable attachment must not block the message itself.
        const result=await read(next).catch(()=>null);
        if (!result) break;
        for(const part of result.value || []) {
          if (part['@odata.type']!=='#microsoft.graph.fileAttachment') continue;
          let cid=part.contentId;
          if (!cid && part.isInline && /cid:/i.test(message.body)) {
            const url=graph+'/messages/'+id+'/attachments/'+idPart(part.id)+'?$select=contentId';
            cid=await read(url).then(file=>file.contentId).catch(()=>null);
          }
          message.attachments.push({id:part.id,name:part.name,size:part.size,cid,type:part.contentType});
        }
        next=result['@odata.nextLink'];
        if(next && new URL(next).origin!=='https://graph.microsoft.com') fail(502,'Unexpected provider page.');
        if(result['@odata.nextLink'] && !(result.value || []).length) break;
      }
    }
    return json(200,message);
  }
  if (action==='attachment' && req.method==='GET') {
    const message=idPart(params.get('message'));let content;
    const part=params.get('part');
    if(google && part) {
      if(!/^0(?:\.\d{1,4}){0,32}$/.test(part)) fail(400,'Invalid attachment path.');
      const data=await read(gmail+'/messages/'+message+'?format=full');
      let target=data.payload;for(const index of part.split('.').slice(1)) target=target?.parts?.[Number(index)];
      if(!(target?.filename || target?.mimeType?.startsWith('image/')) || typeof target.body?.data!=='string') fail(404,'Attachment unavailable.');
      content=Buffer.from(target.body.data,'base64url');
    } else {
      const id=idPart(params.get('id'));
      if(google) {
        const item=await read(gmail+'/messages/'+message+'/attachments/'+id);
        if(typeof item.data!=='string')fail(502,'The provider returned an incomplete attachment.');
        content=Buffer.from(item.data,'base64url');
      } else content=await bounded(checked(await send(graph+'/messages/'+message+'/attachments/'+id+'/$value')).body,10*1024*1024);
    }
    if(content.length>10*1024*1024) fail(413,'Download attachments up to 10 MiB here.');
    res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment'});
    res.end(content);return;
  }
  if (req.method!=='POST') fail(405,'Unknown mailbox action.');
  let data;
  const bytes = await bounded(req,action==='draft'? 3*1024*1024 : 256*1024);
  try {data=JSON.parse(bytes);} catch {fail(400,'Invalid mailbox request.');}
  if (!data || typeof data!=='object') fail(400,'Invalid mailbox request.');
  if (data.connectionId && data.connectionId !== account.connectionId) fail(409,'The connected mailbox changed. Reopen your inbox.');
  if (!storage && action==='image' && typeof data.url==='string') {
    return json(200,await mailImage(new URL(data.url),AbortSignal.timeout(8000)));
  }
  if (action==='star') {
    const id=idPart(data.id);
    if (typeof data.starred !== 'boolean') fail(400,'Choose a star state.');
    await read(google ? gmail+'/messages/'+id+'/modify' : graph+'/messages/'+id,google ? 'POST':'PATCH',google ?
      (data.starred ? {addLabelIds:['STARRED']} : {removeLabelIds:['STARRED']}) :
      {flag:{flagStatus:data.starred ? 'flagged':'notFlagged'}});
    return json(200,{ok:true});
  }
  if (action==='trash') {
    const id=idPart(data.id);
    if (google) await read(gmail+'/messages/'+id+'/trash','POST');
    else await read(graph+'/messages/'+id+'/move','POST',{destinationId:'deleteditems'});
    return json(200,{ok:true});
  }
  if (action==='archive') {
    const id=idPart(data.id);
    if (typeof data.undo !== 'boolean') fail(400,'Choose archive or undo.');
    if (google) {
      await read(gmail+'/messages/'+id+'/modify','POST',data.undo ? {addLabelIds:['INBOX']} : {removeLabelIds:['INBOX']});
      return json(200,{id:data.id});
    }
    const moved = await read(graph+'/messages/'+id+'/move','POST',{destinationId:data.undo ? 'inbox':'archive'});
    return json(200,{id:moved.id});
  }
  if (action==='mark') {
    const id=idPart(data.id);
    if (typeof data.unread!=='boolean') fail(400,'Choose a read state.');
    await read(google ? gmail+'/messages/'+id+'/modify' : graph+'/messages/'+id,google ? 'POST' : 'PATCH',google ?
      (data.unread ? {addLabelIds:['UNREAD']} : {removeLabelIds:['UNREAD']}) : {isRead:!data.unread});
    return json(200,{ok:true});
  }
  // A send acknowledgement can disappear after the provider has committed.
  // Issue a short-lived lookup bound to the draft, account and connection.
  // No recipient, subject, body or access token is retained.
  const receiptMac=(id,payload)=>createHmac('sha256',cursorSecret).update(JSON.stringify([
    'scout-mail-receipt-v1',provider,req.workspaceAccount || '',account.connectionId,id,payload
  ])).digest();
  if(!storage && action==='send-status'){
    const id=idPart(data.id);
    if(!cursorSecret || typeof data.lookup!=='string' || data.lookup.length>512)fail(400,'Missing send lookup.');
    const [payload,mac,...rest]=data.lookup.split('.');
    const supplied=Buffer.from(mac || '','base64url'),expected=receiptMac(data.id,payload);
    if(rest.length || supplied.length!==expected.length || !timingSafeEqual(supplied,expected))fail(400,'Invalid send lookup.');
    const [expires,identifier]=JSON.parse(Buffer.from(payload,'base64url').toString());
    if(Date.now()>expires)fail(410,'Send lookup expired. Check Sent before retrying.');
    if(google){
      const query=new URLSearchParams({q:'rfc822msgid:'+identifier,labelIds:'SENT',maxResults:'2',fields:'messages/id,nextPageToken'});
      const list=await read(gmail+'/messages?'+query);
      if(!list.nextPageToken && list.messages?.length===1){
        const found=list.messages[0].id;
        const copy=await read(gmail+'/messages/'+idPart(found)+'?format=metadata&metadataHeaders=Message-ID');
        const headers=copy.payload?.headers?.filter(h=>h.name?.toLowerCase()==='message-id');
        if(copy.id===found && copy.labelIds?.includes('SENT') && !copy.labelIds.includes('DRAFT') &&
           headers?.length===1 && headers[0].value===identifier)
          return json(200,{ok:true,messageId:found,recovered:true});
      }
    }else{
      const copy=await read(graph+'/mailFolders/sentitems/messages/'+id+'?$select=id,isDraft,sentDateTime',
        'GET',undefined,{Prefer:'IdType="ImmutableId"'});
      if(copy.id===data.id && copy.isDraft===false && Number.isFinite(Date.parse(copy.sentDateTime)))
        return json(200,{ok:true,messageId:data.id,recovered:true});
    }
    return json(200,{ok:false});
  }
  if (action==='draft') {
    if ([data.to,data.cc ?? [],data.bcc ?? []].some(group=>!Array.isArray(group) || group.length>100 || group.some(s=>typeof s!=='string' || !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(s))) ||
        typeof data.body!=='string' || typeof data.subject!=='string' || /[\r\n]/.test(data.subject) || data.subject.length>998) fail(400,'Enter valid recipients and a single-line subject.');
    const attachments=data.attachments ?? [];
    if(!Array.isArray(attachments) || attachments.length>8) fail(400,'Choose up to eight attachments.');
    let size=0;
    for(const file of attachments) {
      if(!file || typeof file.name!=='string' || !file.name.trim() || file.name.length>200 || /[\x00-\x1f\x7f/\\]/.test(file.name) ||
        typeof file.base64!=='string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.base64) || file.base64.length%4!==0) fail(400,'Invalid attachment.');
      size+=Buffer.from(file.base64,'base64').length;
    }
    if(size>2*1024*1024)fail(413,'Attach up to 2 MiB in total.');
    const replyId = data.replyTo ? idPart(data.replyTo) : null;
    const original = replyId && google ? await read(gmail+'/messages/'+replyId+'?format=metadata') : null;
    const track=Boolean(data.returnMessageId && cursorSecret && !storage);
    const receiptId=track && google?'<'+randomUUID()+'@briq.sh>':null;
    const dto = google ? {message:{raw:googleMime(data,original,receiptId),...(original ? {threadId:original.threadId} : {})}} : {subject:data.subject,body:{contentType:data.html===true?'HTML':'Text',content:data.body},...Object.fromEntries([['toRecipients',data.to],['ccRecipients',data.cc],['bccRecipients',data.bcc]].map(([key,list])=>[key,(list || []).map(address=>({emailAddress:{address}}))]))};
    const endpoint = google ? gmail+'/drafts' : replyId ? graph+'/messages/'+replyId+'/createReply' : graph+'/messages';
    // A regular Outlook id changes when a draft moves to Sent Items.
    const result = await read(endpoint,'POST',replyId && !google ? {message:dto} : dto,
      !google && data.returnMessageId ? {Prefer:'IdType="ImmutableId"'} : undefined);
    if(!google && attachments.length) {
      try {
        for(const file of attachments) await read(graph+'/messages/'+idPart(result.id)+'/attachments','POST',{
          '@odata.type':'#microsoft.graph.fileAttachment',name:file.name,contentType:'application/octet-stream',contentBytes:file.base64
        });
      } catch {fail(502,'Outlook created the draft, but an attachment could not be added. Open the draft in Outlook to finish it.');}
    }
    let lookup;
    if(track && result.id){
      const payload=Buffer.from(JSON.stringify([Date.now()+900000,receiptId])).toString('base64url');
      lookup=payload+'.'+receiptMac(result.id,payload).toString('base64url');
    }
    return json(200,{id:result.id,...(lookup?{lookup}:{}),...(data.returnMessageId?{messageId:google?result.message?.id:result.id}:{})});
  }
  if (action==='send') {
    const id=idPart(data.id);
    const result=await read(google ? gmail+'/drafts/send' : graph+'/messages/'+id+'/send','POST',google ? {id:data.id} : undefined);
    return json(200,{ok:true,...(data.returnMessageId?{messageId:google?result.id:data.id}:{})});
  }
  fail(405,'Unknown mailbox action.');
}
