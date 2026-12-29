const dayLength=86400000;
const usageFields=['requests','measured','input','output','cached','reasoning'];

export function scoutAccountUsage(store,account){
  const key='scout-usage/'+account;
  return {
    async readSummary(since){
      const {value}=await store.read(key) || {};
      const days=(value?.days || []).filter(day=>day.date>=since);
      return {
        rows:days.flatMap(day=>day.models.map(row=>({day:day.date,...row}))),
        tools:days.flatMap(day=>day.tools.map(row=>({day:day.date,...row})))
      };
    },
    async record(row,toolCalls){
      const cutoff=new Date(Date.parse(row.day)-89*dayLength).toISOString().slice(0,10);
      for(let attempt=0;attempt<5;attempt++){
        const entry=await store.read(key);
        const days=(entry?.value.days || []).filter(day=>day.date>=cutoff);
        let today=days.find(day=>day.date===row.day);
        if(!today){
          today={date:row.day,models:[],tools:[]};
          days.push(today);
        }
        const model=today.models.find(model=>model.model===row.model);
        if(model){
          for(const field of usageFields)model[field]+=row[field];
        }else{
          const {day,...counts}=row;
          today.models.push(counts);
        }
        for(const [name,calls] of toolCalls){
          const tool=today.tools.find(tool=>tool.tool===name);
          if(tool)tool.calls+=calls;
          else today.tools.push({tool:name,calls});
        }
        try{
          await store.write(key,{days},{ifMatch:entry?.etag});
          return;
        }catch(error){
          if(error.status!==412 || attempt===4)throw error;
          await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));
        }
      }
    }
  };
}
