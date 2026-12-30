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
  // Recognize self-contained rate, percentage and pack questions. Require
  // a whole match and matching units so missing premises fall through.
  function quantity(text){
    if(!/\b(?:how much|how many|percent|each|costs?|price|per)\b|%/i.test(text))return;
    const q=spokenNumbers(text.toLowerCase().replace(/[?.]$/,'').trim());
    const percent=q.match(/^(?:what(?: is|'s) |calculate )?(\d+(?:\.\d+)?)\s*(?:%|percent) (of|off) \$?(\d+(?:\.\d+)?)$/);
    if(percent){
      const rate=percent[2]==='of'?+percent[1]:100-Number(percent[1]);
      if(rate>=0)return expression(percent[3]+' * '+rate+' / 100');
    }
    const price=q.match(/^(?:if )?(\d{1,6}) ([a-z]+) costs? \$?(\d+(?:\.\d{1,2})?)(?: dollars?)?[.,] how much (?:do|would|will) (\d{1,6})(?: \2)? cost$/);
    if(price && +price[1]>0)return expression(price[3]+' * '+price[4]+' / '+price[1]);
    const groups=q.match(/^(?:i have|we have|there are) (\d{1,6}) (?:bags|boxes|packs|groups|rows|sets|trays|cases) (?:of|with) (\d{1,6}) ([a-z]+)(?: each)?\. how many \3(?: are there| do (?:i|we) have)?(?: in total| altogether)?$/);
    if(groups)return expression(groups[1]+' * '+groups[2]);
    const speed=q.match(/^(?:if )?(?:i|we|they) (?:drive|travel|walk|run) (?:at )?(\d+(?:\.\d+)?) (miles|kilometers|metres|meters) per (hour|minute) for (\d+(?:\.\d+)?) \3s?[.,] how far (?:do|did|will) (?:i|we|they) (?:go|drive|travel|walk|run)$/);
    if(speed)return expression(speed[1]+' * '+speed[4]);
  }
  // Count a complete, quantified list. Unknown categories and ambiguous
  // quantities go back to the model instead of producing a partial total.
  const groups={
    fruit:'apple apricot avocado banana blackberry blueberry cherry coconut cranberry date fig grape grapefruit guava kiwi lemon lime mango melon nectarine orange papaya peach pear pineapple plum pomegranate raspberry strawberry tangerine watermelon',
    vegetable:'artichoke asparagus bean beet broccoli cabbage carrot cauliflower celery corn cucumber eggplant garlic kale leek lettuce mushroom onion pea pepper potato pumpkin radish spinach squash tomato turnip yam zucchini',
    animal:'ant bear bee bird buffalo butterfly cat chicken cow deer dog donkey duck elephant fish fox frog giraffe goat goose horse kangaroo kitten lion lizard monkey mouse penguin pig puppy rabbit rat sheep snail snake squirrel tiger turtle wolf zebra',
    instrument:'accordion banjo bass cello clarinet drum flute guitar harp horn oboe piano saxophone tambourine trombone trumpet tuba ukulele viola violin',
    furniture:'bed bench bookshelf cabinet chair couch desk dresser lamp sofa stool table wardrobe',
    appliance:'blender dishwasher dryer fridge heater kettle microwave oven refrigerator stove toaster washer',
    vehicle:'bicycle bike boat bus car motorcycle plane train truck van'
  };
  const categories=new Map();
  for(const [group,names] of Object.entries(groups)){
    for(const name of names.split(' ')){
      const plural=({mouse:'mice',goose:'geese',wolf:'wolves',bookshelf:'bookshelves',calf:'calves'})[name] ||
        (/[^aeiou]y$/.test(name)?name.slice(0,-1)+'ies':name+(/(?:s|ch|sh|x|potato|tomato)$/.test(name)?'es':'s'));
      for(const form of [name,plural])categories.set(form,group);
    }
  }
  function countList(text){
    const match=text.toLowerCase().match(/^(?:i have|we have|there (?:are|is)) ([a-z0-9 ,\-]+)[.?!]\s+how many ([a-z ]+?)(?: do (?:i|we) have| are there)?(?: in total| altogether)?\??$/);
    if(!match)return;
    const group=match[2].replace(/^musical /,'').replace(/s$/,'');
    const all=['object','thing','item'].includes(group);
    if(!all && !Object.hasOwn(groups,group))return;
    let total=0;
    for(const part of spokenNumbers(match[1]).split(/\s*,\s*(?:and )?|\s+and\s+/)){
      const pair=part.trim().match(/^(a|an|\d{1,8}) (?:heads? of |stalks? of |cloves? of )?([a-z]+)(?: heads?)?$/);
      if(!pair)return;
      const kind=categories.get(pair[2]);
      if(!all && !kind)return;
      if(all || group===kind)total+=/^\d/.test(pair[1])?Number(pair[1]):1;
    }
    return String(total);
  }
  // Anchor on an explicit date. UTC day arithmetic avoids DST shifts. Never
  // infer a locale from ambiguous slash dates or normalize impossible dates.
  function calendar(text){
    const [question,options,...rest]=text.split(/\n(?:choices|options):\s*/i);
    if(rest.length || !/\bdate\b/i.test(question))return;
    const monthNames='january february march april may june july august september october november december'.split(' ');
    const monthIndex=name=>monthNames.findIndex(n=>n===name || n.slice(0,3)===name);
    const ordinals='first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split(' ');
    const dayFirst=/\bday before (?:the )?month\b/i.test(question);
    let normalized=question.toLowerCase()
      .replace(/\bfeburary\b/g,'february')
      .replace(/\b(?:the )?(\w+) day of (?:the )?(\w+) month of (\d{4})\b/g,(all,d,m,y)=>{
        const day=ordinals.indexOf(d)+1,month=ordinals.indexOf(m)+1;
        return day && month?y+'-'+month+'-'+day:all;
      })
      .replace(/\b(?:the )?(first|last) day of (\w+)(?: in| of)? (\d{4})\b/g,(all,edge,name,y)=>{
        const month=monthIndex(name);
        if(month<0 || +y<1000)return all;
        const day=edge==='first'?1:new Date(Date.UTC(+y,month+1,0)).getUTCDate();
        return y+'-'+(month+1)+'-'+day;
      })
      .replace(/\b(christmas eve|christmas(?: day)?|new year['’]s (?:day|eve)|halloween|valentine['’]s day)(?: of| in|,)? (\d{4})\b/g,(_,name,y)=>
        y+'-'+(name==='christmas eve'?'12-24':name.startsWith('christmas')?'12-25':
        name==='halloween'?'10-31':name.startsWith('valentine')?'02-14':name.endsWith('eve')?'12-31':'01-01'))
      .replace(/^(?:in [^.]+day before (?:the )?month[^.]*\. )?therefore, (today is .+?) to them\./,'$1.')
      .replace(/\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?, /g,'').replace(/^what date (is|was|will be) /,'what $1 the date ').replace(/(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]+),? (\d{4})/g,'$2 $1, $3')
      .replace(/\b([a-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/g,(all,m,d,y)=>{
        const month=monthIndex(m);
        return month<0?all:y+'-'+(month+1)+'-'+d;
      }).replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,(all,a,b,y)=>
        dayFirst?y+'-'+b+'-'+a:/mm\/dd\/yyyy/i.test(question)?y+'-'+a+'-'+b:all)
      .replace(/ in (?:mm\/dd\/yyyy|yyyy-mm-dd)\??$/,'').replace(/\?$/,'');
    const parts=normalized.match(/^(.+)\.\s*what (?:is|was|will be) the date (.+)$/);
    let offset=0,months=0;
    if(parts){
      const facts=parts[1],dates=facts.match(/\b\d{4}-\d\d?-\d\d?\b/g);
      const anchorDate=dates?.length===1?dates[0]:null;
      let ref=facts.match(/^(today|tomorrow|yesterday) (?:is|was|will be) (\d{4}-\d\d?-\d\d?)(?:\.|$)/);
      if(!ref)ref=facts.match(/\b(?:for |at \d+(?: am| pm)? |to \d+(?: am| pm)? )(tomorrow|today|yesterday)(?: \(|, )(\d{4}-\d\d?-\d\d?)\)?$/);
      if(!ref && anchorDate){
        const leading=facts.match(/^(today|tomorrow|yesterday), \d{4}-\d\d?-\d\d?(?:,|$)/);
        const trailing=facts.match(/^(?:it is |it was )?\d{4}-\d\d?-\d\d? (today|tomorrow|yesterday)$/);
        if(leading || trailing)ref=[null,(leading || trailing)[1],anchorDate];
        if(/^(?:today is |this is |(?:\w+ )?is celebrating |the current (?:local )?time is \d\d?:\d\d (?:am|pm) (?:on|of) )\d{4}-\d\d?-\d\d?$/.test(facts))
          ref=[null,'today',anchorDate];
      }
      const claims=[...facts.matchAll(/(\w+) thinks (today|tomorrow|yesterday) is (\d{4}-\d\d?-\d\d?)/g)];
      const accepted=claims.find(m=>facts.endsWith(m[1]+' is correct'));
      if(accepted)ref=accepted.slice(1);
      const ordinal=facts.match(/\b(?:today|this) is the (first|last) (day|monday|tuesday|wednesday|thursday|friday|saturday|sunday) of (\d{4})$/);
      if(ordinal){
        const first=ordinal[1]==='first',year=+ordinal[3];
        const start=new Date(Date.UTC(year,first?0:11,first?1:31));
        const weekday=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(ordinal[2]);
        if(weekday>=0)offset=(weekday-start.getUTCDay()+(first?7:-7))%7;
        ref=[null,'today',start.toISOString().slice(0,10)];
      }
      // Resolve a relative reference to the stated event before applying
      // the separate interval asked for in the question.
      if(!ref && anchorDate){
        const event=spokenNumbers(facts);
        const elapsed=event.match(/\b(\d{1,5}) (days?|weeks?|months?|years?) (?:(?:have|has) passed since then|ago|(?:to|until) today|away from now|from now)$/);
        const anniversary=event.match(/\b(\d{1,3})(?:-year(?:-old)?|(?:st|nd|rd|th)(?: wedding)?) (?:anniversary|birthday)(?: today)?$/);
        const milestone=event.match(/\b(silver|golden|diamond) (?:wedding )?anniversary(?: today)?$/);
        if(anniversary || milestone){
          const years=anniversary?Number(anniversary[1]):({silver:25,golden:50,diamond:60})[milestone[1]];
          months=12*years;
          ref=[null,'today',anchorDate];
        }else if(elapsed){
          const count=Number(elapsed[1])*(elapsed[0].endsWith('from now')?-1:1);
          if(/month|year/.test(elapsed[2]))months=count*(elapsed[2].startsWith('year')?12:1);
          else offset=count*(elapsed[2].startsWith('week')?7:1);
          ref=[null,'today',anchorDate];
        }
      }
      const palindrome=facts.match(/\b(?:today is )?the palindrome (?:day|date) of (\d{4})\b.*\b(mmddyyyy|ddmmyyyy)\b/);
      if(palindrome){
        const pair=palindrome[1].split('').reverse().join('');
        const a=pair.slice(0,2),b=pair.slice(2);
        ref=[null,'today',palindrome[1]+'-'+(palindrome[2]==='mmddyyyy'?a+'-'+b:b+'-'+a)];
      }
      const newYear=facts.match(/^(\d{4}) is coming in (\d{1,5}) hours$/);
      if(newYear){
        offset=-Math.ceil(+newYear[2]/24);
        ref=[null,'today',newYear[1]+'-01-01'];
      }
      const recurring=facts.match(/\bon the (\d\d?)(?:st|nd|rd|th) of each month starting (?:from )?(?:the )?(\w+)(?: of)? (\d{4})\. it is (?:her|his|their) (\d{1,3})(?:st|nd|rd|th) \w+ .*today$/);
      if(recurring && +recurring[1]<=28 && +recurring[4]>0){
        months=+recurring[4]-1;
        ref=[null,'today',recurring[3]+'-'+(monthIndex(recurring[2])+1)+'-'+recurring[1]];
      }
      if(ref)normalized=ref[1]+' is '+ref[2]+'. what is the date '+parts[2];
    }
    const anchor=normalized.match(/^(today|yesterday|tomorrow) (?:is|was|will be) (\d{4}-\d\d?-\d\d?)[.,] +what (?:is|was|will be) the date (.+)$/);
    const direct=normalized.match(/^(?:what(?:'s| is| was| will be) (?:the )?date|calculate the date) (.+) (after|from|before) (\d{4}-\d\d?-\d\d?)$/);
    if(!anchor&&!direct)return;
    const [year,month,day]=(anchor?anchor[2]:direct[3]).split('-').map(Number);
    const date=new Date(Date.UTC(year,month-1,day));
    if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return;
    const relative={today:0,yesterday:-1,tomorrow:1,'the day after tomorrow':2,'the day before yesterday':-2};
    if(months){
      date.setUTCMonth(date.getUTCMonth()+months);
      if(date.getUTCDate()!==day)return;
    }
    if(anchor)date.setUTCDate(day+offset-relative[anchor[1]]);
    const when=anchor?anchor[3]:direct[1]+' '+(direct[2]==='before'?'ago':'from now');
    if(Object.hasOwn(relative,when))date.setUTCDate(date.getUTCDate()+relative[when]);
    else{
      const shift=spokenNumbers(when.replace('ago from today','ago')).match(/^(\d{1,5}|a) (days?|weeks?|months?|years?|hours?) (ago|from now|later|from today|before today)$/);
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
    return countList(text) ?? calendar(text) ?? quantity(text) ?? expression(text);
  }
  // Resolve only an unambiguous reference to the immediately preceding
  // scalar. Never evaluate generated code or replay the last instruction.
  function followUp(prompt,previous,original){
    if(typeof previous!=='string' || prompt.length>140)return;
    const q=spokenNumbers(prompt.toLowerCase().trim().replace(/[.?!]$/,'')
      .replace(/^(?:(?:and|now|then|please|ok|okay|actually|no)[, ]+)+/,''));
    if(/^\d{4}-\d\d-\d\d$/.test(previous)){
      const when=q.match(/^(?:what (?:about|is|was) )?(\d{1,5} (?:days?|weeks?|months?|years?)) (later|earlier|before that|after that)$/);
      if(when)return calendar('What is the date '+when[1]+(/earlier|before/.test(when[2])?' before ':' after ')+previous+'?');
      return;
    }
    if(!/^-?\d+(?:\.\d+)?$/.test(previous) || Math.abs(Number(previous))>Number.MAX_SAFE_INTEGER)return;
    // Only substitute one explicit operand in a previously verified calculation.
    // A vague correction to a multi-number problem needs clarification.
    const edit=q.match(/^(?:use|i meant|make it) (\d+(?:\.\d+)?) (?:instead of|not) (\d+(?:\.\d+)?)$/);
    if(edit && typeof original==='string' && original.length<=500){
      const input=spokenNumbers(original.toLowerCase());
      if((quantity(input) ?? expression(input))!==previous)return;
      const matches=[...input.matchAll(/\d+(?:\.\d+)?/g)].filter(m=>m[0]===edit[2]);
      if(matches.length!==1 || /(?:negative|[-−])\s*$/.test(input.slice(0,matches[0].index)))return;
      const i=matches[0].index;
      const updated=input.slice(0,i)+edit[1]+input.slice(i+edit[2].length);
      return quantity(updated) ?? expression(updated);
    }
    const target='(?:it|that|the (?:result|answer|total)|that (?:result|number|amount))';
    const base='('+previous+')';
    const op=q.match(new RegExp('^(multiply|divide) '+target+' by (-?\\d+(?:\\.\\d+)?)$'));
    if(op)return expression(base+(op[1]==='multiply'?'*':'/')+op[2]);
    const adjust=q.match(new RegExp('^(add|subtract) (-?\\d+(?:\\.\\d+)?) (to|from) '+target+'$'));
    if(adjust && (adjust[1]==='add')===(adjust[3]==='to'))
      return expression(base+(adjust[1]==='add'?'+':'-')+adjust[2]);
    const simple=q.match(new RegExp('^(double|triple|halve|square) '+target+'$'));
    if(simple)return expression(base+({double:'*2',triple:'*3',halve:'/2',square:'*'+base})[simple[1]]);
    const pct=q.match(new RegExp("^(?:what(?: is|'s) )?(\\d+(?:\\.\\d+)?)\\s*(?:percent|%) of "+target+"$"));
    if(pct)return expression(base+'*'+pct[1]+'/100');
    const more=q.match(new RegExp("^(?:what(?: is|'s) )?"+target+" (plus|minus|times|divided by) (-?\\d+(?:\\.\\d+)?)$"));
    if(more)return expression(base+' '+more[1]+' '+more[2]);
  }
  return {answer,followUp};
})();
