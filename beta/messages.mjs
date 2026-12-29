import {body,requireValue,send} from './database.mjs';

const emailPattern=/^[^\s@]{1,128}@[^\s@.]+(?:\.[^\s@.]+)+$/;
const messageLimit=4000;
const threadSize=100;

export async function handleMessages(db,req,res,uri,viewer,countAttempt){
  const findAccount=email=>db.prepare('SELECT id FROM accounts WHERE email=?').get(email);
  const sharing=()=>db.prepare('SELECT after_id FROM direct_read_sharing WHERE account=?').get(viewer);
  if(uri.searchParams.has('read-receipts')){
    if(req.method==='GET')return send(res,200,{enabled:Boolean(sharing())});
    requireValue(req.method==='POST',405,'Method unavailable.');
    const data=JSON.parse((await body(req,1024)).toString());
    requireValue(typeof data?.enabled==='boolean',400,'Choose a read receipt setting.');
    if(data.enabled){
      // Only new messages qualify, even when the user turns sharing back on.
      db.prepare('INSERT OR IGNORE INTO direct_read_sharing SELECT ?,COALESCE(MAX(id),0) FROM direct_messages').run(viewer);
    }else db.prepare('DELETE FROM direct_read_sharing WHERE account=?').run(viewer);
    return send(res,200,{enabled:Boolean(sharing())});
  }
  if(uri.searchParams.has('ack')){
    requireValue(req.method==='POST',405,'Method unavailable.');
    const data=JSON.parse((await body(req,1024)).toString());
    requireValue(Number.isSafeInteger(data?.messageId) && data.messageId>0,400,'Choose a message.');
    const now=Date.now();
    const seen=data.seen===true && data.messageId>sharing()?.after_id;
    const result=db.prepare(`
      INSERT INTO direct_receipts(message,delivered,seen)
      SELECT id,?,? FROM direct_messages WHERE id=? AND recipient=?
      ON CONFLICT(message) DO UPDATE SET seen=COALESCE(direct_receipts.seen,excluded.seen)
    `).run(now,seen?now:null,data.messageId,viewer);
    requireValue(result.changes,404,'Message unavailable.');
    return send(res,200,{ok:true});
  }
  if(req.method==='GET'){
    if (uri.searchParams.has('q')) {
      const term=uri.searchParams.get('q').trim();
      requireValue(term.length>=2 && term.length<=160,400,'Search with 2 to 160 characters.');
      const matches=db.prepare(`
        SELECT m.id,m.message,m.sent,a.email FROM direct_messages m
        JOIN accounts a ON a.id=CASE WHEN m.sender=? THEN m.recipient ELSE m.sender END
        WHERE (m.sender=? OR m.recipient=?) AND (instr(lower(m.message),lower(?))>0 OR instr(lower(a.email),lower(?))>0)
        ORDER BY m.id DESC LIMIT 51
      `).all(viewer,viewer,viewer,term,term);
      return send(res,200,{matches:matches.slice(0,50),more:matches.length>50});
    }
    if(uri.searchParams.has('with')){
      const email=uri.searchParams.get('with').trim().toLowerCase();
      const before=Number(uri.searchParams.get('before') || Number.MAX_SAFE_INTEGER);
      requireValue(email.length<=254 && emailPattern.test(email),400,'Enter a valid email address.');
      requireValue(Number.isSafeInteger(before) && before>0,400,'Invalid message history cursor.');
      const peer=findAccount(email);
      if(!peer || peer.id===viewer)return send(res,200,{messages:[],next:null});
      const rows=db.prepare(`
        SELECT m.id,m.message,m.sent,m.sender=? AS outgoing,m.reply_to AS replyTo,
               q.message AS quoteMessage,q.sender=? AS quoteOutgoing
        FROM direct_messages m LEFT JOIN direct_messages q ON q.id=m.reply_to
        WHERE m.id<? AND ((m.sender=? AND m.recipient=?) OR (m.sender=? AND m.recipient=?))
        ORDER BY m.id DESC LIMIT ?
      `).all(viewer,viewer,before,viewer,peer.id,peer.id,viewer,threadSize+1);
      const next=rows.length>threadSize ? rows[threadSize-1].id : null;
      if(rows[0]?.outgoing && !uri.searchParams.has('before')){
        rows[0].receipt=db.prepare(`
          SELECT r.delivered AS deliveredAt, CASE WHEN r.message>s.after_id THEN r.seen END AS readAt
          FROM direct_receipts r LEFT JOIN direct_read_sharing s ON s.account=? WHERE r.message=?
        `).get(peer.id,rows[0].id) || {};
      }
      return send(res,200,{messages:rows.slice(0,threadSize).reverse(),next});
    }
    const conversations=db.prepare(`
      WITH peers AS (
        SELECT recipient AS peer,MAX(id) AS latest FROM direct_messages WHERE sender=? GROUP BY recipient
        UNION ALL
        SELECT sender AS peer,MAX(id) AS latest FROM direct_messages WHERE recipient=? GROUP BY sender
      ), recent AS (SELECT peer,MAX(latest) AS latest FROM peers GROUP BY peer)
      SELECT accounts.email,m.id,m.message,m.sent,m.sender=? AS outgoing,
        EXISTS(SELECT 1 FROM direct_messages d WHERE d.sender=? AND d.recipient=recent.peer) AS hasSent,
        EXISTS(SELECT 1 FROM direct_messages d WHERE ((d.sender=? AND d.recipient=recent.peer) OR (d.sender=recent.peer AND d.recipient=?))
          AND (instr(lower(d.message),'https://') OR instr(lower(d.message),'http://'))) AS hasShared FROM recent
      JOIN direct_messages m ON m.id=recent.latest JOIN accounts ON accounts.id=recent.peer
      ORDER BY m.id DESC
    `).all(viewer,viewer,viewer,viewer,viewer,viewer);
    return send(res,200,{conversations});
  }
  requireValue(req.method==='POST',405,'Method unavailable.');
  countAttempt('direct-message:'+viewer,300,'Too many messages. Try again later.');
  const data=JSON.parse((await body(req,24*1024)).toString());
  const email=typeof data?.email==='string'?data.email.trim().toLowerCase():'';
  const message=typeof data?.message==='string'?data.message.trim():'';
  requireValue(email.length<=254 && emailPattern.test(email),400,'Enter a valid email address.');
  requireValue(message.length>0 && message.length<=messageLimit,400,'Enter a message of up to 4,000 characters.');
  requireValue(typeof data.id==='string' && /^[a-f0-9-]{36}$/i.test(data.id),400,'Invalid message request.');
  const recipient=findAccount(email);
  requireValue(recipient && recipient.id!==viewer,404,'Choose another Synchronous beta account.');
  const replyTo=data.replyTo ?? null;
  if(replyTo!==null){
    requireValue(Number.isSafeInteger(replyTo) && replyTo>0,400,'Invalid quoted message.');
    const quoted=db.prepare(`SELECT id FROM direct_messages WHERE id=?
      AND ((sender=? AND recipient=?) OR (sender=? AND recipient=?))`).get(replyTo,viewer,recipient.id,recipient.id,viewer);
    requireValue(quoted,404,'The quoted message is unavailable in this conversation.');
  }
  db.prepare(`
    INSERT INTO direct_messages(sender,recipient,request,message,sent,reply_to) VALUES(?,?,?,?,?,?)
    ON CONFLICT(sender,request) DO NOTHING
  `).run(viewer,recipient.id,data.id,message,Date.now(),replyTo);
  const saved=db.prepare('SELECT id,recipient,message,sent,reply_to FROM direct_messages WHERE sender=? AND request=?').get(viewer,data.id);
  requireValue(saved.recipient===recipient.id && saved.message===message && saved.reply_to===replyTo,409,'This request was already used.');
  return send(res,201,{id:saved.id,message:saved.message,sent:saved.sent,replyTo,outgoing:true});
}
