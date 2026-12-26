const billingDayMs=86400000;
const billingDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
const billingFullDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const billingNumber=new Intl.NumberFormat();
const billingCompact=new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1});
const billingToolNames={
  read_workspace_files:'Read workspace files',run_workspace_actions:'Run workspace actions',
  compose_workspace_file:'Compose files',edit_workspace_file:'Edit workspace files',
  edit_office_selection:'Edit a selection',search_connected_app:'Search connected apps',
  request_web_search:'Request web search',web_search:'Search the web',get_current_time:'Look up local time'
};

function billingChartData(dates,entries,labels){
  const days=dates.map(day=>day.toISOString().slice(0,10));
  const byDay=new Map(days.map(day=>[day,new Map()]));
  const totals=new Map();
  for(const [day,name,value] of entries){
    if(!byDay.has(day) || !Number.isFinite(value) || value<=0)continue;
    const values=byDay.get(day);
    values.set(name,(values.get(name) || 0)+value);
    totals.set(name,(totals.get(name) || 0)+value);
  }
  const sorted=[...totals.keys()].sort((a,b)=>totals.get(b)-totals.get(a) || a.localeCompare(b));
  const shown=labels || sorted.slice(0,sorted.length>4?3:4);
  const remaining=labels?[]:sorted.slice(shown.length);
  const names=remaining.length?[...shown,'Other']:shown;
  return {
    names,
    rows:days.map(day=>{
      const values=byDay.get(day);
      const row=shown.map(name=>values.get(name) || 0);
      if(remaining.length)row.push(remaining.reduce((sum,name)=>sum+(values.get(name) || 0),0));
      return row;
    })
  };
}

function drawBillingLines(canvas,rows,ceiling,colors){
  const context=canvas.getContext('2d');
  if(!context)return;
  const {width,height}=canvas;
  const patterns=[[],[9,5],[3,5],[11,4,3,4]];
  colors.forEach((color,series)=>{
    context.strokeStyle=color;
    context.lineWidth=3;
    context.lineJoin='round';
    context.setLineDash(patterns[series]);
    context.beginPath();
    rows.forEach((row,index)=>{
      const x=width*(index+.5)/rows.length;
      const y=height*(1-row[series]/ceiling);
      if(index===0)context.moveTo(x,y);
      else context.lineTo(x,y);
    });
    context.stroke();
  });
}

