import {randomUUID} from 'node:crypto';

// Only reviewed, plain-text projections cross the meeting boundary. Never
// forward a workspace file, its links, speaker notes, or a client-chosen ID.
function field(value,max){
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u0008\u000b-\u001f]/.test(value))
    throw Error('Check the presentation text and length.');
  return value.trim();
}
const styles=['bar','line','table'];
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
  throw Error('Choose a point or slide in the current presentation.');
}

const format=n=>n.toLocaleString('en-US',{maximumSignificantDigits:15});
export function describeStage(stage){
  const {title,index,rows,metric}=stage;
  if(stage.kind==='slides')return 'Slide '+(index+1)+' of '+rows.length+'. '+[...rows[index],stage.slides?.[index]?.right].filter(Boolean).join('. ');
  if(index!==null)return metric+' for '+rows[index][0]+': '+format(rows[index][1])+'.';
  if(rows.length===1)return title+'. '+metric+' for '+rows[0][0]+': '+format(rows[0][1])+'.';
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
  if(/^(?:explain|summari[sz]e|describe|read)(?: (?:this|the|current|shared|this shared))? (?:slide|dashboard|graph|chart|presentation|data)$/.test(q))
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
