// Call canvas expressions are data. Parse once, only operate on numeric
// bindings, never resolve a property, execute source or access browser globals.
const scoutCanvasMath=(()=>{
  const ops={
    '+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'/':(a,b)=>a/b,'^':(a,b)=>a**b,
    neg:a=>-a,abs:Math.abs,sqrt:Math.sqrt,exp:Math.exp,log:Math.log,log10:Math.log10,
    sin:Math.sin,cos:Math.cos,tan:Math.tan,round:Math.round,floor:Math.floor,ceil:Math.ceil,
    sign:Math.sign,min:(a,b)=>Math.min(a,b),max:(a,b)=>Math.max(a,b),pow:Math.pow,
    if:(a,b,c)=>a?b:c,lt:(a,b)=>+(a<b),gt:(a,b)=>+(a>b),eq:(a,b)=>+(a===b)
  };
  const rank={'+':1,'-':1,'*':2,'/':2,'^':4};
  function compile(src,names=[]){
    const error=()=>{throw Error('Check the formula, input names and parentheses.');};
    if(typeof src!=='string'||src.length>320)error();
    const tokens=src.replaceAll('**','^').replaceAll('−','-').replaceAll('×','*').replaceAll('÷','/').replaceAll('²','^2').replaceAll('³','^3')
      .match(/(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[a-zA-Z_]\w*|\S/g)||[];
    if(tokens.length>120)error();
    let at=0;
    const take=token=>tokens[at]===token && (++at,true);
    function read(min=1,depth=0){
      if(depth>24)error();
      const token=tokens[at++];
      let value;
      if(token==='('){
        value=read(1,depth+1);if(!take(')'))error();
      }else if(token==='+'||token==='-'){
        value=read(3,depth+1);if(token==='-')value=['neg',value];
      }else if(token && Number.isFinite(Number(token)))value=Number(token);
      else if(token==='pi' || token==='e')value=token==='pi'?Math.PI:Math.E;
      else if(Object.hasOwn(ops,token) && take('(')){
        const args=[read(1,depth+1)];
        while(take(','))args.push(read(1,depth+1));
        if(!take(')') || args.length!==ops[token].length)error();
        value=[token,...args];
      }else if(names.includes(token))value=token;
      else error();
      while(Object.hasOwn(rank,tokens[at]) && rank[tokens[at]]>=min){
        const op=tokens[at++];
        value=[op,value,read(rank[op]+(op==='^'?0:1),depth+1)];
      }
      return value;
    }
    const tree=read();
    if(at!==tokens.length)error();
    function run(n,env){
      if(typeof n==='number')return n;
      if(typeof n==='string')return Object.hasOwn(env,n) && Number.isFinite(env[n])?env[n]:NaN;
      if(n[0]==='if'){const cond=run(n[1],env);return Number.isFinite(cond)?run(cond?n[2]:n[3],env):NaN;}
      const args=n.slice(1).map(a=>run(a,env));
      return args.every(Number.isFinite)?ops[n[0]](...args):NaN;
    }
    // Exact symbolic polynomial derivative with all non-x controls held fixed.
    function polynomial(n,env){
      if(!Array.isArray(n))return n==='x'?[0,1]:[run(n,env)];
      const [op,l,r]=n;
      const a=polynomial(l,env),b=r===undefined?[]:polynomial(r,env);
      const mult=(u,v)=>{
        if(u.length+v.length>22)throw Error();
        const p=Array(u.length+v.length-1).fill(0);
        u.forEach((f,i)=>v.forEach((g,j)=>p[i+j]+=f*g));
        return p;
      };
      if(op==='neg')return a.map(v=>-v);
      if(op==='*')return mult(a,b);
      if(op==='/' && b.length===1 && b[0])return a.map(v=>v/b[0]);
      if(op==='+' || op==='-')return Array.from({length:Math.max(a.length,b.length)},(_,i)=>ops[op](a[i]??0,b[i]??0));
      if((op==='^'||op==='pow') && b.length===1 && Number.isInteger(b[0]) && b[0]>=0 && b[0]<=20)
        return Array(b[0]).fill(a).reduce(mult,[1]);
      if(!JSON.stringify(n).includes('"x"'))return [run(n,env)];
      throw Error();
    }
    return {at(env){const v=run(tree,env);return Number.isFinite(v)?v:NaN;},
      derivative(env){
        try{
          const p=polynomial(tree,env);
          if(!p.every(Number.isFinite))return;
          return p.slice(1).map((v,i)=>{
            v=Number((v*(i+1)).toPrecision(9));
            if(!v)return '';
            return (v<0?' − ':' + ')+(i && Math.abs(v)===1?'':Math.abs(v))+(i>1?'x^'+i:i?'x':'');
          }).reverse().join('').replace(/^ (?:\+ |− )/,m=>m.includes('−')?'−':'')||'0';
        }catch{return;}
      }};
  }

  // Fit a trend plus a separate intercept per season. Compare the last
  // cycle with out-of-sample predictions trained only on earlier rows.
  function seasonal(source,period,horizon){
    const {columns,rows,title}=source,n=rows.length,step=rows[1][0]-rows[0][0];
    if(!Number.isInteger(period)||period<2||period>60||n<period*3||!Number.isInteger(horizon)||horizon<1||horizon>120||
      rows.some((r,i)=>Math.abs(r[0]-rows[0][0]-step*i)>Math.abs(step)*1e-7))return;
    const fmt=v=>Number(v.toPrecision(8));
    const fit=(size,j)=>{
      const bins=Array.from({length:period},()=>({n:0,x:0,y:0}));
      for(let i=0;i<size;i++){const b=bins[i%period];b.n++;b.x+=i;b.y+=rows[i][j];}
      for(const b of bins){b.x/=b.n;b.y/=b.n;}
      let xx=0,xy=0,sse=0;
      for(let i=0;i<size;i++){
        const b=bins[i%period];xx+=(i-b.x)**2;xy+=(i-b.x)*(rows[i][j]-b.y);
      }
      const at=i=>{const b=bins[i%period];return b.y+xy/xx*(i-b.x);};
      for(let i=0;i<size;i++)sse+=(rows[i][j]-at(i))**2;
      const sigma=Math.sqrt(sse/(size-period-1));
      return {at,band(i){const b=bins[i%period];return 1.96*sigma*Math.sqrt(1+1/b.n+(i-b.x)**2/xx);}};
    };
    const all=columns.slice(1).map((_,j)=>fit(n,j+1));
    const held=columns.slice(1).map((label,j)=>{
      const m=fit(n-period,j+1);
      const errors=rows.slice(-period).map((r,i)=>m.at(n-period+i)-r[j+1]);
      const avg=fn=>fmt(errors.reduce((s,v)=>s+fn(v),0)/period);
      return [label,avg(Math.abs),fmt(Math.sqrt(avg(v=>v*v)))];
    });
    const future=Array.from({length:horizon},(_,i)=>[Number((rows[n-1][0]+(i+1)*step).toPrecision(14)),...all.map(m=>fmt(m.at(n+i)))]);
    const bands=future.flatMap(([x],i)=>all.map((m,j)=>[x,columns[j+1],fmt(m.at(n+i)),fmt(m.at(n+i)-m.band(n+i)),fmt(m.at(n+i)+m.band(n+i))]));
    return [{...source,name:'Seasonal trend',observed:n,rows:[...rows,...future],
        note:'Dashed lines project a linear trend plus a repeating '+period+'-period pattern.'},
      {type:'matrix',name:'Prediction ranges',title,headings:['Period','Series','Estimate','Low','High'],rows:bands,
        note:'Approximate 95% prediction intervals use 1.96 standard errors and assume independent normal residuals. Small samples and changes in trend can widen uncertainty.'},
      {type:'matrix',name:'Backtest',title:'Last '+period+' observations held out',headings:['Series','MAE','RMSE'],rows:held,
        note:'Average absolute error and root mean squared error on the final cycle, before refitting. Lower is better.'}];
  }
  return {compile,seasonal};
})();
