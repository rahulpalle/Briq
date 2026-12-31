import {randomUUID} from 'node:crypto';

// Only reviewed display values and validated drawing coordinates cross the room boundary. Never
// forward a workspace file, its links, speaker notes, or a client-chosen ID.
function field(value,max){
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(value))
    throw Error('Check the presentation text and length.');
  return value.trim();
}
const styles=['bar','line','table'];
// Validate a plain-text snapshot independently of the host picker. Never
// spread the original object or accept file identifiers, markup or formulas.
function strokes(input){
  const invalid=()=>{throw Error('Choose a valid drawing under 48 KB.');};
  if(!Array.isArray(input)||!input.length||input.length>512)invalid();
  let count=0;
  return input.map(s=>{
    const points=Array.isArray(s)?s:s?.points,width=s?.width??2,color=s?.color??'#ffffff';
    if(!Array.isArray(points)||!points.length||(count+=points.length)>5000||
        typeof color!=='string'||!/^#[a-f\d]{6}$/i.test(color)||!Number.isFinite(width)||width<=0||width>100)invalid();
    return {points:points.map(pair=>{
      if(!Array.isArray(pair)||pair.length!==2||!pair.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000))invalid();
      return [pair[0],pair[1]];
    }),width,color};
  });
}
function snapshot(data,title){
  const sheet=data.kind==='sheet',rows=data.rows;
  if(!Array.isArray(rows)||!rows.length||rows.length>(sheet?500:80))throw Error('Select a smaller range or fewer pages.');
  const width=sheet&&rows[0]?.length;
  if(sheet&&(!Number.isInteger(width)||width<1||width>32))throw Error('Select up to 32 columns.');
  const result={id:randomUUID(),title,kind:data.kind,index:0,narrate:data.narrate===true,
    rows:rows.map(row=>{
      if(!Array.isArray(row)||row.length!==(sheet?width:2))throw Error('Check the number of cells in each row.');
      if(!sheet)return [field(row[0],140),field(row[1],2400)];
      return row.map(c=>c===''?'':field(c,1000));
    })};
  if(!sheet&&data.drawing){
    if(rows.length!==1)throw Error('Choose a single drawing.');
    result.drawing=strokes(data.drawing);
  }
  if(!result.rows.some(r=>r.some(Boolean))||Buffer.byteLength(JSON.stringify(result))>48000)
    throw Error('Choose a nonempty selection under 48 KB.');
  return result;
}
// Copy only fields shown in the review. In particular never copy speaker
// notes, HTML, media, attachment links, animations or the source file ID.
function slideDetails(raw,i){
  const layout=raw?.layout??(i?'standard':'cover');
  if(!['cover','standard','columns'].includes(layout))throw Error('Choose a slide layout.');
  const right=layout==='columns'&&raw?.right?field(raw.right,1200):'';
  const style={},source=raw?.style;
  for(const k of ['background','color','accent']){
    if(source?.[k]===undefined)continue;
    if(typeof source[k]!=='string'||!/^[0-9a-f]{6}$/i.test(source[k]))throw Error('Choose a slide color.');
    style[k]=source[k].toUpperCase();
  }
  for(const k of ['font','headingFont']){
    if(source?.[k]===undefined)continue;
    if(typeof source[k]!=='string'||!/^[A-Za-z][A-Za-z0-9 -]{0,47}$/.test(source[k]))throw Error('Choose a supported typeface.');
    style[k]=source[k];
  }
  if(['Left','Center','Right'].includes(source?.align))style.align=source.align;
  if(source?.bold===true)style.bold=true;
  return {layout,right,style};
}
function content(data){
  const title=field(data?.title,120);
  if(['sheet','document'].includes(data.kind))return snapshot(data,title);
  const rows=data.rows;
  const deck=data.kind==='slides';
  if(!deck&&data.kind!=='dashboard')throw Error('Choose a dashboard or slides.');
  if(!Array.isArray(rows)||!rows.length||rows.length>(deck?40:100))
    throw Error('Use 1–40 slides or 1–100 data points.');
  const result={id:randomUUID(),kind:data.kind,title,index:deck?0:null,narrate:data.narrate===true,
    rows:rows.map(pair=>{
      if(!Array.isArray(pair)||pair.length!==2)throw Error('Check each row.');
      const label=field(pair[0],deck?140:90);
      if(deck)return [label,pair[1]===''?'':field(pair[1],1200)];
      if(!Number.isFinite(pair[1])||Math.abs(pair[1])>1e12)throw Error('Enter a valid number in every row.');
      return [label,pair[1]];
    })};
  if(deck && data.slides!==undefined){
    if(!Array.isArray(data.slides)||data.slides.length!==rows.length)throw Error('Check the slide layouts.');
    result.slides=data.slides.map(slideDetails);
    if(data.index!==undefined){
      if(!Number.isInteger(data.index)||data.index<0||data.index>=rows.length)throw Error('Choose a starting slide.');
      result.index=data.index;
    }
  }
  if(!deck){
    if(!styles.includes(data.style))throw Error('Choose a graph type.');
    result.style=data.style;
    result.metric=field(data.metric,64);
  }
  if(Buffer.byteLength(JSON.stringify(result))>32000)throw Error('Use a smaller presentation (32 KB maximum).');
  return result;
}
export function changeStage(current,command){
  const {action,index,style}=command;
  if(action==='start')return content(command.content);
  if(!current)throw Error('Present a dashboard or slides first.');
  if(action==='stop')return null;
  if(action==='explain')return current;
  if(action==='style'&&current.kind==='dashboard'&&styles.includes(style))return {...current,style};
  if(action==='select'&&Number.isInteger(index)&&index>=0&&index<current.rows.length)return {...current,index};
  if(action==='select'&&current.kind==='dashboard'&&index===null)return {...current,index};
  throw Error('Choose a point, slide, page or row in the current presentation.');
}

