// Outside apps for agents and the permissions that let an automation send on its own.
// Credentials and permissions stay on the server. This only keeps what the interface shows.
const agentConnect=(()=>{
  const icons={instagram:'picture',facebook:'people',alphavantage:'currency',stripe:'currency',shopify:'tag',hubspot:'people',github:'code',airtable:'sheet',api:'terminal',notion:'doc',
    slack:'channelHash',discord:'chat',teams:'group',telegram:'send',sms:'phone',webhook:'link'};
  const icon=type=>icons[type] || 'plug';
  const supported=()=>Boolean(workspaceHasServer || workspaceStaticPreview);
  const call=(action,data)=>agentAutomation.request(action,data,currentMessagesWorkspace());
  // Shared by every tab frame in this window.
  const shared=()=>{
    const host=scoutHost(),workspace=currentMessagesWorkspace();
    if(host.agentConnectState?.workspace!==workspace)
      host.agentConnectState={workspace,grants:{},problems:{},data:null,at:0,failedAt:0};
    return host.agentConnectState;
  };
  const label=app=>app.name===app.service?app.name:app.name+' ('+app.service+')';
  const emailPattern=/^[^\s,;<>@"()\\:]{1,64}@[^\s,;<>@"()\\:]+\.[^\s,;<>@"()\\:]+$/;

  function remember(grants,problems=shared().problems){
    const state=shared(),before=JSON.stringify([state.grants,state.problems]);
    state.grants=Object.fromEntries(grants.map(grant=>[grant.id,grant]).sort(([a],[b])=>a<b?-1:1));
    state.problems=problems;
    if(before!==JSON.stringify([state.grants,state.problems]))agentTools.runsChanged();
  }
  function observe(grants,agents=[]){
    // The status list only covers running automations. Keep what is known about paused ones.
    const active=new Set([...agents,...grants].map(row=>row.id));
    const kept=Object.values(shared().grants).filter(grant=>!active.has(grant.id));
    remember([...kept,...grants],Object.fromEntries(agents.filter(agent=>agent.problem).map(agent=>[agent.id,agent.problem])));
  }
  const grantOf=id=>shared().grants[id] || null;
  const problemOf=id=>shared().problems[id] || '';
  function setGrant(id,grant){remember([...Object.values(shared().grants).filter(row=>row.id!==id),...(grant?[grant]:[])]);}

  function load(force=false){
    const state=shared();
    if(!supported())return Promise.reject(Error('Connected apps need a Briq server.'));
    if(state.data && !force && Date.now()-state.at<60000)return Promise.resolve(state.data);
    return state.loading ||= call('connections').then(data=>{
      if(shared()!==state)throw Error('Workspace changed. Check connections again.');
      if(!Array.isArray(data?.apps))throw Error('Connected apps are unavailable right now.');
      const changed=JSON.stringify([state.data?.apps,state.data?.mailboxes])!==JSON.stringify([data.apps,data.mailboxes]);
      state.data=data;state.at=Date.now();
      remember(data.grants || []);
      if(changed)agentTools.runsChanged();
      return data;
    }).catch(error=>{state.failedAt=Date.now();throw error;}).finally(()=>{state.loading=null;});
  }
  // Used while rendering a page. A change redraws it.
  function peek(){
    if(supported() && Date.now()-shared().failedAt>60000)load().catch(()=>{});
    return shared().data;
  }

  function check(host,text,checked){
    const input=element('input'),wrapper=element('label','','setting agent-background');
    input.type='checkbox';input.checked=Boolean(checked);
    wrapper.append(input,element('span',text));
    host.append(wrapper);
    return input;
  }
  function group(select,title,options){
    if(!options.length)return;
    const node=element('optgroup');node.label=title;
    for(const [value,text] of options)node.append(new Option(text,value));
    select.append(node);
  }

  // ---------- Connecting an app ----------
  function credentials(host,entry,{inline=false}={}){
    const help=element('p',entry.help || entry.about,'agent-note');
    if(/^https:\/\//.test(entry.docs || '')){
      const link=element('a','Open '+new URL(entry.docs).hostname.replace(/^www\./,''));
      link.href=entry.docs;link.target='_blank';link.rel='noopener noreferrer';
      help.append(' ',link);
    }
    host.append(help);
    const inputs=entry.fields.map(spec=>{
      const input=field(spec.label,'input','',host);
      input.type=spec.secret?'password':'text';
      input.autocomplete=spec.secret?'new-password':'off';
      input.spellcheck=false;input.maxLength=2000;
      input.placeholder=spec.placeholder || '';
      input.required=!inline && !spec.optional;
      return [spec,input];
    });
    const name=field('Name for this connection (optional)','input','',host);
    name.maxLength=60;
    name.placeholder=entry.kind==='destination'?(entry.type==='sms'?entry.name:'For example, #team-updates'):entry.name;
    host.append(element('p','Briq encrypts these details on its server. Agents can use the connection but never see them.','agent-note'));
    return {
      focus:()=>inputs[0]?.[1].focus(),
      async save(){
        const missing=inputs.find(([spec,input])=>!spec.optional && !input.value.trim());
        if(missing){missing[1].focus();throw Error('Fill in “'+missing[0].label+'”.');}
        const {app}=await call('connect',{type:entry.type,name:name.value.trim(),values:Object.fromEntries(inputs.map(([spec,input])=>[spec.key,input.value.trim()]))});
        const state=shared();
        if(state.data)state.data={...state.data,apps:[...state.data.apps,app]};
        agentTools.runsChanged();
        return app;
      }
    };
  }
  function connectDialog(entry){
    toolDialog('Connect '+entry.name,'Connect',form=>{
      form.classList.add('agent-form','automation-setup');
      const setup=credentials(form,entry);
      return ()=>setup;
    },async setup=>{await setup.save();});
  }
  // Connect without leaving a half-filled form.
  function inlineConnect(host,entries,done){
    const box=element('div','','agent-inline-connect');
    const opener=element('div','','agent-help');
    const panel=element('div','','agent-connect-panel');
    panel.hidden=true;
    let setup=null;
    const close=()=>{setup=null;panel.replaceChildren();panel.hidden=true;opener.hidden=false;};
    const open=type=>{
      if(setup)return;
      panel.replaceChildren();
      const pick=field('App to connect','select','',panel);
      for(const entry of entries)pick.add(new Option(entry.name,entry.type));
      if(type)pick.value=type;
      const fields=element('div');
      const actions=element('div','','agent-help');
      const status=element('span');status.setAttribute('role','status');
      const draw=()=>{
        const entry=entries.find(row=>row.type===pick.value);
        fields.replaceChildren();status.textContent='';
        setup=credentials(fields,entry,{inline:true});
        confirm.textContent='Connect '+entry.name;
      };
      const confirm=button('',async()=>{
        const current=setup;
        confirm.disabled=true;status.textContent='Connecting…';
        try{
          const app=await current.save();
          if(setup===current)close();
          done(app);
        }catch(error){status.textContent=error.message;}
        finally{confirm.disabled=false;}
      },'agent-help-button');
      fields.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();confirm.click();}});
      actions.append(confirm,button('Cancel connection',close,'agent-help-button'),status);
      panel.append(fields,actions);
      pick.onchange=draw;draw();
      panel.hidden=false;opener.hidden=true;
      (type?setup.focus():pick.focus());
    };
    box.append(opener,panel);
    host.append(box);
    return {box,opener,open,close,pending:()=>Boolean(setup)};
  }

  async function test(app,control){
    if(app.kind==='destination' && !await workspaceConfirm('Send a test message to '+label(app)+'?','Send test'))return;
    control.disabled=true;
    try{
      await call('test',{id:app.id});
      await workspaceAlert(app.kind==='destination'?'Test message sent to '+label(app)+'.':label(app)+' is working.');
    }catch(error){await workspaceAlert(error.message);}
    finally{control.disabled=false;}
  }
  async function disconnect(app,users){
    const impact=users.length?'\n\n'+users.map(item=>item.name).join(', ')+(users.length===1?' uses it and ':' use it and ')+
      (app.kind==='destination'?'will stop sending there.':'will no longer read it.'):'';
    if(!await workspaceConfirm('Disconnect '+label(app)+'? Briq deletes the saved credentials.'+impact,'Disconnect'))return;
    try{
      await call('disconnect',{id:app.id});
      const state=shared();
      state.data={...state.data,apps:state.data.apps.filter(row=>row.id!==app.id)};
      remember(Object.values(state.grants).map(grant=>grant.delivery?.app===app.id?{...grant,delivery:null}:grant).filter(grant=>grant.delivery || grant.archive));
      if(app.kind==='data')agentTools.unlinkApp(app.id);
      agentTools.runsChanged();
    }catch(error){await workspaceAlert(error.message);}
  }
  function renderApps(page,agents){
    const {action,empty,toolRow}=workspaceTools;
    const body=element('div');
    page.append(body);
    const failed=error=>{body.replaceChildren();empty(body,'plug','Apps are unavailable',error.message,action('Try again',()=>agentTools.runsChanged()));};
    if(!supported())return empty(body,'plug','Apps are unavailable','Connected apps need a Briq server.');
    let data=shared().data;
    load().catch(error=>{if(!data)failed(error);});
    if(!data){const wait=element('p','Loading apps…','tool-domain');wait.setAttribute('role','status');body.append(wait);
      load().then(()=>{if(body.isConnected)agentTools.runsChanged();},()=>{});return;}
    body.append(element('p','Connect apps so automations can read your numbers and send results where your team works.','tool-domain'));
    const section=(title,hint)=>{
      const block=element('section','','automation-group');
      block.append(element('h3',title,'automation-heading'));
      if(hint)block.append(element('p',hint,'tool-domain'));
      body.append(block);
      return block;
    };
    const usersOf=app=>agents.filter(item=>app.kind==='data'?item.apps?.some(row=>row.id===app.id):grantOf(item.id)?.delivery?.app===app.id);
    if(data.apps.length){
      const list=element('div','','tool-rows agent-app-rows');
      section('Connected').append(list);
      for(const app of data.apps){
        const users=usersOf(app);
        const detail=[app.name!==app.service && app.service,app.detail,users.length?'Used by '+users.map(item=>item.name).join(', '):'Not used yet'].filter(Boolean).join(' · ');
        const controls=app.builtin?[]:[
          action(app.kind==='data'?'Check':'Send test',event=>test(app,event.currentTarget),app.kind==='data'?'refresh':'send'),
          action('Disconnect',()=>disconnect(app,users),'trash')];
        for(const control of controls)control.ariaLabel=control.textContent+' '+app.name;
        toolRow(list,icon(app.type),app.name,detail,null,...controls);
      }
    }
    if(!data.available){
      body.append(element('p','This server isn’t set up to store app credentials. Email and Briq messages still work for delivery.','automation-warning'));
      return;
    }
    for(const [kind,title,hint] of [['data','Read data from','Read-only. Automations can look up information here but can’t change it.'],
      ['destination','Send results to','You can also send by email or to a Briq conversation from any automation.']]){
      const grid=element('div','','agent-templates agent-app-grid');
      section(title,hint).append(grid);
      for(const entry of data.catalog.filter(row=>row.kind===kind)){
        const card=button('',()=>connectDialog(entry),'agent-template');
        card.ariaLabel='Connect '+entry.name;
        const text=element('span');
        text.append(element('strong',entry.name),element('small',entry.about));
        card.append(outlineIcon(icon(entry.type)),text);
        grid.append(card);
      }
    }
    body.append(element('p','Gmail, Outlook, Google and Outlook calendars, and Notion connect from their usual places in Briq.','tool-domain agent-app-foot'));
  }

  // ---------- Form controls ----------
  function appPicker(form,{selected=[],prefer=null,show=true}={}){
    const box=element('div','','agent-connect-fields');
    box.hidden=!show || !supported();
    form.append(box);
    const list=element('div');
    box.append(list);
    let chosen=[...selected],connector=null,ready=false,visible=show,wanted=prefer;
    const known=()=>(shared().data?.apps || []).filter(app=>app.kind==='data');
    const draw=()=>{
      list.replaceChildren();
      const apps=known();
      chosen=apps.filter(app=>chosen.some(row=>row.id===app.id)).map(app=>({id:app.id,name:label(app)}));
      if(!apps.length)return;
      const read=toolChecklist(list,'Read from connected apps',apps.map(app=>({id:app.id,name:label(app)})),chosen.map(row=>row.id));
      list.firstChild.onchange=()=>{const ids=read();chosen=apps.filter(app=>ids.includes(app.id)).map(app=>({id:app.id,name:label(app)}));};
    };
    const suggest=()=>{
      if(!wanted || !ready)return;
      if(!chosen.length){
        const apps=known().filter(app=>wanted==='any'?!['notion','github','airtable'].includes(app.type):app.type===wanted);
        if(apps.length===1)chosen=apps.map(app=>({id:app.id,name:label(app)}));
      }
      draw();
      if(!known().length && wanted!=='any' && connector && visible)connector.open(wanted);
    };
    if(supported())load().then(data=>{
      ready=true;
      const entries=data.available?data.catalog.filter(row=>row.kind==='data'):[];
      if(entries.length){
        connector=inlineConnect(box,entries,app=>{chosen.push({id:app.id,name:label(app)});draw();});
        connector.opener.append(button('Connect an app to read',()=>connector.open(),'agent-help-button'));
      }
      draw();suggest();
      box.hidden=!visible || !entries.length && !known().length;
    }).catch(()=>{});
    return {
      show(on){visible=on;box.hidden=!on || !supported() || ready && !connector && !known().length;if(!on)connector?.close();},
      prefer(value){wanted=value;chosen=[];connector?.close();if(ready){draw();suggest();}},
      peek:()=>[...chosen],
      read(){
        if(connector?.pending())throw Error('Finish connecting the app first, or cancel that connection.');
        if(chosen.length>8)throw Error('Choose up to 8 connected apps.');
        return [...chosen];
      }
    };
  }

  const targetKey=target=>!target?'':target.kind==='email'?'email':target.kind==='room'?'room:'+target.room:'app:'+target.app;
  // prefer: 'email' | 'group' | 'alert'
  function deliveryPicker(form,{existing=null,preset=null,prefer=null,require=false}={}){
    const box=element('div','','agent-connect-fields');
    box.hidden=true;
    form.append(box);
    const status=element('p','','agent-note');
    const where=field('Send the result to','select','',box);
    const missing=element('p','','automation-warning');
    const from=field('Send from','select','',box);
    const to=field('Recipients','input','',box);
    to.placeholder='you@example.com';to.maxLength=2600;to.autocomplete='off';to.inputMode='email';
    const holder=element('div');
    const mode=field('Before sending','select','',box);
    mode.add(new Option('Ask me each time','review'));
    mode.add(new Option('Send automatically','auto'));
    const consent=element('p','','automation-warning');
    consent.setAttribute('role','status');
    box.append(status,where.parentElement,holder,missing,from.parentElement,to.parentElement,mode.parentElement,consent);
    const archive=check(box,'Archive suggested emails automatically',false);
    const crm=check(box,'Save suggested CRM changes automatically',existing?.autoCrm || preset?.autoCrm);
    const crmNote=element('p','Changes are added the next time Briq is open. Nothing in your CRM is deleted.','agent-note');
    box.append(crmNote);
    const again=check(box,'Approve automatic actions again',false);
    const staleNote=element('p','This automation changed after you approved it, so automatic actions are waiting for your review.','automation-warning');
    again.parentElement.before(staleNote);
    let data=null,rooms=[],connector=null,original=null,failed=false,wanted=prefer;
    let state={automated:true,background:true,access:[],archive:false};
    const start=existing?grantOf(existing.id):null;
    const show=(node,on)=>{node.hidden=!on;};
    const update=()=>{
      const hosted=state.background && Boolean(data);
      show(status,state.automated && supported() && (failed || require && (!data || !state.background) || Boolean(data) && !state.background && (['email','group'].includes(wanted) || Boolean(original))));
      status.textContent=failed?(require || start || existing?.linked?'Delivery settings couldn’t be loaded'+(require?'.':', so they stay as they are.'):''):
        !state.background?'Turn on “Run when Briq is closed” to send results outside Briq.':'Loading delivery options…';
      if(!status.textContent)status.hidden=true;
      const kind=where.value;
      show(where.parentElement,hosted);
      where.required=hosted && require;
      show(holder,hosted);
      const noBox=hosted && kind==='email' && !data.mailboxes.length;
      const noRoom=hosted && require && !rooms.length && !data.apps.some(app=>app.kind==='destination') && wanted==='group';
      show(missing,noBox || noRoom);
      missing.textContent=noBox?'Connect Gmail or Outlook in Mail to send email from Briq.':'Connect an app, or start a conversation in Messages, to choose where this goes.';
      show(from.parentElement,hosted && kind==='email' && data.mailboxes.length>1);
      show(to.parentElement,hosted && kind==='email' && !noBox);
      to.required=!to.parentElement.hidden;
      show(mode.parentElement,hosted && Boolean(kind) && !noBox);
      const auto=!mode.parentElement.hidden && mode.value==='auto';
      const sending=!mode.parentElement.hidden && !auto;
      const target=!kind || noBox?'':kind==='email'?(to.value.trim() || 'these recipients'):where.selectedOptions[0]?.textContent || '';
      show(consent,auto || sending);
      consent.className=auto?'automation-warning':'agent-note';
      consent.textContent=auto?'Each result goes straight to '+target+' without asking you. It can include anything this automation is allowed to read. At most 8 automatic messages a day.':
        'You’ll review each message for '+target+' in Briq before it is sent.';
      show(archive.parentElement,hosted && state.access.includes('mail') && (state.archive || archive.checked));
      show(crm.parentElement,state.automated && state.access.includes('crm'));
      show(crmNote,!crm.parentElement.hidden && crm.checked);
      const stale=hosted && Boolean(original?.stale) && (auto || !archive.parentElement.hidden && archive.checked);
      show(staleNote,stale);show(again.parentElement,stale);
      box.hidden=!state.automated || ![...box.children].some(node=>!node.hidden && (node!==holder || node.childElementCount));
    };
    const fill=()=>{
      where.replaceChildren(new Option(require?'Choose where to send':'Keep in Briq',''));
      if(data.mailboxes.length || wanted==='email' || original?.delivery?.kind==='email')where.add(new Option('Email','email'));
      const targets=[];
      const known=rooms.map(room=>['room:'+room.id,room.name || 'Conversation']);
      const saved=original?.delivery;
      if(saved?.kind==='room' && !rooms.some(room=>room.id===saved.room))known.unshift(['room:'+saved.room,saved.label]);
      targets.push(...(data.apps.filter(app=>app.kind==='destination').map(app=>['app:'+app.id,label(app)])));
      group(where,'Briq conversations',known.slice(0,100));
      group(where,'Connected apps',targets);
      return [...targets,...known];
    };
    const fillFrom=()=>{
      from.replaceChildren(...data.mailboxes.map(box=>new Option(box.label,box.provider+':'+box.box)));
      const saved=original?.delivery;
      if(saved?.kind==='email'){
        from.value=saved.provider+':'+saved.box;
        if(from.selectedIndex<0){from.add(new Option(saved.from || 'Disconnected mailbox',saved.provider+':'+saved.box));from.value=saved.provider+':'+saved.box;}
      }
      suggestRecipient();
    };
    const mailbox=()=>data.mailboxes.find(row=>row.provider+':'+row.box===from.value);
    const suggestRecipient=()=>{if(wanted==='email' && where.value==='email' && !to.value)to.value=mailbox()?.email || '';};
    const preselect=choices=>{
      if(wanted==='email')where.value='email';
      else if(wanted==='group'){
        const apps=choices.filter(([key])=>key.startsWith('app:'));
        if(apps.length===1)where.value=apps[0][0];
        else if(choices.length===1)where.value=choices[0][0];
      }
      suggestRecipient();
    };
    where.onchange=()=>{suggestRecipient();update();};
    mode.onchange=update;
    from.onchange=archive.onchange=crm.onchange=to.oninput=update;
    if(supported())Promise.all([load(Boolean(existing) && Date.now()-shared().at>5000),
      collabRequest('inbox',{},undefined,AbortSignal.timeout(6000)).then(result=>result.rooms || [],()=>[])]).then(([loaded,found])=>{
      data=shared().data || loaded;
      rooms=found.filter(room=>room.kind!=='board');
      original=existing?grantOf(existing.id):null;
      const saved=preset?.delivery || original?.delivery;
      const choices=fill();
      const entries=data.available?(shared().data || data).catalog.filter(row=>row.kind==='destination'):[];
      if(entries.length){
        connector=inlineConnect(holder,entries,app=>{
          data={...data,apps:[...data.apps,app]};
          fill();where.value='app:'+app.id;update();where.focus();
        });
        connector.opener.append(button('Connect Slack, texts, or another app',()=>connector.open(wanted==='alert'?'sms':undefined),'agent-help-button'));
      }
      archive.checked=Boolean(preset?.autoArchive || original?.archive);
      if(saved){where.value=targetKey(saved);to.value=saved.to || '';mode.value=saved.mode==='auto'?'auto':'review';if(where.selectedIndex<0)where.value='';}
      else preselect(choices);
      fillFrom();
      if(preset?.delivery?.kind==='email'){from.value=saved.provider+':'+saved.box;if(from.selectedIndex<0)from.selectedIndex=0;}
      update();
    }).catch(()=>{failed=true;update();});
    else failed=true;
    update();
    const current=()=>{
      const kind=where.value;
      if(!kind)return null;
      const delivery={mode:mode.value};
      if(kind==='email'){
        const [provider,...rest]=from.value.split(':');
        return {...delivery,kind:'email',provider,box:rest.join(':'),to:to.value.trim()};
      }
      return kind.startsWith('room:')?{...delivery,kind:'room',room:kind.slice(5)}:{...delivery,kind:'app',app:kind.slice(4)};
    };
    return {
      update(next){state={...state,...next};if(!state.automated || !state.background)connector?.close();update();},
      prefer(value){
        if(value===wanted && !value)return;
        const previous=wanted;wanted=value || null;
        if(data && !original){
          if(previous || !where.value){where.value='';to.value='';mode.value='review';preselect(fill());}
          else {const keep=where.value;fill();where.value=keep;}
        }
        update();
      },
      peek:()=>({delivery:current(),autoArchive:archive.checked,autoCrm:crm.checked}),
      read(){
        if(connector?.pending())throw Error('Finish connecting the app first, or cancel that connection.');
        const autoCrm=state.automated && state.access.includes('crm') && crm.checked;
        if(require && !state.background)throw Error('Turn on “Run when Briq is closed” to send the result, or choose Customize to keep it in Briq.');
        if(!data){
          if(require)throw Error(failed?'Delivery settings are unavailable right now. Choose Customize to keep this in Briq.':'Delivery options are still loading. Try again in a moment.');
          if(existing?.linked && supported() && (!state.automated || !state.background))return {autoCrm,grant:{delivery:null,archive:false}};
          return {autoCrm,linked:Boolean(existing?.linked)};
        }
        if(!state.automated || !state.background)return {autoCrm,...(original?{grant:{delivery:null,archive:false}}:{})};
        const delivery=current();
        if(require && !delivery)throw Error('Choose where to send the result.');
        if(delivery?.kind==='email'){
          if(!mailbox())throw Error(data.mailboxes.length?'Choose a connected mailbox to send from.':'Connect Gmail or Outlook in Mail to send email.');
          const list=delivery.to.split(/[,;\s]+/).filter(Boolean);
          if(!list.length || list.length>10 || !list.every(value=>emailPattern.test(value)))throw Error('Enter up to 10 valid email addresses, separated by commas.');
          delivery.to=list.join(', ');
        }
        const autoArchive=!archive.parentElement.hidden && archive.checked;
        if((delivery?.mode==='auto' || autoArchive) && !assistantActionsEnabled())throw Error('Turn on workspace actions in Settings to let automations act on their own.');
        if(!delivery && !autoArchive && !original)return {autoCrm};
        const saved=original?.delivery;
        const same=original && original.archive===autoArchive && targetKey(saved)===targetKey(delivery) && (!saved || saved.mode===delivery.mode &&
          (saved.kind!=='email' || saved.to===delivery.to && saved.provider===delivery.provider && saved.box===delivery.box));
        // A stale approval is only renewed when the user asks for it.
        if(same && (original.stale?!again.checked:delivery?.mode!=='auto' && !autoArchive))return {autoCrm,linked:true};
        return {autoCrm,grant:{delivery,archive:autoArchive,...(delivery?.kind==='room' && saved?.room===delivery.room?{workspace:saved.workspace}:{})}};
      }
    };
  }

  // Saves the permission first so a rejection keeps the form open.
  async function commit(item,choice,existing,persist){
    if(choice.autoCrm)item.autoCrm=true;
    if(choice.linked)item.linked=true;
    if(!choice.grant)return persist();
    const held=agentAutomation.holding;
    held.add(item.id);
    try{
      const grant=await agentAutomation.grant(item,choice.grant);
      if(grant)item.linked=true;
      setGrant(item.id,grant);
      let saved=false;
      try{saved=persist()!==false;}
      finally{if(!saved && !existing && grant){setGrant(item.id,null);await agentAutomation.forgetGrant(item.id).catch(()=>{});}}
      return saved;
    }finally{held.delete(item.id);}
  }
  function forget(item){
    if(!supported() || !item.linked && !grantOf(item.id))return false;
    setGrant(item.id,null);
    agentAutomation.forgetGrant(item.id).catch(()=>{});
    return true;
  }

  function describe(item){
    const grant=grantOf(item.id),lines=[];
    if(grant?.delivery){
      const {mode,label:to,kind,from}=grant.delivery;
      const place=kind==='room'?'“'+to+'” in Messages':to;
      lines.push(mode==='auto' && !grant.stale?'Sends each result to '+place+' automatically'+(from?' from '+from:'')+'.':
        'Prepares each result for '+place+' and waits for your approval.');
    }
    if(grant?.archive && !grant.stale)lines.push('Archives suggested emails automatically.');
    if(item.autoCrm)lines.push('Saves suggested CRM changes automatically.');
    return lines;
  }
  const automatic=item=>{const grant=grantOf(item.id);return Boolean(grant && !grant.stale && (grant.delivery?.mode==='auto' || grant.archive));};
  const needsApproval=item=>{const grant=grantOf(item.id);return Boolean(grant?.stale && (grant.delivery?.mode==='auto' || grant.archive));};

  return {supported,load,peek,observe,grantOf,problemOf,renderApps,appPicker,deliveryPicker,commit,forget,describe,automatic,needsApproval};
})();
