// Scout activity belongs to one turn. Store only confirmed, user-visible
// fields in the conversation, never transport payloads, files or closures.
const scoutActivity=(()=>{
  function record(request,target,final,from,to){
    (request.deliveries??=[]).push({
      target:{...target},at:Date.now(),to:to || final.recipients?.join(', ') || '',
      from,subject:final.subject || '',body:final.body || '',
      files:(final.files || []).map(file=>file.name)
    });
  }

  function deliveryCard(item){
    const target=item?.target;
    const mail=target?.type==='Email';
    if(mail?!['gmail','outlook'].includes(target.provider):
      target?.type!=='Messages' || !target.roomId)return;
    const draft=mail && target.folder==='drafts';
    const name=mail?item.subject || '(No subject)':item.to || 'Conversation';
    const icon=()=>workspaceAppIcon(mail?'mail':'message');
    const when=new Date(item.at);
    const kind=draft?'Email draft':mail?'Sent email':'Sent message';
    const time=Number.isFinite(when.getTime())?when.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'';
    const label=mail?target.messageId?'Open in Mail':draft?'Open Drafts':'Open Sent mail':'Open in Messages';
    const files=Array.isArray(item.files)?item.files.filter(name=>typeof name==='string'):[];
    const open=()=>{
      // Reconstruct the destination, never dispatch arbitrary navigation
      // fields from stored or imported chat content.
      const {provider,connectionId,messageId,roomId,workspace}=target;
      const destination=mail?{type:'Email',provider,connectionId,messageId,folder:draft?'drafts':'sent'}:
        {type:'Messages',roomId,workspace,messageId};
      if(!scoutHost().showNotificationTarget?.(destination,window))
        $('assistant-status').textContent='I couldn’t open this '+(mail?'email.':'conversation.');
    };
    function preview(){
      const dialog=element('dialog','','scout-file-viewer scout-delivery-viewer');
      dialog.setAttribute('aria-label',kind+' · '+name);
      const bar=element('div','','scout-file-head');
      bar.append(icon(),element('strong',kind),openInIcon(button(label,()=>{dialog.close();open();})),
        scoutIconButton('Close preview','close',()=>dialog.close()));
      const content=element('div','','scout-delivery-content');
      if(mail)content.append(element('h3',name));
      const details=element('dl');
      for(const [key,value] of [['To',item.to],['From',item.from],[draft?'Saved':'Sent',time && when.toLocaleDateString(undefined,{dateStyle:'medium'})+' · '+time]]){
        if(value)details.append(element('dt',key),element('dd',value));
      }
      content.append(details);
      if(item.body)content.append(element('div',item.body,mail?'scout-delivery-body':'scout-delivery-body scout-delivery-bubble'));
      if(files.length){
        const attachments=element('div','','scout-delivery-files');
        for(const file of files){
          const part=element('span',file);
          part.prepend(outlineIcon('doc'));
          attachments.append(part);
        }
        content.append(attachments);
      }
      dialog.append(bar,content);
      document.body.append(dialog);
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      dialog.addEventListener('click',event=>{
        if(event.target!==dialog)return;
        const r=dialog.getBoundingClientRect();
        if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)dialog.close();
      });
      dialog.showModal();
    }
    const card=attachmentCardsUI.card({name,type:[kind,time].filter(Boolean).join(' · ')},
      {open:preview,openFile:open,openTitle:label,icon:icon(),expand:outlineIcon('expandPreview')});
    card.classList.add('scout-delivery');
    card.querySelector('.scout-file-footer').setAttribute('aria-label',label+' · '+name);
    const page=element('span','','scout-result-page');
    page.append(element('span','To '+item.to,'scout-result-heading'));
    if(item.body)page.append(element('span',String(item.body).slice(0,350),'scout-result-body'+(mail?'':' scout-delivery-bubble')));
    if(files.length)page.append(element('span',files[0]+(files.length>1?' +'+(files.length-1):''),'scout-delivery-attachment'));
    card.querySelector('.scout-file-preview').replaceChildren(page);
    return card;
  }
  function automated({destination,subject,body,from,label,sentAt}){
    const room=destination.type==='Messages';
    return {target:destination,at:sentAt || Date.now(),from:from || (room?scoutMessageSender():''),
      to:label,subject,body:room?body.replace(/@(channel|here)\b/gi,'$1'):body};
  }
  function agentCard({name,id,task,when}){
    const open=()=>{
      if(!scoutHost().showNotificationTarget?.({type:'Agents',section:'agent',id},window))
        $('assistant-status').textContent='I couldn’t open the agent.';
    };
    const card=attachmentCardsUI.card({name,type:'Agent'},{open,icon:outlineIcon('agents'),expand:outlineIcon('expandPreview'),label:'Open '+name});
    const page=element('span','','scout-result-page');
    page.append(element('span',task,'scout-result-heading'),element('span',when,'scout-result-body'));
    card.querySelector('.scout-file-preview').replaceChildren(page);
    return card;
  }
  return {record,deliveryCard,automated,agentCard};
})();