const format=n=>n.toLocaleString('en-US',{maximumSignificantDigits:15});
export function describeStage(stage){
  const {title,index,rows,metric}=stage;
  if(stage.kind==='document')return 'Page '+(index+1)+' of '+rows.length+'. '+rows[index].join('. ');
  if(stage.kind==='sheet'){
    if(!index)return title+'. '+rows.length+' rows, '+rows[0].length+' columns. '+rows[0].join(', ');
    return 'Row '+(index+1)+'. '+rows[index].map((v,i)=>(rows[0][i]||'Column '+(i+1))+' '+(v||'blank')).join('. ');
  }
  if(stage.kind==='slides'){
    const [heading,body]=rows[index];
    let spoken=body;
    if(/^Sources$/i.test(heading)&&/https?:\/\//i.test(body))spoken='The source links are on screen.';
    else if(/^Category\tValue(?:\tSource)?\n/.test(body))
      spoken=body.split('\n').slice(1).map(line=>line.split('\t').slice(0,2).join(', ')).join('. ');
    return 'Slide '+(index+1)+' of '+rows.length+'. '+[heading,spoken,stage.slides?.[index]?.right].filter(Boolean).join('. ')
      .replace(/https?:\/\/\S+/gi,'link').replace(/\t/g,', ');
  }
  if(index!==null)return metric+' for '+rows[index][0]+': '+format(rows[index][1])+'.';
  if(rows.length===1)return title+'. '+metric+' for '+rows[0][0]+': '+format(rows[0][1])+'.';
  if(rows.length===2&&rows[0][0]==='Previous'&&rows[1][0]==='Current'){
    const [a,b]=rows.map(r=>r[1]);
    return title+'. '+metric+'. Current '+format(b)+'. Previous '+format(a)+'. Change '+format(b-a)+'.';
  }
  const max=Math.max(...rows.map(r=>r[1]));
  const leaders=rows.filter(r=>r[1]===max);
  const peak=leaders.length===1?leaders[0][0]+' leads with ':leaders.length+' entries tie at ';
  return title+'. '+rows.length+' data points. Total '+metric+': '+format(rows.reduce((n,r)=>n+r[1],0))+'. '+peak+format(max)+'.';
}
// Constrain numeric answers to a specific displayed measure and exact
// labels. A question about a different metric goes to the regular Q&A path.
export function stageInsight(stage,question){
  if(!stage)return;
  const q=question.trim().toLowerCase().replace(/[?.!]+$/,'');
  if(/^(?:explain|summari[sz]e|describe|read)(?: (?:this|the|current|shared|this shared))? (?:slide|page|document|sheet|row|dashboard|graph|chart|presentation|data)$/.test(q))
    return {text:describeStage(stage)};
  if(stage.kind==='slides'){
    if(/^(?:how many slides(?: are there| are in (?:this|the) (?:presentation|deck))?|what is the slide count)$/.test(q))
      return {text:stage.rows.length+' slide'+(stage.rows.length===1?'':'s')+'.'};
    if(/^(?:what slide (?:is this|are we on)|what is the current slide)$/.test(q))
      return {text:'Slide '+(stage.index+1)+' of '+stage.rows.length+'. '+stage.rows[stage.index][0]};
    const read=q.match(/^(?:read|describe|what(?: is|'s) on) slide (\d{1,3})$/);
    if(read){
      const index=Number(read[1])-1;
      return {text:stage.rows[index]?describeStage({...stage,index}):'There is no slide '+read[1]+' in this presentation.'};
    }
    return;
  }
  if(stage.kind==='sheet'){
    const cell=q.match(/^(?:what(?:'s| is) (?:in )?|read |show )(?:cell )?([a-z]{1,2})(\d{1,3})$/);
    if(cell){
      const x=[...cell[1]].reduce((n,c)=>26*n+c.charCodeAt(0)-96,0)-1,y=Number(cell[2])-1;
      const value=stage.rows[y]?.[x];
      return {text:value===undefined?'That cell is outside the shared selection.':cell[1].toUpperCase()+cell[2]+' · '+(value||'Blank')};
    }
  }
  if(stage.kind!=='dashboard')return;
  const {rows,metric}=stage;
  const escaped=metric.toLowerCase().replace(/[.*+?^$()|[\]\\]/g,'\\$&');
  const prefix="^(?:what(?:'s| is| was| are| were)|show(?: me| us)?|give me|calculate) (?:the )?";
  const measure='(?:'+escaped+'|values?)';
  const scope='(?: (?:on|in|of|for) (?:this|the) (?:dashboard|chart|graph|table|data))?$';
  const summary=new RegExp(prefix+'(total|average|mean|median|range|highest|lowest|maximum|minimum)(?: '+measure+')?'+scope).exec(q);
  const specific=new RegExp(prefix+measure+' (?:for|in) (.+)$').exec(q);
  if(specific){
    const matches=rows.flatMap(([label],i)=>label.toLowerCase()===specific[1]?[i]:[]);
    if(matches.length!==1)return {text:matches.length?'More than one row has that label.':'That label is not on the current dashboard.'};
    const index=matches[0],[label,value]=rows[index];
    return {index,text:metric+' for '+label+': '+format(value)+'.'};
  }
  const extreme=new RegExp('^which (?:month|day|category|point|speaker) (?:was|is|has|had) (?:the )?(highest|lowest|largest|smallest|most|least)(?: '+measure+')?$').exec(q);
  if(!summary&&!extreme)return;
  const requested=(summary||extreme)[1];
  if(requested==='median'||requested==='range'){
    const sorted=rows.map(([,value])=>value).sort((a,b)=>a-b),m=Math.floor(sorted.length/2);
    const value=requested==='range'?sorted.at(-1)-sorted[0]:
      sorted.length%2?sorted[m]:(sorted[m-1]+sorted[m])/2;
    return {text:(requested==='range'?'Range ':'Median ')+metric+': '+format(value)+'.'};
  }
  if(/^(total|average|mean)$/.test(requested)){
    const total=requested==='total';
    const value=rows.reduce((a,r)=>a+r[1],0)/(total?1:rows.length);
    return {text:(total?'Total ':'Average ')+metric+': '+format(value)+'.'};
  }
  const high=!/^(lowest|minimum|smallest|least)$/.test(requested);
  const value=(high?Math.max:Math.min)(...rows.map(r=>r[1]));
  const matches=rows.flatMap((r,i)=>r[1]===value?[i]:[]);
  return {index:matches.length===1?matches[0]:null,
    text:(high?'Highest ':'Lowest ')+metric+': '+format(value)+' ('+matches.map(i=>rows[i][0]).join(', ')+').'};
}

export function stageCommand(stage,question){
  if(!stage)return;
  const q=question.trim().toLowerCase().replace(/^(?:(?:can|could|would) you )?(?:please )?/,'').replace(/[?.!]+$/,'');
  let m;
  if(/^(?:stop presenting|end (?:the )?presentation|hide (?:the )?(?:dashboard|slides|chart))$/.test(q))return {action:'stop'};
  if(stage.kind==='slides'){
    if((m=/^(?:go to (?:the )?)?(next|previous|prior|last|first)(?: slide)?$/.exec(q)))
      return {action:'select',index:({first:0,last:stage.rows.length-1,next:stage.index+1})[m[1]]??stage.index-1};
    if((m=/^(?:show |go to |jump to |move to )?(?:the )?slide (?:number )?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)$/.exec(q))){
      const words='one two three four five six seven eight nine ten'.split(' ');
      return {action:'select',index:/^\d+$/.test(m[1])?Number(m[1])-1:words.indexOf(m[1])};
    }
    if((m=/^(?:show|go to|jump to) (?:the )?slide (?:called |titled |named )(.+)$/.exec(q))){
      const ids=stage.rows.flatMap(([title],i)=>title.toLowerCase()===m[1]?[i]:[]);
      return {action:'select',index:ids.length===1?ids[0]:-1};
    }
  }
  if(stage.kind!=='dashboard'){
    const item=stage.kind==='slides'?'slide':stage.kind==='sheet'?'row':'page';
    if((m=/^(?:go to |show |highlight |select |read )?(?:the )?(first|last|next|previous|back|prior|\d+)(?: (slide|page|row))?$/.exec(q))&&(!m[2]||m[2]===item)){
      const index=({first:0,last:stage.rows.length-1,next:stage.index+1,previous:stage.index-1,prior:stage.index-1,back:stage.index-1})[m[1]];
      if(index!==undefined)return {action:'select',index};
    }
    if((m=/^(?:(?:jump|go|skip|move) to |show |read |select |highlight )?(?:the )?(slide|row|page) (?:number )?(\d+)$/.exec(q))&&m[1]===item)
      return {action:'select',index:Number(m[2])-1};
    if(item!=='row'&&(m=/^(?:jump to|go to|show|skip to|move to) (?:the )?(.+?)(?: slide| page)?$/.exec(q))){
      const match=name=>name.toLowerCase().split(' · ')[0]===m[1]||name.toLowerCase()===m[1];
      const hits=stage.rows.flatMap(([name],i)=>match(name)?[i]:[]);
      if(hits.length||/^(?:jump to|go to|skip to|move to) /.test(q))return {action:'select',index:hits.length===1?hits[0]:-1};
    }
    return;
  }else{
    if((m=/^(?:switch to|change to|show|switch (?:it|this|the chart) to|show (?:it|this) as) (?:a |the )?(bar|line|table)(?: chart| graph)?$/.exec(q)))
      return {action:'style',style:m[1]};
    if(/^(?:clear (?:the )?highlight|show all points)$/.test(q))return {action:'select',index:null};
    if((m=/^(?:highlight|select|focus on) (.+)$/.exec(q))){
      const indices=stage.rows.flatMap(([label],i)=>label.toLowerCase()===m[1]?[i]:[]);
      return {action:'select',index:indices.length===1?indices[0]:-1};
    }
  }
}
