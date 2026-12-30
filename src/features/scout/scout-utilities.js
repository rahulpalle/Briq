// Small deterministic tools for built-in mode. Never interpret a prompt as JS.
const scoutUtilities=(()=>{
  const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  // Accept common dictated number forms, but never guess at a missing operator.
  function spokenNumbers(text){
    return text.replace(/\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?\b/g,word=>{
      const [ten,unit]=word.split(/[ -]/);
      return (tens.indexOf(ten)+2)*10+(unit?units.indexOf(unit):0);
    }).replace(/\b[a-z]+\b/g,word=>units.includes(word)?String(units.indexOf(word)):word);
  }
  function expression(input){
    const text=input.toLowerCase()
      .replace(/^(?:what(?: is|'s)|calculate|compute|evaluate|solve|how much is)\s*:?\s*/,'')
      .replace(/\s*(?:=|equals|\bis|\?)$/,'').trim()
      .replace(/\bplus\b/g,'+').replace(/\b(?:minus|negative)\b|−/g,'-')
      .replace(/\b(?:times|multiplied by)\b|×/g,'*').replace(/\bdivided by\b|÷/g,'/');
    if(!text || !/[+*/()-]|\b(?:and|not|or)\b/.test(text))return;
    const tokens=spokenNumbers(text).match(/\d+(?:\.\d+)?|[a-z]+|[^\s]/g);
    if(tokens.length>512)return;
    let cursor=0;
    function take(token){
      if(tokens[cursor]!==token)return false;
      cursor++;
      return true;
    }
    const precedence={or:1,and:2,'+':3,'-':3,'*':4,'/':4};
    function parse(min=1){
      const token=tokens[cursor++];
      let value;
      if(token==='('){
        value=parse();
        if(!take(')'))throw Error();
      }else if(token==='not'){
        const child=parse(5);
        if(typeof child!=='boolean')throw Error();
        value=!child;
      }else if(token==='-' || token==='+'){
        const child=parse(5);
        if(typeof child!=='number')throw Error();
        value=token==='-'?-child:child;
      }else if(token==='true' || token==='false')value=token==='true';
      else if(/^\d+(?:\.\d+)?$/.test(token))value=Number(token);
      else throw Error();
      if(typeof value==='number' && Math.abs(value)>Number.MAX_SAFE_INTEGER)throw Error();
      while(Object.hasOwn(precedence,tokens[cursor]) && precedence[tokens[cursor]]>=min){
        const op=tokens[cursor++],right=parse(precedence[op]+1);
        if(op==='and'||op==='or'){
          if(typeof right!=='boolean'||typeof value!=='boolean')throw Error();
          value=op==='and'?value&&right:value||right;
        }else{
          if(typeof right!=='number'||typeof value!=='number'||(op==='/'&&!right))throw Error();
          value=op==='+'?value+right:op==='-'?value-right:op==='*'?value*right:value/right;
          if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)throw Error();
        }
      }
      return value;
    }
    try{
      const value=parse();
      if(cursor!==tokens.length)return;
      if(typeof value==='boolean')return value?'True':'False';
      return String(Number.isInteger(value)?value:Number(value.toPrecision(15)));
    }catch{ /* Leave unsupported syntax to the normal help path. */ }
  }
  // Anchor on an explicit date. UTC day arithmetic avoids DST shifts. Never
  // infer a locale from ambiguous slash dates or normalize impossible dates.
  function calendar(text){
    const [question,options,...rest]=text.split(/\n(?:choices|options):\s*/i);
    if(rest.length || !/\bdate\b/i.test(question))return;
    const monthNames='january february march april may june july august september october november december'.split(' ');
    const normalized=question.toLowerCase().replace(/^what date (is|was|will be) /,'what $1 the date ').replace(/(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]+),? (\d{4})/g,'$2 $1, $3')
      .replace(/\b([a-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/g,(all,m,d,y)=>{
        const month=monthNames.findIndex(n=>n===m||n.slice(0,3)===m);
        return month<0?all:y+'-'+(month+1)+'-'+d;
      }).replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,(all,a,b,y)=>
        /mm\/dd\/yyyy/i.test(question)?y+'-'+a+'-'+b:all)
      .replace(/ in (?:mm\/dd\/yyyy|yyyy-mm-dd)\??$/,'').replace(/\?$/,'');
    const anchor=normalized.match(/^(today|yesterday|tomorrow) (?:is|was|will be) (\d{4}-\d\d?-\d\d?)[.,] +what (?:is|was|will be) the date (.+)$/);
    const direct=normalized.match(/^(?:what(?:'s| is| was| will be) (?:the )?date|calculate the date) (.+) (after|from|before) (\d{4}-\d\d?-\d\d?)$/);
    if(!anchor&&!direct)return;
    const [year,month,day]=(anchor?anchor[2]:direct[3]).split('-').map(Number);
    const date=new Date(Date.UTC(year,month-1,day));
    if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return;
    const relative={today:0,yesterday:-1,tomorrow:1,'the day after tomorrow':2,'the day before yesterday':-2};
    if(anchor)date.setUTCDate(day-relative[anchor[1]]);
    const when=anchor?anchor[3]:direct[1]+' '+(direct[2]==='before'?'ago':'from now');
    if(Object.hasOwn(relative,when))date.setUTCDate(date.getUTCDate()+relative[when]);
    else{
      const shift=when.match(/^(\d{1,5}|one|a) (days?|weeks?|months?|years?|hours?) (ago|from now|later|from today|before today)$/);
      if(!shift)return;
      const n=(Number.isNaN(+shift[1])?1:+shift[1])*(/ago|before/.test(shift[3])?-1:1);
      const unit=shift[2];
      if(/month|year/.test(unit)){
        const d=date.getUTCDate();
        date.setUTCMonth(date.getUTCMonth()+n*(unit.startsWith('year')?12:1));
        if(date.getUTCDate()!==d)return;
      }else{
        if(unit.startsWith('hour')&&n%24)return;
        date.setUTCDate(date.getUTCDate()+n*(unit.startsWith('week')?7:unit.startsWith('hour')?1/24:1));
      }
    }
    if(!(date.getUTCFullYear()>=1000&&date.getUTCFullYear()<=9999))return;
    const iso=date.toISOString().slice(0,10);
    const value=/mm\/dd\/yyyy/i.test(question)?iso.slice(5).replace('-','/')+'/'+iso.slice(0,4):iso;
    if(!options)return value;
    const choices=options.trim().split('\n').map(line=>line.trim().match(/^(\([A-Z]\))\s+([\d/-]+)$/));
    if(!choices.every(Boolean))return;
    const match=choices.filter(c=>c[2]===value);
    if(match.length===1)return match[0][1];
  }
  function inspect(prompt){
    const split=prompt.indexOf('\n');
    if(split<0 || split>160)return;
    const query=prompt.slice(0,split).replace(/[?:.]$/,'');
    const source=prompt.slice(split+1);
    const lines=source.split('\n');
    if(/^(?:please )?(?:count (?:the )?(?:words|lines|characters)|how many (?:words|lines|characters)(?: are there)?)(?: in (?:this|the following)(?: script| text| document)?)?$/i.test(query))
      return lines.length+' lines · '+(source.match(/\S+/g)||[]).length+' words · '+Array.from(source).length+' characters';
    const find=query.match(/^(?:find|show)(?: lines (?:with|containing))? ["“]([^"”]+)["”](?: in this (?:script|text))?$/i);
    if(!find)return;
    const hits=[];
    for(const [i,line] of lines.entries()){
      const index=line.indexOf(find[1]);
      if(index>=0)hits.push('Line '+(i+1)+' · '+line.slice(Math.max(0,index-40),index+find[1].length+60));
    }
    return [hits.length+' matching '+(hits.length===1?'line':'lines')+(hits.length>12?' (first 12 shown)':''),...hits.slice(0,12)].join('\n');
  }
  function answer(prompt){
    const inspection=inspect(prompt);
    if(inspection)return inspection;
    if(prompt.length>4000)return;
    const text=prompt.trim().replace(/^(?:please|(?:could|can|would) you)\s+/i,'');
    const sort=text.match(/^(?:alphabeti[sz]e|sort(?: (?:the |these )?(?:following )?(?:words|names|items|list))? (?:alphabetically|in alphabetical order|a to z))\s*:\s*(?:list\s*:\s*)?(.+)$/is);
    if(sort){
      const separator=/[,\n]/.test(sort[1])?', ':' ';
      const items=sort[1].split(separator===' '?/\s+/:/[,\n]/).map(s=>s.trim()).filter(Boolean);
      if(items.length>1 && items.every(s=>/^[\p{L}\p{N}][\p{L}\p{N}\s.&'’-]*$/u.test(s)))
        return items.sort(new Intl.Collator('en',{sensitivity:'base'}).compare).join(separator);
    }
    if(/^(?:\d{4}[-/]\d\d?[-/]\d\d?|\d\d?[-/]\d\d?[-/]\d{4})$/.test(text))return;
    return calendar(text) ?? expression(text);
  }
  return {answer};
})();
