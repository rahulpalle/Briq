// Short, fixed-budget sample of one real ARC-AGI-3 environment. No leaderboard submission.
const {spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {models}=require('../arena/pilot.cjs');
const {digest}=require('./bank.cjs');
async function run(root,limit,floor){
  const client=await require('./gateway.cjs').gateway(limit,floor);
  const agents=['chat','call','meeting',...models.slice(0,2)];
  const fd=fs.openSync(path.join(root,'arc-run.jsonl'),'wx',0o600);
  const engine=spawn(path.join(root,'arcenv/bin/python'),['-I','-B',path.join(__dirname,'arc.py')],{
    cwd:root,env:{PATH:'/usr/bin:/bin',HOME:root,MPLCONFIGDIR:path.join(root,'plot')},stdio:['pipe','pipe','ignore']});
  const feed=createInterface({input:engine.stdout})[Symbol.asyncIterator]();
  const observe=async cmd=>{
    engine.stdin.write(JSON.stringify(cmd)+'\n');
    const {value,done}=await feed.next();
    assert(!done,'ARC offline environment unavailable');
    const o=JSON.parse(value);
    assert(o.grid.length===21&&o.grid.every(s=>/^[a-f0-9]{21}$/.test(s)));
    assert(Number.isInteger(o.levels)&&o.levels>=0);
    return o;
  };
  let first;
  try{
    for(const mode of agents){
      let state=await observe('reset'),history=[],previous;
      first??=digest(state.grid.join(''));
      assert.equal(first,digest(state.grid.join('')));
      for(let turn=0;turn<6;turn++){
        if(!await client.available())return;
        const changes=[];
        if(previous)for(let y=0;y<21;y++)for(let x=0;x<21;x++)if(previous[y][x]!==state.grid[y][x])changes.push([x,y]);
        const input='Explore an unknown visual puzzle. Each digit or letter below is a color. Actions 1,2,3,4 move up, down, left, right. Discover the objective by interacting. Choose three moves. Return exactly three digits and nothing else. Prior moves '+(history.join(' ')||'none')+'. Cells changed after the last sequence (x,y) '+JSON.stringify(changes.slice(0,12))+'. Current grid:\n'+state.grid.join('\n');
        const hosted=!mode.includes('/'),model=hosted?models[1]:mode;
        const record={mode,model,turn,before:state.levels,observation:digest(input)};
        try{
          const output=await client.answer(record,input);
          if(!['stop','end_turn'].includes(record.finish)){record.error='incomplete';break;}
          if(!/^[1-4]{3}$/.test(output?.trim()||'')){record.error='invalid action';break;}
          record.moves=output.trim();history.push(record.moves);previous=state.grid;
          state=await observe(record.moves);
          record.levels=state.levels;record.state=state.state;
          if(state.state!=='NOT_FINISHED')break;
        }catch(e){record.error='incomplete';record.reason=e.name;
          return;}
        finally{fs.writeSync(fd,JSON.stringify(record)+'\n');console.log(mode,turn,record.levels,record.error||'',record.status,record.finish);}
      }
    }
  }finally{
    engine.stdin.end();engine.kill();fs.closeSync(fd);
    await client.summary();
  }
}
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4])).catch(e=>{console.error(e.message);process.exitCode=1});