function renderBillingChart(container,dates,data,{title,unit,type,empty}){
  const {names,rows}=data;
  const sum=row=>row.reduce((total,value)=>total+value,0);
  const total=rows.reduce((subtotal,row)=>subtotal+sum(row),0);
  if(!total){
    container.replaceChildren(element('p',empty,'billing-chart-empty'));
    return;
  }
  const recent=type==='recent';
  const bars=type!=='line';
  const max=Math.max(...rows.map(row=>bars?sum(row):Math.max(...row)));
  const magnitude=10**Math.floor(Math.log10(max));
  const ceiling=Math.ceil(max/magnitude)*magnitude;
  const end=dates.length-1;
  const readout=element('div',null,'billing-chart-readout');
  const amount=element('strong');
  const caption=element('span');
  readout.append(amount,caption);
  const plot=element('div',null,'billing-chart-plot');
  plot.tabIndex=0;
  plot.setAttribute('role','group');
  plot.setAttribute('aria-label',title+'. Use arrow keys to inspect each day.');
  const columns=bars?element('div',null,'billing-chart-columns'):null;
  const canvas=bars?null:element('canvas');
  let barNodes=[];
  if(columns){
    barNodes=rows.map(row=>{
      const column=element('div',null,'billing-chart-column');
      row.forEach((value,series)=>{
        if(!value)return;
        const segment=element('i');
        segment.dataset.series=series;
        segment.style.height=100*value/ceiling+'%';
        column.append(segment);
      });
      return column;
    });
    columns.append(...barNodes);
    columns.setAttribute('aria-hidden','true');
    plot.append(columns);
  }else{
    canvas.width=900;
    canvas.height=260;
    canvas.setAttribute('aria-hidden','true');
    plot.append(canvas);
  }
  const guide=element('div',null,'billing-chart-guide');
  const marks=element('div',null,'billing-chart-marks');
  const tooltip=element('div',null,'billing-chart-tooltip');
  const status=element('div',null,'billing-chart-announcement');
  status.setAttribute('aria-live','polite');
  for(const node of [guide,marks,tooltip]){node.hidden=true;node.setAttribute('aria-hidden','true');}
  plot.append(guide,marks,tooltip,status);

  const scale=element('div',null,'billing-chart-scale');
  scale.setAttribute('aria-hidden','true');
  scale.append(...[ceiling,ceiling/2,0].map(value=>element('span',billingCompact.format(value))));
  const ticks=element('div',null,'billing-chart-ticks');
  ticks.append(...[0,Math.floor(end/2),end].map(index=>element('span',billingDate.format(dates[index]))));
  const grid=element('div',null,'billing-chart-grid');
  grid.append(plot,scale,ticks);
  const chart=element('div',null,'billing-chart');
  chart.append(readout,grid);
  const legend=element('ul',null,'billing-chart-legend');
  if(!recent){
    names.forEach((name,series)=>{
      const key=element('li',name);
      key.dataset.series=series;
      legend.append(key);
    });
    chart.append(legend);
  }
  container.replaceChildren(chart);
  if(canvas){
    const colors=[...legend.children].map(key=>getComputedStyle(key,'::before').backgroundColor);
    drawBillingLines(canvas,rows,ceiling,colors);
  }

  let selected=-1;
  let activeSeries=-1;
  let keyboard=false;
  const pointY=value=>100*(1-value/ceiling);
  const valueLabel=value=>billingNumber.format(value)+' '+unit;
  const dateRange=billingDate.format(dates[0])+' – '+billingDate.format(dates[end]);
  const updateReadout=(index=-1)=>{
    amount.textContent=valueLabel(index>=0?sum(rows[index]):recent?sum(rows[end]):total);
    caption.textContent=index>=0?billingFullDate.format(dates[index]):recent?'Latest day · '+billingDate.format(dates[end]):dateRange;
  };
  function clear(){
    if(selected<0)return;
    barNodes[selected]?.classList.remove('is-selected');
    selected=-1;
    activeSeries=-1;
    guide.hidden=marks.hidden=tooltip.hidden=true;
    plot.classList.remove('is-inspecting');
    status.textContent='';
    updateReadout();
  }
  function inspect(index,pointerY=null,announce=false){
    const row=rows[index];
    const x=100*(index+.5)/rows.length;
    const height=plot.clientHeight;
    const nearest=bars || pointerY===null ? -1 : row.reduce((best,value,i)=>
      best<0 || Math.abs(pointY(value)*height/100-pointerY)<Math.abs(pointY(row[best])*height/100-pointerY) ? i : best,-1);
    if(index===selected && nearest===activeSeries && !announce)return;
    barNodes[selected]?.classList.remove('is-selected');
    selected=index;
    activeSeries=nearest;
    barNodes[index]?.classList.add('is-selected');
    plot.classList.add('is-inspecting');
    guide.hidden=false;
    guide.style.left=x+'%';
    const dateLabel=billingFullDate.format(dates[index]);
    const totalLabel=valueLabel(sum(row));
    if(recent)updateReadout(index);
    if(!bars){
      marks.hidden=false;
      marks.replaceChildren(...row.map((value,series)=>{
        const point=element('i');
        point.dataset.series=series;
        point.style.left=x+'%';
        point.style.top=pointY(value)+'%';
        return point;
      }));
    }
    if(!recent){
      const list=element('dl');
      row.forEach((value,series)=>{
        const entry=element('div');
        entry.dataset.series=series;
        if(series===nearest)entry.className='is-selected';
        entry.append(element('dt',names[series]),element('dd',billingNumber.format(value)));
        list.append(entry);
      });
      tooltip.replaceChildren(element('strong',totalLabel),element('div',dateLabel,'billing-chart-date'),list);
      tooltip.hidden=false;
      const offset=plot.clientWidth*x/100;
      const maxLeft=Math.max(0,plot.clientWidth-tooltip.offsetWidth);
      const left=offset+10<=maxLeft?offset+10:offset-tooltip.offsetWidth-10;
      tooltip.style.left=Math.max(0,Math.min(maxLeft,left))+'px';
      const top=Math.min(pointerY ?? 20,height-tooltip.offsetHeight-3);
      tooltip.style.top=Math.max(3,top)+'px';
    }
    if(announce)status.textContent=[dateLabel,totalLabel,...row.map((value,i)=>names[i]+' '+billingNumber.format(value))].join(', ');
  }
  function inspectPointer(event){
    keyboard=false;
    const bounds=plot.getBoundingClientRect();
    const index=Math.floor(rows.length*(event.clientX-bounds.left)/bounds.width);
    inspect(Math.max(0,Math.min(end,index)),event.clientY-bounds.top);
  }
  plot.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')inspectPointer(event);});
  plot.addEventListener('pointerdown',event=>{if(event.pointerType==='touch')inspectPointer(event);});
  plot.addEventListener('pointerleave',event=>{if(!keyboard && event.pointerType!=='touch')clear();});
  plot.addEventListener('blur',()=>{keyboard=false;clear();});
  plot.addEventListener('billing-chart-reset',clear);
  plot.addEventListener('keydown',event=>{
    const current=selected<0?end:selected;
    const target={Home:0,End:end,ArrowLeft:Math.max(0,current-1),ArrowRight:Math.min(end,current+1),Escape:-1}[event.key];
    if(target===undefined)return;
    if(event.key==='Escape' && selected<0)return;
    event.preventDefault();
    event.stopPropagation();
    keyboard=true;
    if(target<0)clear();
    else inspect(target,null,true);
  });
  updateReadout();
}

