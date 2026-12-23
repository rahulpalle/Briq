// A run keeps its inputs so results and traces remain reproducible after edits.
const simulations=(()=>{
  const store=toolRecords('simulations');
  const tool={
    icon:'simulation',detail:'scenario',store,createMenu,details:['runs','traces','suites'],
    sections:[
      ['pinned','Pinned','pin'],['starred','Starred','star'],
      ['','Scenarios','simulation',true],['runs','Runs','play'],['variables','Variables','functionFx'],
      ['parameters','Parameters','sliders'],['traces','Traces','trace'],['metrics','Metrics','chart'],
      ['suites','Suites','grid',true],['queue','Queue','libraryList'],['templates','Templates','layout']
    ]
  };
  const templates=[
    {name:'Inventory forecast',initial:500,inflow:80,outflow:90,rate:0,periods:12},
    {name:'Team capacity',initial:40,inflow:4,outflow:1,rate:0,periods:8},
    {name:'Audience growth',initial:1000,inflow:50,outflow:10,rate:2,periods:12}
  ];
  const variables=[['initial','Starting value'],['inflow','Added per period'],['outflow','Removed per period']];
  const parameters=[['rate','Growth per period (%)'],['periods','Periods']];
  const number=new Intl.NumberFormat(undefined,{maximumFractionDigits:4});
  const fmt=n=>number.format(n);
  const time=row=>new Date(row.updated).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const ofKind=(rows,kind)=>rows.filter(r=>r.kind===kind);
  const record=(kind,values)=>({id:crypto.randomUUID(),kind,...values,updated:Date.now()});
  function createMenu(){return [['Scenario','simulation',()=>editor()],['Suite','grid',()=>suiteEditor()]];}
  function inputs(source){
    const values={};
    for(const [key,label] of [...variables,...parameters]){
      const value=Number(source[key]);
      if(!Number.isFinite(value))throw Error('Enter a number for '+label+'.');
      values[key]=value;
    }
    if(!Number.isInteger(values.periods) || values.periods<1 || values.periods>1000)throw Error('Choose 1 to 1,000 periods.');
    return values;
  }
  function compute(source){
    const {initial,inflow,outflow,rate,periods}=inputs(source);
    const values=[initial];
    for(let i=0;i<periods;i++){
      const next=values[i]*(1+rate/100)+inflow-outflow;
      if(!Number.isFinite(next) || !Number.isFinite(next-initial))throw Error('The result is too large. Reduce the growth rate or number of periods.');
      values.push(next);
    }
    return values;
  }
  function run(source,kind='run'){
    return record(kind,{name:source.name,scenarioId:source.scenarioId || source.id,...inputs(source)});
  }
  function editor(saved,template){
    const before=store.read();
    const source=saved || template || {initial:100,inflow:0,outflow:0,rate:0,periods:12};
    toolDialog(saved?'Edit scenario':'New scenario',saved?'Save changes':'Create scenario',form=>{
      const name=field('Name','input',source.name || '',form);
      name.required=true;
      name.maxLength=120;
      const controls={};
      for(const [key,label] of [...variables,...parameters]){
        const control=field(label,'input',String(source[key]),form);
        control.type='number';
        control.required=true;
        control.step=key==='periods'?'1':'any';
        if(key==='periods'){control.min='1';control.max='1000';}
        controls[key]=control;
      }
      form.append(element('small','Each period starts with growth, then adds the inflow and subtracts the outflow.'));
      return ()=>({name:name.value.trim(),...Object.fromEntries(Object.entries(controls).map(([key,c])=>[key,c.valueAsNumber]))});
    },values=>{
      if(!values.name)throw Error('Enter a scenario name.');
      compute(values);
      const item=record('scenario',{...saved,...values});
      if(!store.saveChanges(before,saved?before.map(row=>row.id===item.id?item:row):[...before,item]))return false;
      workspaceTools.go('scenario',item.id);
    });
  }
  function suiteEditor(saved){
    const before=store.read();
    const options=ofKind(before,'scenario');
    if(!options.length)return workspaceAlert('Create a scenario first to include it in a suite.');
    toolDialog(saved?'Edit suite':'New suite',saved?'Save changes':'Create suite',form=>{
      const name=field('Name','input',saved?.name || '',form);
      name.required=true;
      name.maxLength=120;
      const members=toolChecklist(form,'Scenarios',options,saved?.members);
      return ()=>({name:name.value.trim(),members:members()});
    },values=>{
      if(!values.name || !values.members.length)throw Error('Enter a name and choose at least one scenario.');
      const suite=record('suite',{...saved,...values});
      if(!store.saveChanges(before,saved?before.map(row=>row.id===suite.id?suite:row):[...before,suite]))return false;
      workspaceTools.go('suites',suite.id);
    });
  }
  function render(page,key,id){
    const {heading,action,empty,toolRow,go}=workspaceTools;
    const rows=store.read().sort((a,b)=>b.updated-a.updated);
    const scenarios=ofKind(rows,'scenario'),runs=ofKind(rows,'run'),queue=ofKind(rows,'queue');
    const section=tool.sections.find(([value])=>key===value);
    const add=action('New scenario',()=>editor(),'plus');
    function change(item,patch){
      store.saveChanges(rows,rows.map(row=>row===item?{...row,...patch}:row));
    }
    function remove(item){
      const next=rows.filter(r=>r!==item).map(row=>row.members?.includes(item.id)?{...row,members:row.members.filter(value=>value!==item.id)}:row);
      return store.saveChanges(rows,next);
    }
    function removeButton(item){
      const label='Delete '+item.kind;
      return action(label,async()=>{
        if(await workspaceConfirm('Delete “'+item.name+'”?'+(item.kind==='scenario'?' Saved runs and queued copies will remain.':''),label) && remove(item))
          go(item.kind==='scenario'?'':item.kind+'s');
      },'trash');
    }
    function runNow(items,consume=false){
      const next=items.map(item=>run(item));
      if(!next.length)return;
      if(store.saveChanges(rows,[...(consume?rows.filter(r=>!items.includes(r)):rows),...next]))
        go('runs',next.length===1?next[0].id:null);
    }
    const describe=item=>[...variables,...parameters].map(([name,label])=>label+' '+fmt(item[name])).join(' · ');
    const open=item=>()=>go('scenario',item.id);
    const runButton=item=>action('Run',()=>runNow([item]),'play');
    const mark=(item,key,yes,no,icon)=>{
      const control=action(item[key]?yes:no,()=>change(item,{[key]:!item[key]}),icon);
      control.setAttribute('aria-pressed',String(!!item[key]));
      return control;
    };
    const showResults=(item,trace)=>{
      const values=compute(item);
      const results=element('div','','tool-results');
      for(const [name,value] of [['Final value',values.at(-1)],['Change',values.at(-1)-item.initial],['Minimum',Math.min(...values)],['Maximum',Math.max(...values)]]){
        const cell=element('div');
        cell.append(element('small',name),element('strong',fmt(value)));
        results.append(cell);
      }
      page.append(results);
      if(!trace)return;
      const table=element('table','','tool-trace');
      table.ariaLabel='Run trace';
      const header=table.createTHead().insertRow();
      for(const label of ['Period','Growth','Net flow','Value'])header.append(element('th',label));
      const body=table.createTBody();
      values.forEach((value,i)=>{
        const row=body.insertRow();
        for(const n of [i,i?values[i-1]*item.rate/100:0,i?item.inflow-item.outflow:0,value])row.insertCell().textContent=fmt(n);
      });
      const scroll=element('div','','tool-scroll');
      scroll.append(table);
      page.append(scroll);
    };
    if(id){
      const item=rows.find(r=>r.id===id && r.kind===({scenario:'scenario',suites:'suite',runs:'run',traces:'run'})[key]);
      if(!item)return empty(page,'simulation','Item unavailable','This item may have been removed.',action('Scenarios',()=>go()));
      if(item.kind==='suite'){
        const members=scenarios.filter(r=>item.members.includes(r.id));
        const execute=action('Run suite',()=>runNow(members),'play');
        execute.disabled=!members.length;
        heading(page,item.name,execute,action('Edit suite',()=>suiteEditor(item),'draft'),removeButton(item));
        for(const member of members)toolRow(page,'simulation',member.name,describe(member),open(member));
        if(!members.length)page.append(element('p','Edit this suite to choose scenarios.'));
        return;
      }
      if(item.kind==='scenario'){
        page.dataset.scenarioId=item.id;
        heading(page,item.name,runButton(item),action('Add to queue',()=>{
          const job=run(item,'queue');
          if(store.saveChanges(rows,[...rows,job]))go('queue');
        },'libraryList'),action('Edit scenario',()=>editor(item),'draft'));
        const controls=element('div','','tool-controls');
        controls.append(mark(item,'pinned','Unpin','Pin','pin'),mark(item,'starred','Unstar','Star','star'),removeButton(item));
        for(const [name,label] of [...variables,...parameters])toolRow(page,'sliders',label,'',null,element('strong',fmt(item[name])));
        page.append(controls);
        const history=element('section','','tool-related');
        heading(history,'Runs');
        const saved=runs.filter(r=>r.scenarioId===item.id);
        if(!saved.length)history.append(element('p','Run this scenario to save its results.'));
        for(const r of saved)toolRow(history,'play',time(r),'Final value '+fmt(compute(r).at(-1)),()=>go('runs',r.id));
        page.append(history);
        return;
      }
      const trace=key==='traces';
      heading(page,(trace?'Trace · ':'Run · ')+item.name,action(trace?'View run':'View trace',()=>go(trace?'runs':'traces',item.id),'trace'),removeButton(item));
      page.append(element('p',time(item)+' · '+describe(item),'tool-domain'));
      showResults(item,trace);
      return;
    }
    const controls=[];
    if(key==='suites' && scenarios.length)controls.push(action('New suite',()=>suiteEditor(),'plus'));
    else if(key==='queue' && queue.length)controls.push(action('Run queue',()=>runNow(queue,true),'play'));
    else if(!key || !scenarios.length && key!=='templates')controls.push(add);
    heading(page,section[1],...controls);
    if(key==='templates'){
      for(const template of templates)toolRow(page,'layout',template.name,describe(template),()=>editor(null,template),action('Use template',()=>editor(null,template),'plus'));
      return;
    }
    if(key==='queue'){
      if(!queue.length)return empty(page,'libraryList','Queue is empty','Open a scenario and choose Add to queue. Runs start when you choose Run queue.',action('Scenarios',()=>go()));
      for(const item of queue.reverse())toolRow(page,'libraryList',item.name,describe(item),null,action('Remove',()=>remove(item),'close'));
      return;
    }
    if(key==='suites'){
      const suites=ofKind(rows,'suite');
      if(!suites.length)return empty(page,'grid','No suites yet','Group scenarios to run them together.');
      for(const suite of suites)toolRow(page,'grid',suite.name,suite.members.length+' selected',()=>go(key,suite.id));
      return;
    }
    if(['runs','metrics','traces'].includes(key)){
      if(!runs.length)return empty(page,section[2],'No runs yet','Run a scenario to see results here.',action('Scenarios',()=>go()));
      for(const item of runs){
        const values=compute(item);
        toolRow(page,section[2],item.name,time(item)+' · '+item.periods+' periods · Final value '+fmt(values.at(-1)),()=>go(key==='traces'?'traces':'runs',item.id));
        if(key==='metrics')showResults(item,false);
      }
      return;
    }
    const fields=key==='variables'?variables:key==='parameters'?parameters:null;
    const selected=scenarios.filter(s=>!['starred','pinned'].includes(key) || s[key]);
    if(!selected.length){
      if(key==='starred' || key==='pinned')return empty(page,section[2],'No '+key+' scenarios','Open a scenario to pin or star it.',action('Scenarios',()=>go()));
      const panel=emptyPanel('simulation','No simulations yet','Create a simulation to test a scenario.');
      panel.append(action('Browse templates',()=>go('templates'),'layout'));
      page.append(panel);
      return;
    }
    for(const item of selected){
      const description=fields?fields.map(([key,label])=>label+' '+fmt(item[key])).join(' · '):item.periods+' periods · Starting value '+fmt(item.initial);
      const row=toolRow(page,'simulation',item.name,description,open(item),fields?action('Edit',()=>editor(item),'draft'):runButton(item));
      row.dataset.scenarioId=item.id;
    }
  }
  return {tool,render,compute,run,store};
})();
