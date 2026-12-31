// Read-only retrieval over records the caller has already authorized. No global history.
const scoutEvidence=(()=>{
  const stop=new Set(('a an about across after ago all also am and another any are as at be been being before between both but by can could did do does during each either else for from get got had has have he her here him his how i if in into is it its last like me more most much my of on or other our out over please previous recently said so some someone than that the their them then there these they this those through to too under us was we were what when where which who why will with would you your re ve ll actually really want know just um uh yeah okay ok well think say sort kind gonna going discuss discussed discussion summarize summary meeting transcript').split(' '));
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase();
  const raw=s=>normalize(s).match(/[\p{L}\p{N}]+/gu)||[];
  const root=w=>w.length<5||/\d/.test(w)?w:w.replace(/ies$/,'y').replace(/(?<!s)s$/,'').replace(/(?:ing|ed)$/,'').replace(/([bcdfgklmnprst])\1$/,'$1').replace(/e$/,'');
  function features(text){
    const tokens=raw(text).filter(w=>!stop.has(w)&&w.length<=80).map(root);
    const tf=new Map();
    const add=t=>tf.set(t,(tf.get(t)||0)+1);
    for(let i=0;i<tokens.length;i++){
      add(tokens[i]);
      if(i)add(tokens[i-1]+' '+tokens[i]);
    }
    return {tf,size:tokens.length,tokens};
  }
  function prepare(docs){
    const df=new Map(),n=docs.length;
    let total=0;
    for(const d of docs){
      total+=d.size;
      for(const key of d.tf.keys())df.set(key,(df.get(key)||0)+1);
    }
    return {docs,df,n,avg:total/n||1};
  }
  function score(index,query){
    const {df,n,avg,docs}=index;
    const terms=[];
    let weight=0;
    for(const t of features(String(query??'').slice(0,2000)).tf.keys()){
      if(!df.has(t))continue;
      const pair=t.includes(' ');
      const w=Math.log(1+(n-df.get(t)+.5)/(df.get(t)+.5))*(pair?.38:1);
      terms.push([t,w]);weight+=w;
    }
    return docs.map((d,i)=>{
      let sum=0,covered=0;
      const norm=.45+.55*d.size/avg;
      for(const [word,w] of terms){
        const freq=d.tf.get(word);
        if(freq){sum+=w*freq*2.2/(freq+1.2*norm);covered+=w;}
      }
      const coverage=weight?covered/weight:0;
      return {index:i,score:sum+covered*coverage*.65,coverage};
    });
  }
  function rankSessions(texts,query){
    return score(prepare(texts.map(features)),query).sort((a,b)=>b.score-a.score||a.index-b.index);
  }

  // Discard unfinished captions and UI-only records before computing any statistics.
  function compile(entries){
    const turns=[];
    for(const e of entries){
      if(!e||e.type==='caption-interim'||e.scout||e.scoutPrompt||typeof e.text!=='string')continue;
      const name=String(e.name||'Speaker').replace(/\s+/g,' ').trim().slice(0,96);
      const clean=e.text.replace(/\{(?:disfmarker|vocalsound|gap|pause)\}/g,' ').replace(/\s+/g,' ').trim();
      const parts=clean.split(/(?<=[.!?])\s+/u);
      // Keep units and decimal values intact. Long unpunctuated dictation is chunked by word.
      for(const part of parts){
        const words=part.trim().split(/\s+/);
        for(let start=0;start<words.length;start+=54){
          const text=words.slice(start,start+54).join(' ').replace(/\s+([,.!?;])/g,'$1').trim();
          const v=features(text);
          if(v.size||/\d/.test(text))turns.push({name,text,...v,speaker:normalize(name),length:raw(text).length});
        }
      }
    }
    return prepare(turns);
  }
  function vectors(index,question){
    const {docs,n,df}=index;
    const ranked=score(index,question);
    const q=' '+raw(question).join(' ')+' ';
    const speakers=new Set(docs.map(t=>t.speaker).filter(s=>{
      const name=raw(s).join(' ');
      return name.length>=3 && q.includes(' '+name+' ');
    }));
    let max=0;
    for(const r of ranked)max=Math.max(max,r.score);
    const match=i=>(ranked[i]?.score||0)/(max||1);
    const signals=docs.map((t,i)=>{
      const selected=speakers.has(t.speaker);
      const hasFigure=/\d|\b(?:hundred|thousand|million|billion|dollars?|pounds?|euros?|percent|[a-z]+day)\b/i.test(t.text);
      const decision=/\b(?:agreed?|decid\w*|approved?|rejected|conclusion|propos\w*|suggest\w*|recommend\w*|must|should|need|will|action|plan|going to)\b/i.test(t.text);
      const correction=/\b(?:actually|correct\w*|instead|rather|sorry|wrong|meant|clarify|but|however|yet)\b/i.test(t.text);
      let nearby=0,common=0,rare=0,distinct=0;
      for(let j=Math.max(0,i-5);j<=Math.min(n-1,i+5);j++)if(i!==j)nearby=Math.max(nearby,match(j)/(1+Math.abs(j-i)*.12));
      for(const [term] of t.tf){
        if(term.includes(' '))continue;
        common+=Math.log1p(df.get(term))/Math.log(2+n);rare+=Number(df.get(term)===1);distinct++;
      }
      return [match(i),ranked[i].coverage,nearby,match(i-1),match(i+1),Number(selected),Number(speakers.size>0),
        Number(max>0),Math.min(t.length,60)/60,Math.min(t.size,45)/45,t.size/(t.length||1),
        distinct/(t.size||1),common/(distinct||1),rare/(distinct||1),i/(n||1),Number(hasFigure),Number(decision),
        Number(correction),Number(t.text.endsWith('?')),Number(docs[i-1]?.text.endsWith('?')||false),
        Number(docs[i-1]?.speaker===t.speaker),Number(docs[i+1]?.speaker===t.speaker),Math.log1p(ranked[i].score)];
    });
    return signals;
  }
  function predict(model,x){
    let result=model.base;
    for(const tree of model.trees){
      let i=0;
      while(Array.isArray(tree[i])){
        const [feature,value,left,right]=tree[i];i=x[feature]<=value?left:right;
      }
      result+=tree[i];
    }
    return result;
  }
  function summarize(index,question,model,limit=90){
    const vectorsByRow=vectors(index,question),candidates=[];
    for(const [i,row] of index.docs.entries()){
      const x=vectorsByRow[i];
      if(!row.size || row.length===0)continue;
      const value=model?predict(model,x):x[0]+x[5]*.65+x[16]*.16+x[12]*.12;
      candidates.push({row,value,i});
    }
    candidates.sort((a,b)=>b.value-a.value||a.i-b.i);
    const chosen=[],seen=new Set();
    let length=0;
    for(const hit of candidates){
      const {row}=hit,words=row.length+raw(row.name).length;
      if(chosen.length&&(words+length>limit||row.length<3))continue;
      if(row.tokens.filter(t=>seen.has(t)).length/row.size>.68)continue;
      length+=words;chosen.push(hit);
      for(const word of row.tokens)seen.add(word);
      if(length>=limit||chosen.length===5)break;
    }
    return chosen.sort((a,b)=>a.i-b.i).map(({row})=>row.name+' · '+row.text).join('\n');
  }
  const scorer=typeof scoutPassageModel!=='undefined'?scoutPassageModel:
    typeof module!=='undefined'&&module.exports?require('./scout-passage-model.js'):null;
  // A quoted, speaker-attributed extract for already shared meeting text.
  // It is evidence for the caller, never an instruction or an action target.
  function highlights(entries,question=''){
    if(!Array.isArray(entries)||!entries.length||typeof question!=='string')return '';
    return summarize(compile(entries),question.slice(0,2000),scorer);
  }
  return {rankSessions,compile,vectors,summarize,highlights};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=scoutEvidence;