function initializeBillingCharts(){
  const billing=$('settings-billing');
  const sections={
    recent:{title:'Recent Scout usage',unit:'tokens',type:'recent',empty:'No provider token counts were recorded in this period.'},
    history:{title:'Usage history',unit:'requests',type:'stack',empty:'No model requests in this period.'},
    tools:{title:'Tool activity',unit:'tool calls',type:'line',empty:'No Scout tool calls recorded in this period.'},
    messages:{title:'Messages',unit:'messages',type:'line',empty:'No dated messages in your saved Scout chats in this period.'}
  };
  const ranges=new Map([...billing.querySelectorAll('[data-billing-range]')].map(select=>[select.dataset.billingRange,select]));
  const tabs=[...billing.querySelectorAll('.billing-view-tabs [role=tab]')];
  let summary=null;
  let loadError='';
  let request=0;
  function reset(){
    for(const plot of billing.querySelectorAll('.billing-chart-plot.is-inspecting'))plot.dispatchEvent(new Event('billing-chart-reset'));
  }
  function select(tab){
    reset();
    for(const item of tabs){
      const selected=item===tab;
      item.setAttribute('aria-selected',String(selected));
      item.tabIndex=selected?0:-1;
      $(item.getAttribute('aria-controls')).hidden=!selected;
    }
    billing.closest('.settings-panels').scrollTop=0;
  }
  for(const [index,tab] of tabs.entries()){
    tab.onclick=()=>select(tab);
    tab.onkeydown=event=>{
      const next={ArrowLeft:1-index,ArrowRight:1-index,Home:0,End:1}[event.key];
      if(next===undefined)return;
      event.preventDefault();
      select(tabs[next]);
      tabs[next].focus();
    };
  }
  $('billing-open-analytics').onclick=()=>{select(tabs[1]);tabs[1].focus();};
  $('settings-dialog').addEventListener('close',reset);
  billing.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.billing-chart-plot'))reset();
  });

  function render(kind){
    const container=$('billing-'+kind+'-chart');
    if(kind!=='messages' && !summary){
      container.replaceChildren(element('p',loadError || 'Loading Scout activity…','billing-chart-empty'));
      return;
    }
    const now=new Date();
    const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
    const range=Number(ranges.get(kind)?.value || 30);
    const dates=Array.from({length:range},(_,i)=>new Date(today-(range-i-1)*billingDayMs));
    let entries;
    let labels;
    if(kind==='recent'){
      labels=['Input','Output'];
      entries=summary.rows.flatMap(row=>[[row.day,'Input',row.input],[row.day,'Output',row.output]]);
    }else if(kind==='history'){
      entries=summary.rows.map(row=>[row.day,scoutModelNames.get(row.model) || row.model,row.requests]);
    }else if(kind==='tools'){
      entries=(summary.tools || []).map(row=>[row.day,billingToolNames[row.tool] || row.tool,row.calls]);
    }else{
      labels=['Prompts','Scout replies'];
      entries=[];
      for(const file of files){
        if(file.trash || !file.assistantChat || !Array.isArray(file.content))continue;
        for(const message of file.content){
          if(!['user','assistant'].includes(message?.role) || !Number.isFinite(message.at) || Math.abs(message.at)>8.64e15)continue;
          entries.push([new Date(message.at).toISOString().slice(0,10),message.role==='user'?'Prompts':'Scout replies',1]);
        }
      }
    }
    renderBillingChart(container,dates,billingChartData(dates,entries,labels),sections[kind]);
  }
  for(const [kind,selectRange] of ranges)selectRange.onchange=()=>render(kind);
  const renderAll=()=>Object.keys(sections).forEach(render);
  function renderPlanLimits(){
    const weekly=Number.isFinite(summary?.weeklyRemainingFraction);
    const credits=Number.isFinite(summary?.credits);
    $('billing-plan-limits').hidden=!(weekly || credits);
    $('billing-weekly-limit').hidden=!weekly;
    $('billing-credits').hidden=!credits;
    if(weekly){
      $('billing-weekly-meter').value=Math.max(0,Math.min(1,summary.weeklyRemainingFraction));
      $('billing-weekly-remaining').textContent=weeklyAllowanceLabel(summary);
    }
    if(credits)$('billing-credit-balance').textContent=billingNumber.format(summary.credits);
  }
  async function load(){
    const current=++request;
    select(tabs[0]);
    summary=null;
    renderPlanLimits();
    $('billing-usage-coverage').hidden=true;
    loadError=workspaceHasServer || workspaceStaticPreview?'':'Scout usage requires a workspace server.';
    renderAll();
    if(loadError)return;
    try{
      const result=await workspaceUsageSummary(30);
      if(current!==request)return;
      summary=result;
      renderPlanLimits();
      $('billing-usage-coverage').hidden=!window.briqIdentity?.id;
    }catch(error){
      if(current!==request)return;
      loadError=error.message;
    }
    renderAll();
  }
  return {load,reset};
}
