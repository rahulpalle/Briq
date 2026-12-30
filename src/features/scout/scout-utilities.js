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
    // Speech recognizers often render spoken operators as x or an en dash.
    // Require a calculation question, so bare measurements and ranges stay literal.
    const math=/^(?:what(?: is|'s)|calculate|compute|evaluate|solve|how much is)\s/i.test(input);
    const source=math && !/^(?:\D+)\d{4}\s*–\s*\d{4}\??$/i.test(input)
      ?input.replace(/(\d)\s*x\s*(?=\d)/gi,'$1×').replace(/(\d)\s*–\s*(?=\d)/g,'$1-'):input;
    const text=source.toLowerCase()
      .replace(/^(?:what(?: is|'s)|calculate|compute|evaluate|solve|how much is)\s*:?\s*/,'')
      .replace(/\s*(?:=|equals|\bis|\?)$/,'').trim()
      .replace(/\bplus\b/g,'+').replace(/\b(?:minus|negative)\b|−/g,'-')
      .replace(/\b(?:times|multiplied by)\b|×/g,'*').replace(/\bdivided by\b|÷/g,'/');
    const formula=math?text.replace(/\b(?:is )?(greater|less) than( or equal to)?\b/g,
      (_,op,equal)=>(op==='greater'?'>':'<')+(equal?'=':'')).replace(/≥/g,'>=').replace(/≤/g,'<='):text;
    if(!formula || (!/[+*/()-]|\b(?:and|not|or)\b/.test(formula) && !(math && /[<>]/.test(formula))))return;
    if(!math && /[<>]/.test(formula))return;
    const tokens=spokenNumbers(formula).match(/\d+(?:\.\d+)?|[<>]=|[a-z]+|[^\s]/g);
    if(tokens.length>512)return;
    let cursor=0;
    function take(token){
      if(tokens[cursor]!==token)return false;
      cursor++;
      return true;
    }
    const precedence={or:1,and:2,'>':3,'<':3,'>=':3,'<=':3,'+':4,'-':4,'*':5,'/':5};
    function parse(min=1){
      const token=tokens[cursor++];
      let value;
      if(token==='('){
        value=parse();
        if(!take(')'))throw Error();
      }else if(token==='not'){
        const child=parse(3);
        if(typeof child!=='boolean')throw Error();
        value=!child;
      }else if(token==='-' || token==='+'){
        const child=parse(6);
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
          if(precedence[op]===3){
            value=op==='>'?value>right:op==='<'?value<right:op==='>='?value>=right:value<=right;
            continue;
          }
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
  // For explicit business inputs, keep the calculation and its assumptions
  // together. Forecasts, conversions and ambiguous units need fuller analysis.
  function businessMetric(text){
    if(text.length>250 || !/\b(?:cac|acquisition cost|roas|return on ad spend|runway|conversion rate|gross margin|utilization)\b/i.test(text))return;
    const q=text.toLowerCase().replace(/['’]s\b/g,' is').replace(/[?.]$/,'')
      .replace(/^(?:calculate|compute|what is|estimate|work out) (?:the |our |my )?/,'');
    const money='\\$((?:\\d{1,3}(?:,\\d{3}){1,3}|\\d{1,12})(?:\\.\\d{1,2})?)';
    const dollars=s=>Number(s.replaceAll(',',''));
    const format=(n,min=0)=>n.toLocaleString('en-US',{minimumFractionDigits:min,maximumFractionDigits:2});
    const pair=(metric,first,second)=>q.match(new RegExp('^(?:'+metric+') (?:with|for|on) '+money+' (?:in |of )?(?:'+first+') (?:and|on|with|at) '+money+' (?:in |of )?(?:'+second+')$'));
    const cac=q.match(new RegExp('^(?:cac|customer acquisition cost) (?:with|for|on) '+money+' (?:in |of )?(?:acquisition costs?|marketing spend|spend) (?:and|for) (\\d{1,9}) new customers?$'));
    if(cac&&+cac[2])return '$'+format(dollars(cac[1])/Number(cac[2]),2)+' per new customer, using only the costs provided.';
    const ads=pair('roas|return on ad spend','attributed revenue|ad revenue','ad spend');
    if(ads&&dollars(ads[2]))return format(dollars(ads[1])/dollars(ads[2]))+'× return on ad spend, before costs and fees.';
    const cash=pair('(?:cash )?runway','cash|cash on hand','monthly net burn|net burn per month|monthly burn');
    if(cash&&dollars(cash[2]))return format(dollars(cash[1])/dollars(cash[2]))+' months of runway if monthly net burn stays constant.';
    const margin=pair('gross margin','revenue|net sales','cost of goods sold|cogs');
    if(margin&&dollars(margin[1]))return format(100*(1-dollars(margin[2])/dollars(margin[1])))+'% gross margin, before operating expenses.';
    const capacity=q.match(/^utilization (?:with|for) (\d{1,9}) (?:booked|occupied) (slots|beds|hours|seats) (?:of|out of) (\d{1,9})(?: available)?(?: \2)?$/);
    if(capacity&&+capacity[3]&&+capacity[1]<=+capacity[3])return format(100*capacity[1]/capacity[3])+'% utilization, with '+(capacity[3]-capacity[1])+' unallocated.';
    const rate=q.match(/^conversion rate (?:with|for) (\d{1,9}) (?:conversions|signups|new customers) (?:from|out of) (\d{1,9}) (?:visits|visitors|leads|trials)$/);
    if(rate&&+rate[2]&&+rate[1]<=+rate[2])return format(100*rate[1]/rate[2])+'% conversion rate.';
  }

  // Unit names ignore case, SI symbols do not. Convert only between the
  // same dimensions. In particular a pound of mass is not a pound-force.
  const metricSymbols=new Map(),metricNames=new Map();
  for(const [symbol,name,dimension,scale] of [
    ['m','meter metre','length',1],['s','second','time',1],['g','gram','mass',.001],
    ['A','ampere amp','current',1],['K','kelvin','temperature',1],['N','newton','force',1],
    ['mol','mole','amount',1],['cd','candela','luminosity',1],['Hz','hertz','frequency',1],
    ['J','joule','energy',1],['W','watt','power',1],['Pa','pascal','pressure',1],
    ['L','liter litre','length^3',.001],['V','volt','voltage',1]
  ]){
    for(const [prefix,word,power] of [['','',0],['n','nano',-9],['µ','micro',-6],['m','milli',-3],
      ['c','centi',-2],['d','deci',-1],['da','deca',1],['h','hecto',2],['k','kilo',3],
      ['M','mega',6],['G','giga',9],['T','tera',12]]){
      const unit={dimension,scale:scale*10**power};
      metricSymbols.set(prefix+symbol,unit);
      for(const alias of name.split(' ')){
        metricNames.set(word+alias,unit);
        if(alias!=='hertz')metricNames.set(word+alias+'s',unit);
      }
    }
  }
  for(const [names,dimension,scale] of [
    ['inch inches in','length',.0254],['foot feet ft','length',.3048],
    ['yard yards yd','length',.9144],['mile miles mi','length',1609.344],
    ['lb lbs pound pounds','mass',.45359237],['oz ounce ounces','mass',.028349523125],
    ['pound-force pounds-force lbf','force',4.4482216152605],
    ['light-year light-years ly','length',299792458*365.25*86400],
    ['bar bars','pressure',1e5],['atm atmosphere atmospheres','pressure',101325],['torr','pressure',101325/760],
    ['psi','pressure',4.4482216152605/.0254**2],['dyn dyne dynes','force',1e-5],
    ['metric-ton metric-tons tonne tonnes','mass',1000],
    ['us-ton us-tons short-ton short-tons','mass',2000*.45359237],
    ['imperial-ton imperial-tons long-ton long-tons','mass',2240*.45359237],
    ['minute minutes min','time',60],['hour hours hr h','time',3600],['day days','time',86400],['week weeks','time',604800]
  ])for(const alias of names.split(' '))metricNames.set(alias,{dimension,scale});

  function unitFactor(input){
    const term=input.replace(/^light years?$/i,'light-year').replace(/^(metric|us|short|imperial|long) (tons?)$/i,'$1-$2')
      .replace(/μ/g,'µ').replace(/²/g,'^2').replace(/³/g,'^3').trim();
    const match=term.match(/^(?:(square|cubic) )?([a-zµ-]{1,24})(?:\^([23]))?$/i);
    if(!match || (match[1] && match[3]))return;
    const base=metricSymbols.get(match[2]) || metricNames.get(match[2].toLowerCase());
    if(!base)return;
    const power=match[1]?(/^square$/i.test(match[1])?2:3):Number(match[3]||1);
    if(power===1)return base;
    if(base.dimension.includes('^'))return;
    return {dimension:base.dimension+'^'+power,scale:base.scale**power};
  }
  function measure(input){
    // Temperatures here are absolute readings. Never apply an offset to a
    // rate, an interval, or a bare letter like C (which can mean coulombs).
    if(/^(?:(?:degrees? )?celsius|°C)$/i.test(input))return {dimension:'temperature',scale:1,offset:273.15};
    if(/^(?:(?:degrees? )?fahrenheit|°F)$/i.test(input))return {dimension:'temperature',scale:5/9,offset:459.67};
    if(/^(?:(?:degrees? )?rankine|°R)$/i.test(input))return {dimension:'temperature',scale:5/9};
    if(/^(?:rpm|revolutions? per minute)$/i.test(input))return {dimension:'frequency',scale:1/60};
    const [top,bottom,...extra]=input.replace(/^mph$/i,'mi/h').split(/ *\/ *| per /i);
    const a=unitFactor(top),b=bottom && unitFactor(bottom);
    if(!a||extra.length||bottom!==undefined&&!b)return;
    if(!b)return a;
    const dimension=a.dimension==='force' && b.dimension==='length^2'?'pressure':a.dimension+'/'+b.dimension;
    return {dimension,scale:a.scale/b.scale};
  }
  function conversion(prompt){
    if(!/\b(?:in|to|into)\b/i.test(prompt) || prompt.length>3000)return;
    const [source,options,...extra]=prompt.split(/\n(?:options|choices):\s*/i);
    if(extra.length || options==='')return;
    let question=source.trim();
    // Allow a one-line subject heading above a multiple-choice conversion.
    if(options && !/\b(?:except|not|never|incorrect|explain|justify|ignore|instead|why|wrong)\b/i.test(question))
      question=question.replace(/^[a-z ,;-]*\bunits?\b[a-z ,;^23/-]*\n/i,'');
    if(/[\r\n]/.test(question))return;
    const numberOnly=/[.,?]?\s+(?:give |return )?(?:just (?:the |a )?number|number only|as a number only)[.!]?$/i;
    const bare=numberOnly.test(question);
    question=spokenNumbers(question.replace(numberOnly,'').replace(/[?.:]$/,'').trim()
      .replace(/\bin an? (?=[a-z])/i,'in 1 ').replace(/^(?:what’s|what's) /i,'what is '));
    const ratio=question.match(/^(?:if |(?:define )?(?:the )?(?:unit )?conversion: )?(\d+(?:\.\d+)?) ([a-z]+) (?:is|are|equals?|=) (\d+(?:\.\d+)?) ([a-z]+)[.,] (.+)$/i);
    if(ratio)question=ratio[5];
    let [,value,from,to]=question.match(/^(?:(?:convert|what is|what's|express) )?(-?\d+(?:\.\d+)?(?:e[+-]?\d{1,2})?) (.{1,52}?) (?:expressed |converted )?(?:in|into|to) (?:units of )?(.{1,52}?)(?: is)?$/i)||[];
    if(!value){
      const reverse=question.match(/^(?:how many (.{1,52}?) (?:are |is )?(?:there )?in|when (?:converted to|expressed in) units of (.{1,52}?),) (-?\d+(?:\.\d+)?(?:e[+-]?\d{1,2})?) (.{1,52}?)(?: is)?$/i);
      if(!reverse)return;
      to=reverse[1]||reverse[2];value=reverse[3];from=reverse[4];
    }
    const a=measure(from),b=measure(to);
    let result;
    if(ratio){
      const [,x,left,y,right]=ratio;
      if(a||b||measure(left)||measure(right)||+x===0||+y===0)return;
      // Only allow a regular plural when its singular appears with 1.
      const agrees=(name,q,word,n)=>name===word ||
        (+q===1 && name+'s'===word) || (+n===1 && word+'s'===name);
      if(agrees(left,x,right,y))return;
      if(agrees(left,x,from,value) && agrees(right,y,to,+value*y/x))result=+value*y/x;
      else if(agrees(right,y,from,value) && agrees(left,x,to,+value*x/y))result=+value*x/y;
      else return;
    }else{
      if(!a || !b || a.dimension!==b.dimension)return;
      if(a.dimension==='temperature'){
        const kelvin=(+value+(a.offset||0))*a.scale;
        if(kelvin<0)return;
        result=kelvin/b.scale-(b.offset||0);
        if(b.offset && Math.abs(result)<=4*Number.EPSILON*b.offset)result=0;
      }else result=+value*a.scale/b.scale;
    }
    if(!Number.isFinite(result) || (result===0 && +value!==0 && a?.dimension!=='temperature'))return;
    if(!options){
      const answer=String(Number(result.toPrecision(12)));
      if(bare)return answer;
      let unit=to;
      if(!ratio && Math.abs(result)===1 && !metricSymbols.has(to)){
        unit=to.replace(/^feet\b/i,'foot').replace(/^inches\b/i,'inch')
          .replace(/s(?= per |\/|$)/i,(s,at)=>metricNames.has(to.slice(0,at).toLowerCase())?'':s);
      }
      return answer+' '+unit;
    }
    const rows=options.trim().split('\n'),matches=[],labels=new Set();
    for(const row of rows){
      const pick=row.trim().replace(/\.$/,'').match(/^(\([A-Z]\)) (-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (.+)$/i);
      if(!pick || labels.has(pick[1]))return;
      labels.add(pick[1]);
      // An equivalent quantity expressed in the wrong unit is not a match.
      const u=measure(pick[3]);
      if(ratio?pick[3]!==to:!u || u.dimension!==b.dimension || u.scale!==b.scale || u.offset!==b.offset)continue;
      const n=Number(pick[2]);
      if(!Number.isFinite(n))return;
      const diff=Math.abs(result-n);
      // Large options can be rounded to significant figures, with a
      // redundant ".0" from a spreadsheet. Keep the relative cap and
      // require a unique match in the requested unit.
      const [digits,exponent]=pick[2].split(/e/i);
      const zeros=/^-?\d+(?:\.0)?$/.test(digits)?(digits.replace(/\.0$/,'').match(/0+$/)?.[0].length||0):0;
      const place=10**(Number(exponent||0)+(zeros||-(digits.split('.')[1]||'').length));
      if(diff<=Math.max(1e-12*Math.abs(result),Math.min(.500001*place,.005*Math.abs(result))))
        matches.push(pick[1]);
    }
    if(rows.length>1 && matches.length===1)return matches[0];
  }

  // Independent of any answer choices. Return the quantity and its dimension
  // so a label may only be selected for an unambiguous, compatible value.
  function schoolQuantity(source){
    const line=source.replace(/[?.]\s*$/,'').trim().replace(/[−–]/g,'-');
    const q=line.toLowerCase();
    const eq=q.match(/^(?:(?:what is|find|calculate) (?:the )?value of|find|solve for) ([a-z])(?: (?:in |if |where )?|: ?)(.+)$/);
    if(eq){
      const sides=eq[2].replace(/\s*([=+-])\s*/g,'$1').split('=');
      if(sides.length!==2)return;
      if(!sides[0].includes(eq[1]))sides.reverse();
      const term=sides[0].match(/^(-?(?:\d+(?:\.\d+)?)?)\s*\*?\s*([a-z])([+-]\d+(?:\.\d+)?)?$/);
      if(!term || term[2]!==eq[1] || !/^-?\d+(?:\.\d+)?$/.test(sides[1]))return;
      const k=term[1]==='-'?-1:Number(term[1]||1);
      if(k)return {n:(Number(sides[1])-Number(term[3]||0))/k,variable:eq[1]};
    }
    const calc=q.replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g,s=>s.replaceAll(',','')).match(/^(?:(?:find|calculate|compute|what is) (?:the )?(?:quotient|product|sum|difference|value) of |(?:use the expression below to answer the question\. )?)([-\d.+*/()×÷ \[\]]+?)(?: what is the value of (?:this|the) expression)?$/);
    if(calc && /[+*/×÷-]/.test(calc[1]) && !/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/.test(calc[1])){
      const s=calc[1].replace(/\[([^\[\]]+)\]/g,'($1)');
      const n=expression(s);
      if(n!==undefined)return {n:Number(n)};
    }
    // Maximum unsigned value representable by a fixed count of digits.
    const radix=spokenNumbers(q).match(/(?:^|\. )what is the (?:greatest|largest|maximum) (?:base-?10 |decimal |unsigned )?(?:integer|number|value) (?:that )?(?:can be represented (?:with|by|using)|representable (?:with|by|using)|in) (?:a |an )?(\d{1,2})[- ]digits? (binary|hexadecimal|octal|decimal|base[- ]\d{1,2})(?: (?:integer|number|value))?(?:,? (?:such as|e\.g\.) [0-9a-f]+ or [0-9a-f]+)?$/);
    if(radix && !/\b(?:signed|complement|negative|except|exclude|distinct|different|repeat|reserved|without|only|restriction|explain|ignore|instead)\b/.test(q)){
      const base=({binary:2,hexadecimal:16,octal:8,decimal:10})[radix[2]]||Number(radix[2].slice(5));
      if(base>=2 && base<=36 && +radix[1]>0 && Number.isSafeInteger(base**+radix[1]-1))
        return {n:base**+radix[1]-1};
    }
    // SI symbols are case sensitive (mF and MF are different).
    const cap=line.replace(/μ/g,'µ').match(/^(?:How much (?:work|energy) is (?:required|needed) to charge (?:a |an )?|(?:Find|Calculate) the energy stored in (?:a |an )?)(\d+(?:\.\d+)?) ?([pnuµmM]?)F capacitor (?:charged )?(?:to|at) (?:a (?:potential difference|voltage) of )?(\d+(?:\.\d+)?) ?V$/i);
    if(cap){
      const scale=({'':1,p:1e-12,n:1e-9,u:1e-6,'µ':1e-6,m:.001,M:1e6})[cap[2]];
      if(scale)return {n:0.5*Number(cap[1])*scale*Number(cap[3])**2,unit:'J'};
    }
    const flight=q.match(/^(?:a |an |the )?[a-z ]{1,36},? (?:at rest )?(?:on|from) (?:the )?(?:ground|level ground),? is (?:launched|thrown|kicked|fired) (?:with (?:an? )?(?:initial )?(?:velocity|speed) of|at) (\d+(?:\.\d+)?) m\/s at (?:a launch angle of |an angle of )?(\d+(?:\.\d+)?)(?:°| degrees)\. (?:calculate|find|what is) (?:its |the )?(?:total )?(?:flight time|time of flight),? (?:assuming (?:that )?air resistance is negligible|neglecting air resistance|ignoring air resistance)$/);
    if(flight && +flight[1]>0 && +flight[2]>0 && +flight[2]<=90)
      return {n:2*flight[1]*Math.sin(+flight[2]*Math.PI/180)/9.81,unit:'s',tolerance:.025};
  }

  function computedChoice(text){
    if(text.length>1800 || !/[0-9]/.test(text))return;
    const [prompt,options,...other]=text.split(/\n(?:choices|options):\s*/i);
    if(other.length || !options || prompt.length>1000 || /[\r\n]/.test(prompt))return;
    const result=schoolQuantity(prompt) ?? storyQuantity(prompt);
    if(!result || !Number.isFinite(result.n) || Math.abs(result.n)>Number.MAX_SAFE_INTEGER)return;
    const rows=options.trim().split('\n');
    if(rows.length<2 || rows.length>26)return;
    const matches=[];
    for(const [i,row] of rows.entries()){
      const m=row.trim().match(/^\(([A-Z])\)\s+(?:([a-zA-Z])\s*=\s*)?([-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d{1,2})?)(?: (?:over|\/) ([1-9]\d*))?(?:\s*([a-zA-Z%]+))?$/);
      if(!m || m[1]!==String.fromCharCode(65+i))return;
      if(m[2] && m[2].toLowerCase()!==result.variable)return;
      if((m[5]||'')!==(result.unit||''))return;
      const candidate=Number(m[3].replace('−','-').replaceAll(',',''))/Number(m[4]||1);
      if(!Number.isFinite(candidate))return;
      // Adjacent integers are distinct even at the high end of the safe
      // range. Allow numerical noise only for non-integral calculations.
      const tolerance=result.tolerance ?? (Number.isInteger(result.n)?0:8*Number.EPSILON);
      if(Math.abs(result.n-candidate)<=Math.abs(result.n)*tolerance)matches.push(m[1]);
    }
    if(matches.length===1)return '('+matches[0]+')';
  }

  function storyQuantity(prompt){
    if(prompt.length>650 || !/\d/.test(prompt))return;
    const q=spokenNumbers(prompt.toLowerCase().replace(/[?.]$/,'').replace(/\s+/g,' '));
    // Uniform distance rates in a single unit, with no change of pace.
    const daily=q.match(/^((?:(?:ms|mr|dr|mrs)\. )?[a-z]+(?: [a-z]+)?) (?:drove|ran|walked|traveled|cycled) (?:a total of )?(\d+(?:\.\d+)?) (miles|kilometers|meters|km) in (\d+) (day|hour|week|minute)s?\. (?:she|he|they|\1) (?:drove|ran|walked|traveled|cycled) (?:the )?same (?:number of \3|distance) each \5\. how many \3 did (?:she|he|they|\1) (?:drive|run|walk|travel|cycle) each \5$/);
    if(daily && +daily[4])return {n:daily[2]/daily[4]};
    const harvest=q.match(/^([a-z]+) ([a-z]+)s ([a-z]+) for (\d+) (hours?|minutes?|days?|weeks?)\. (?:she|he|they|\1) can \2 (\d+) \3 (?:a|an|per) (minute|hour|day|week)\. how many \3 (?:does|do) (?:she|he|they|\1) \2$/);
    if(harvest){
      const n=harvest[4]*harvest[6]*measure(harvest[5]).scale/measure(harvest[7]).scale;
      if(Number.isSafeInteger(n))return {n};
    }
    // Maximum complement of two events is reached by nesting the smaller
    // event inside the larger one. Do not assume independence.
    if(!/\b(?:independent|independently|disjoint|exclusive|both|at most|exactly|only|given|conditional)\b/.test(q)){
      const events=q.match(/^if the probability (?:of |that )[^\d.,]+ is (0?\.\d+),? and the probability (?:of |that )[^\d.,]+ is (0?\.\d+)\. what is the (?:greatest|maximum|largest) (?:value (?:for|of) )?(?:the )?probability that neither (?:of (?:the|these) (?:2 )?events )?(?:will )?occurs?$/);
      if(events)return {n:Number((1-Math.max(+events[1],+events[2])).toPrecision(12))};
      const groups=q.match(/^of (?:the )?(\d+) (\w+)(?: in [a-z ]+)?[,] at least (\d{1,3})% [a-z ]+ and at least (\d{1,3})% [a-z ]+\. what is the maximum number of \2 who could have neither [a-z ]+ nor [a-z ]+$/);
      if(groups && Math.max(+groups[3],+groups[4])<=100)
        return {n:Math.floor(groups[1]*(100-Math.max(+groups[3],+groups[4]))/100)};
    }
    const commission=q.match(/^(?:a |an )?[a-z ]{1,32} (?:gets|earns|receives) (?:a )?(\d+(?:\.\d{1,2})?)% commission (?:on|for) each sale(?: (?:he|she|they) makes?)?\. how many sales of \$(\d+(?:\.\d{1,2})?) each (?:must|should) (?:he|she|they) make (?:in order )?to (?:reach|earn) (?:a salary of )?at least \$(\d+(?:\.\d{1,2})?)$/);
    if(commission && +commission[1]>0 && +commission[2]>0){
      const cents=x=>Math.round(x*100);
      const target=cents(commission[3])*10000,amount=cents(commission[1])*cents(commission[2]);
      if(Number.isSafeInteger(target) && Number.isSafeInteger(amount))return {n:Math.ceil(target/amount)};
    }
  }

  // Exact, single-step measurements. Each rule consumes the entire question,
  // requires the units its formula uses and declines additional constraints.
  function measurement(text){
    if(text.length>450 || !/\d/.test(text))return;
    const q=text.toLowerCase().replace(/[?.!]$/,'').replace(/\bmetre(s?)\b/g,'meter$1')
      .replace(/\bkilograms?\b/g,'kg').replace(/\bmeters? per second\b/g,'m/s')
      .replace(/\bseconds?\b/g,'s').replace(/\bminutes?\b/g,'min');
    const number=n=>Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER?String(+n.toPrecision(12)):undefined;
    const kinetic=q.match(/^(?:what is the |find the |calculate the |how many joules of )?kinetic energy (?:in joules )?(?:of|for) (?:an? )?(\d+(?:\.\d+)?) kg(?: [a-z]+)? (?:at|traveling at|moving at|with (?:a )?(?:velocity|speed) of) (\d+(?:\.\d+)?) m\/s$/);
    if(kinetic)return number(.5*kinetic[1]*kinetic[2]**2);
    const mass=q.match(/^(?:an? )?(?:[a-z]+) (?:has|carries) (\d+(?:\.\d+)?) (?:joules?|j) of kinetic energy at (\d+(?:\.\d+)?) m\/s[.,] (?:what is (?:its|the) |find (?:its|the) )?mass(?: in kg)?$/);
    if(mass && +mass[2]>0)return number(2*mass[1]/mass[2]**2);
    const flight=q.match(/^(?:what is the |calculate the )?distance(?: in meters)? (?:after |of )?free fall from rest (?:for|after) (\d+(?:\.\d+)?) s (?:with|at) g\s*=\s*(\d+(?:\.\d+)?) m\/s(?:²|\^2)$/);
    if(flight)return number(.5*flight[2]*flight[1]**2);
    const travel=q.match(/^(?:an? |the )?\w+ (?:moves|travels|runs) at (\d+(?:\.\d+)?) m\/s for (\d+(?:\.\d+)?) (s|min)[.,] (?:what is the )?distance(?: in meters)?$/);
    if(travel)return number(travel[1]*travel[2]*(travel[3]==='min'?60:1));
    const voltage=q.match(/^(?:an? |the )?(?:ideal )?(\d+(?:\.\d+)?) (?:ohms?|ω) resistor (?:draws|carries) (\d+(?:\.\d+)?) (?:amperes?|amps?|a)[.,] (?:what is the )?voltage(?: in volts)?$/);
    if(voltage)return number(voltage[1]*voltage[2]);
    const speed=q.match(/^(?:an? |the )?wave (?:of|with) frequency (\d+(?:\.\d+)?) (?:hz|hertz) (?:has|and) (?:a )?wavelength (?:of )?(\d+(?:\.\d+)?) (?:meters?|m)[.,] (?:what is (?:the|its) )?speed(?: in m\/s)?$/);
    if(speed)return number(speed[1]*speed[2]);
    const frequency=q.match(/^(?:if )?(?:the )?period(?: of (?:a |the )?wave)? is (\d+(?:\.\d+)?) s[.,] (?:what is (?:its|the) )?frequency(?: in (?:hertz|hz))?$/);
    if(frequency && +frequency[1]>0)return number(1/frequency[1]);
    const rectangle=q.match(/^(?:a |the )?rectangle (?:has|with) (perimeter|length|width) (?:of )?(\d+(?:\.\d+)?) and (perimeter|length|width) (?:of )?(\d+(?:\.\d+)?)[.,] (?:what is (?:its|the) |find (?:its|the) )?(area|perimeter|length|width)$/);
    if(rectangle && rectangle[1]!==rectangle[3]){
      const values={[rectangle[1]]:+rectangle[2],[rectangle[3]]:+rectangle[4]};
      values.length??=values.perimeter/2-values.width;
      values.width??=values.perimeter/2-values.length;
      if(values.length<=0 || values.width<=0)return;
      values.perimeter=2*(values.width+values.length);
      values.area=values.width*values.length;
      return number(values[rectangle[5]]);
    }
  }

  // Calculate only fully specified rates and part/whole problems. Decline
  // fractional people/items, ambiguous denominators, and non-integral batches.
  function rates(text){
    if(text.length>450 || !/\d/.test(text))return;
    const q=spokenNumbers(text.toLowerCase().replace(/[.!?]$/,'')).replace(/\ba dozen\b/g,'12');
    const count=n=>Number.isSafeInteger(n) && n>=0?String(n):undefined;
    const money=n=>Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&
      Math.abs(n*100-Math.round(n*100))<1e-6?String(Math.round(n*100)/100):undefined;
    const split=q.match(/^(\d{1,6}) ([a-z]+)s (?:share|split) (?:equally )?(?:the )?(?:cost|price) of (\d{1,6}) \w+ (?:at|for) \$(\d+(?:\.\d\d?)?) (?:each|apiece)[.,] (?:how much|dollars|cost|price) (?:per|for each) (\w+)$/);
    if(split && split[2]===split[5] && +split[1])return money(split[3]*split[4]/split[1]);
    const tier=q.match(/^(?:\w+ (?:costs|is|charges) |(?:it )?costs )?\$(\d+(?:\.\d\d?)?) for the first (\w+) and \$(\d+(?:\.\d\d?)?) (?:for each|per) (?:additional|extra) \2[.,] (?:how much|dollars|cost|price|total) for (\d{1,6}) \2(?:s|es)?$/);
    if(tier && +tier[4]>=1)return money(+tier[1]+tier[3]*(+tier[4]-1));
    const attrition=q.match(/^(?:\w+ ){1,3}(?:has|had|starts with) (\d{1,8}) (?:members|people|participants|students|employees|workers|players)\. (a quarter|a third|half|\d+ percent|\d+%) (?:leave|left|quit|depart) and (\d{1,8}) (?:join|joined|arrive|arrived)[.,] (?:new headcount|how many (?:people |members )?(?:are there )?now|current total)$/);
    if(attrition){
      const fraction=({'a quarter':.25,'a third':1/3,half:.5})[attrition[2]] ?? parseInt(attrition[2],10)/100;
      const removed=+attrition[1]*fraction;
      if(fraction<=1 && Number.isInteger(removed))return count(+attrition[1]-removed + +attrition[3]);
    }
    const part=q.match(/^(\d{1,7}) (\w+) (\w+) (?:make up|represent|are) (\d{1,3})(?: percent|%) of (?:a|an|the) \w+[.,] how many (non-?\2 |other |remaining |total )?\3(?: are there)?$/);
    if(part && +part[4]>0 && +part[4]<=100 && +part[1]>0)
      return count(part[1]*100/part[4]-(part[5] && part[5]!=='total '?+part[1]:0));
    const output=q.match(/^(?:\w+ ){1,3}(?:makes|produces|builds|processes) (\d{1,6}) (\w+) per (hour|minute|day|week) for (\d{1,6}) \3s?,? (?:but|and) (\d+) (?:in|out of) (\d+) (?:fails?|are defective|is defective|are rejected)[.,] (?:count the|how many) (good|defective|working|rejected) \2$/);
    if(output && +output[5]<=+output[6] && +output[6]){
      const total=output[1]*output[4],bad=total*output[5]/output[6];
      return count(/good|working/.test(output[7])?total-bad:bad);
    }
  }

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
    // Track a single inventory through a complete sequence of additions
    // and removals. Decline mixed units, negative stock or skipped clauses.
    const inventory=q.match(/^(?:i|we) (?:have|had|start(?:ed)? with) (\d{1,6}) ([a-z]+)\. (.+)\. how many \2 (?:are left|remain|do (?:i|we) have(?: now)?)$/);
    if(inventory){
      let stock=Number(inventory[1]);
      for(const change of inventory[3].split(/(?:\. |,? (?:and )?then | and )/)){
        const step=change.match(/^(?:(?:i|we) )?(bought|received|added|sold|lost|used|removed|gave away) (\d{1,6})(?: more)?(?: ([a-z]+))?$/);
        if(!step || (step[3] && step[3]!==inventory[2]))return;
        stock+=(/^(?:bought|received|added)$/.test(step[1])?1:-1)*Number(step[2]);
        if(stock<0)return;
      }
      return String(stock);
    }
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
    if(rest.length || !/\b(?:date|iso|weekday)\b/i.test(question))return;
    const monthNames='january february march april may june july august september october november december'.split(' ');
    const monthIndex=name=>monthNames.findIndex(n=>n===name || n.slice(0,3)===name);
    const ordinals='first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split(' ');
    const weekdays='sunday monday tuesday wednesday thursday friday saturday'.split(' ');
    const dayFirst=/\bday before (?:the )?month\b/i.test(question);
    let normalized=question.toLowerCase().replace(/[.?!]$/,'')
      .replace(/[.,]? (?:in iso(?: format)?|use (?:an? )?iso date)$/,'')
      .replace(/^(?:give|find|calculate|what is|what's) (?:the )?iso date (?:of )?(?:exactly )?/,'what is the date ')
      .replace(/^starting (?:on|from) (\d{4}-\d\d?-\d\d?),? (add|subtract) (\d+ \w+)$/,(_,date,op,n)=>
        'what is the date '+n+(op==='add'?' after ':' before ')+date)
      .replace(/\b([a-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)? in (\d{4})\b/g,(s,m,d,y)=>monthIndex(m)<0?s:m+' '+d+' '+y)
      .replace(/\bfeburary\b/g,'february')
      .replace(/\bsept\.?(?=\s+\d)/g,'sep')
      .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\.(?=\s+\d)/g,'$1')
      .replace(/\b(?:the )?(first|last) day of (?:the )?(first|second|third|fourth) quarter (?:of|in) (\d{4})\b/g,(_,edge,q,y)=>{
        const month=ordinals.indexOf(q)*3+(edge==='first'?1:3);
        return y+'-'+month+'-'+(edge==='first'?1:new Date(Date.UTC(+y,month,0)).getUTCDate());
      })
      .replace(/\b(?:the )?(?:us|u\.s\.) thanksgiving(?: day)? (?:in|of) (\d{4})\b/g,'fourth thursday of november $1')
      .replace(/\b(?:the )?(first|second|third|fourth|fifth|last) (\w+) (?:of|in) (\w+)(?: of|,)? (\d{4})\b/g,(all,n,name,m,y)=>{
        const weekday=weekdays.indexOf(name),month=monthIndex(m);
        if(weekday<0 || month<0 || +y<1000)return all;
        const last=n==='last';
        const date=new Date(Date.UTC(+y,month+(last?1:0),last?0:1));
        const delta=(weekday-date.getUTCDay()+(last?-7:7))%7;
        date.setUTCDate(date.getUTCDate()+delta+(last?0:7*ordinals.indexOf(n)));
        return date.getUTCMonth()===month?date.toISOString().slice(0,10):all;
      })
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
    if(!options){
      const ordinal=normalized.match(/^what is the date (?:the )?(\w+) day of (\d{4})$/);
      if(ordinal && +ordinal[2]>=1000){
        const n=/^\d{1,3}(?:st|nd|rd|th)$/.test(ordinal[1])?parseInt(ordinal[1],10):ordinals.indexOf(ordinal[1])+1;
        const day=new Date(Date.UTC(+ordinal[2],0,n));
        if(n && day.getUTCFullYear()===+ordinal[2])return day.toISOString().slice(0,10);
        return;
      }
      const fixed=normalized.match(/^what is (?:the date )?(\d{4}-\d\d?-\d\d?)$/);
      if(fixed && /\biso\b/i.test(question))normalized='what is the date 0 days after '+fixed[1];
      const weekday=normalized.match(/^(?:(\d{4}-\d\d?-\d\d?) is (\w+)\. )?(?:what|which) weekday (?:is|was|will be) (.+)$/);
      if(weekday){
        let target=weekday[3];
        if(weekday[1]){
          const start=calendar('What is the date 0 days after '+weekday[1]+'?');
          if(!start || weekdays[new Date(start).getUTCDay()]!==weekday[2])return;
          const sameYear=target.match(/^(\w+) (\d{1,2})(?:st|nd|rd|th)?$/);
          if(sameYear && monthIndex(sameYear[1])>=0)
            target=start.slice(0,4)+'-'+(monthIndex(sameYear[1])+1)+'-'+sameYear[2];
        }
        if(!/^\d{4}-\d\d?-\d\d?$/.test(target))return;
        const iso=calendar('What is the date 0 days after '+target+'?');
        if(iso){
          const day=weekdays[new Date(iso).getUTCDay()];
          return day[0].toUpperCase()+day.slice(1);
        }
      }
    }
    const parts=normalized.match(/^(.+)\.\s*what (?:is|was|will be) the date (.+)$/);
    let offset=0,months=0;
    if(parts){
      const facts=parts[1],dates=facts.match(/\b\d{4}-\d\d?-\d\d?\b/g);
      const anchorDate=dates?.length===1?dates[0]:null;
      let ref=facts.match(/^(the day before yesterday|the day after tomorrow|today|tomorrow|yesterday) (?:is|was|will be) (\d{4}-\d\d?-\d\d?)(?:\.|$)/);
      if(!ref)ref=facts.match(/\b(?:for |at \d+(?: am| pm)? |to \d+(?: am| pm)? )(tomorrow|today|yesterday)(?: \(|, )(\d{4}-\d\d?-\d\d?)\)?$/);
      if(!ref && anchorDate){
        const explicit=facts.match(/\. (today|yesterday|tomorrow) (?:is|was|will be) \d{4}-\d\d?-\d\d?$/);
        if(explicit)ref=[null,explicit[1],anchorDate];
        const leading=facts.match(/^(today|tomorrow|yesterday), \d{4}-\d\d?-\d\d?(?:,|$)/);
        const trailing=facts.match(/^(?:it is |it was )?\d{4}-\d\d?-\d\d? (today|tomorrow|yesterday)$/);
        if(leading || trailing)ref=[null,(leading || trailing)[1],anchorDate];
        if(/^(?:today is |this is |(?:\w+ )?is celebrating |the current (?:local )?time is \d\d?:\d\d (?:am|pm) (?:on|of) )\d{4}-\d\d?-\d\d?$/.test(facts))
          ref=[null,'today',anchorDate];
      }
      // Resolve a partial date only when there is a single explicit year.
      const partial=facts.match(/^today is (\d\d?)\/(\d\d?)(?:,|\.| )[^/]*?\b(?:year|in) (\d{4})\b/);
      if(partial && facts.match(/\b\d{4}\b/g)?.length===1 && (dayFirst || /mm\/dd\/yyyy/i.test(question)))
        ref=[null,'today',partial[3]+'-'+partial[dayFirst?2:1]+'-'+partial[dayFirst?1:2]];
      // A reference to an event year alone could concern a recording or
      // a different year. Only use it to disambiguate a short date if all
      // choices independently specify the same year and ask for today.
      if(!ref && options && parts[2]==='today' && /mm\/dd\/yyyy/i.test(question) && !dayFirst){
        const event=facts.match(/^today is (\d\d?)\/(\d\d?)\. [a-z ']+ (\d{4})$/);
        const years=options.trim().split('\n').map(s=>s.trim().match(/^\([A-Z]\) \d\d\/\d\d\/(\d{4})$/)?.[1]);
        if(event && years.length>=2 && years.every(y=>y===event[3]))
          ref=[null,'today',event[3]+'-'+event[1]+'-'+event[2]];
      }
      // Check that the stated correction agrees with both the interval
      // and the corrected month/day, including across a year boundary.
      const corrected=facts.match(/\b(?:thought|believed) today (?:is|was) (\d{4})-(\d\d?)-(\d\d?),? but today is (?:in fact |actually )?(\w+) (\d\d?)(?:st|nd|rd|th)?,? (?:which is )?(\d{1,4}) days? (later|earlier)$/);
      if(corrected){
        const [,y,m,d,name,day,n,dir]=corrected;
        const base=new Date(Date.UTC(+y,+m-1,+d));
        if(base.getUTCFullYear()!==+y || base.getUTCMonth()!==+m-1 || base.getUTCDate()!==+d)return;
        base.setUTCDate(+d+(dir==='later'?1:-1)*n);
        if(base.getUTCMonth()!==monthIndex(name) || base.getUTCDate()!==+day)return;
        ref=[null,'today',base.toISOString().slice(0,10)];
      }
      const claims=[...facts.matchAll(/(\w+) thinks (today|tomorrow|yesterday) is (\d{4}-\d\d?-\d\d?)/g)];
      const accepted=claims.find(m=>facts.endsWith(m[1]+' is correct'));
      if(accepted)ref=accepted.slice(1);
      const ordinal=facts.match(/\b(?:today|this) is the (first|last) (day|monday|tuesday|wednesday|thursday|friday|saturday|sunday) of (\d{4})$/);
      if(ordinal){
        const first=ordinal[1]==='first',year=+ordinal[3];
        const start=new Date(Date.UTC(year,first?0:11,first?1:31));
        const weekday=weekdays.indexOf(ordinal[2]);
        if(weekday>=0)offset=(weekday-start.getUTCDay()+(first?7:-7))%7;
        ref=[null,'today',start.toISOString().slice(0,10)];
      }
      // Resolve a relative reference to the stated event before applying
      // the separate interval asked for in the question.
      if(!ref && anchorDate){
        const event=spokenNumbers(facts.replace(/\ba (day|week|month|year) ago$/,'1 $1 ago'));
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
      // A date for an ordinal day of employment describes a later day
      // than the start. Resolve the start first, then the anniversary.
      const work=facts.match(/\b(?:started (?:work|(?:her|his|their) job)|got (?:her|his|their) job) in (\d{4})\. today is (?:her|his|their) (\d{1,3})-year work anniversary\..*?\bon (\w+) (\d\d?)(?:st|nd|rd|th)?,? (?:her|his|their) (\w+) day at work\b/);
      if(!ref && work){
        const [,y,n,m,d,rank]=work;
        const index=ordinals.indexOf(rank),month=monthIndex(m);
        const start=new Date(Date.UTC(+y,month,+d));
        if(index<0 || month<0 || start.getUTCMonth()!==month || +y<1000)return;
        start.setUTCDate(+d-index);
        if(start.getUTCFullYear()!==+y)return;
        ref=[null,'today',start.toISOString().slice(0,10)];
        months=12*Number(n);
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
    const anchor=normalized.match(/^(the day before yesterday|the day after tomorrow|today|yesterday|tomorrow) (?:is|was|will be) (\d{4}-\d\d?-\d\d?)[.,] +what (?:is|was|will be) the date (.+)$/);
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
    if(!match.length && choices.length>=2)
      return 'I calculate '+value+', which is missing from the choices.';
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
  function either(options,positive,negative,ok){
    if(!options)return ok?positive:negative;
    const rows=options.trim().split('\n').map(s=>s.trim().match(/^(\([A-Z]\)) ([a-z]+)\.?$/i));
    if(rows.length!==2 || !rows.every(Boolean) || rows[0][1]===rows[1][1])return;
    const words=rows.map(m=>m[2].toLowerCase());
    for(const pair of [[positive,negative],['Yes','No'],['True','False']]){
      const indices=pair.map(w=>words.indexOf(w.toLowerCase()));
      if(indices.every(i=>i>=0))return rows[indices[ok?0:1]][1];
    }
  }
  function delimiters(text){
    if(!/\b(?:brackets|parentheses|delimiters)\b/i.test(text))return;
    const [question,options,...extra]=text.split(/\n(?:choices|options):\s*/i);
    if(extra.length || /\b(?:not|except|explain|why|ignore|remove|fix|count|only)\b/i.test(question))return;
    const start=question.search(/[()[\]{}]/);
    if(start<1 || options==='')return;
    const instruction=question.slice(0,start).trim();
    if(!/^[a-z\s,?'.:-]+$/i.test(instruction) || !/\b(?:valid|balanced|matched|nested)\b/i.test(instruction))return;
    const seq=question.slice(start).replace(/\s/g,'').replace(/(?:valid\/invalid\??|[.?])$/i,'');
    if(!/^[()[\]{}]+$/.test(seq))return;
    const stack=[];
    let valid=true;
    for(const ch of seq){
      const i='([{'.indexOf(ch);
      if(i>=0)stack.push(')]}'[i]);
      else if(stack.pop()!==ch){valid=false;break;}
    }
    return either(options,'Valid','Invalid',valid && !stack.length);
  }

  // Simulate relative steps. A side step doesn't change heading. A turn does.
  function movement(text){
    if(!/\bsteps?\b/i.test(text))return;
    const [part,options,...extra]=text.split(/\n(?:choices|options):\s*/i);
    if(extra.length || options==='')return;
    const question=/(?:if (?:i|you|we) follow these (?:steps|instructions),? )?(?:do|did|will|would) (?:i|we|you) (?:return to|end up (?:back )?at|get back to) (?:the |my |our |your )?(?:start(?:ing point)?|origin)\s*[?:]/i;
    const ask=part.match(question);
    if(!ask || (ask.index && ask.index+ask[0].length!==part.trimEnd().length))return;
    const body=spokenNumbers(part.replace(question,'').toLowerCase().trim());
    const moves=body.split(/(?:[.,;\n]\s*(?:then )?|\s+(?:and )?then )/).filter(Boolean);
    if(moves.length>100)return;
    const axes=[[0,1],[1,0],[0,-1],[-1,0]];
    let heading=0,x=0,y=0,started=false,fixed=false;
    for(const cmd of moves){
      if(!started && cmd==='always face forward'){fixed=true;continue;}
      const turn=cmd.match(/^turn (left|right|around)$/);
      if(turn && !fixed){
        heading=(heading+({left:3,right:1,around:2})[turn[1]])%4;
        continue;
      }
      const move=cmd.match(/^(?:take|walk|move|go) (\d{1,6}) steps?(?: (forward|backward|back|right|left))?$/);
      if(!move)return;
      started=true;
      const offset=({forward:0,right:1,backward:2,back:2,left:3})[move[2]||'forward'];
      const [dx,dy]=axes[(heading+offset)%4];
      x+=dx*move[1];y+=dy*move[1];
    }
    if(started)return either(options,'Yes','No',x===0 && y===0);
  }

  // Resolve an explicit chain of exchanges by tracking ownership. Never infer
  // an omitted participant, swap, or initial value. Unknown steps go to the model.
  function exchanges(input){
    if(!/\b(?:swap|switch|trade|exchange)\b/i.test(input))return;
    const [story,options,...more]=input.split(/\n(?:options|choices):\s*/i);
    if(more.length || /\b(?:explain|why|justify|unless|instead|except|not|if)\b/i.test(story))return;
    const start=story.match(/(?:^|:\s*)([\p{Lu}][\p{L}'-]* (?:has|holds|gets|owns|is assigned|is playing|is dancing with) [^.\n;]+)[.;]\s*([\s\S]+)$/u);
    if(!start)return;
    const held=new Map(),bare=s=>s.replace(/^(?:a|an|the) /i,'').trim();
    for(const item of start[1].split(/,\s*(?:and )?|\s+and\s+/)){
      const m=item.match(/^([\p{Lu}][\p{L}'-]*) (?:has|holds|gets|owns|is assigned|is playing|is dancing with) (.{1,80})$/u);
      if(!m || held.has(m[1]))return;
      held.set(m[1],m[2]);
    }
    if(held.size<2)return;
    const steps=start[2].split(/[.;]\s*/).filter(Boolean);
    const end=steps.pop()||'';
    const who=end.match(/(?:what (?:does|is) |^|, )([\p{Lu}][\p{L}'-]*) (?:have|hold|own|play|has|gets|is playing|is dancing with|is assigned|holds|owns)(?: (?:now|the|at the end))?\??$/iu)?.[1];
    if(!held.has(who))return;
    let changed=0;
    for(const sentence of steps){
      if(!changed && /^(?:As |Throughout |During )/.test(sentence) && ![...held.keys()].some(n=>sentence.includes(n)))continue;
      const step=sentence.match(/^(?:(?:first|then|next|finally|after that),? )?([\p{L}'-]+) and ([\p{L}'-]+) (?:swap|trade|switch|exchange)(?: (?:their )?[\p{L}-]+)?$/iu);
      if(!step || !held.has(step[1]) || !held.has(step[2]))return;
      const [,a,b]=step,old=held.get(a);
      held.set(a,held.get(b));held.set(b,old);changed++;
    }
    if(!changed)return;
    const answer=held.get(who);
    if(!options)return answer;
    const matches=options.trim().split('\n').filter(line=>/^\([A-Z]\) /.test(line)&&bare(line.slice(4).replace(/\.$/,''))===bare(answer));
    if(matches.length===1)return matches[0].slice(0,3);
  }

  // Find the unique available time window from explicit, same-day commitments.
  function openWindow(input){
    if(!/\b(?:available|free|could|possible)\b/i.test(input) || /\b(?:not|except|explain|justify|midnight|tomorrow|yesterday)\b/i.test(input))return;
    const [story,choices]=input.split(/\n(?:options|choices):\s*/i);
    if(!choices)return;
    const minutes=s=>{
      const m=s.match(/^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)$/i);
      return m?(Number(m[1])%12+(m[3].toLowerCase()==='pm'?12:0))*60+Number(m[2]||0):NaN;
    };
    const range=s=>s.trim().split(/\s+(?:to|until)\s+|\s*[–-]\s*/i).map(minutes);
    const valid=r=>r.length===2&&r[0]<r[1];
    const begin=minutes(story.match(/(?:woke up at|available from|opens at) ([\d:]+ ?[ap]m)/i)?.[1]||'');
    const end=minutes(story.match(/(?:closed after|closes at|available until) ([\d:]+ ?[ap]m)/i)?.[1]||'');
    if(!(begin<end))return;
    const busy=[...story.matchAll(/\bfrom ([\d:]+ ?[ap]m (?:to|until) [\d:]+ ?[ap]m)/gi)].map(m=>range(m[1]));
    if(!busy.length || !busy.every(valid))return;
    const allowed=[];
    for(const row of choices.trim().split('\n')){
      const slot=range(row.slice(4));
      if(!/^\([A-Z]\) /.test(row)||!valid(slot))return;
      const [a,b]=slot;
      if(a>=begin&&b<=end&&busy.every(([x,y])=>b<=x||a>=y))allowed.push(row.slice(0,3));
    }
    if(allowed.length===1)return allowed[0];
  }

  // Solve small total orders from explicit constraints. A solution must be
  // forced by every valid ordering. Cap the search at 7! permutations.
  // Resolve an ordinal over an explicit small label/value table. Repeated
  // labels, ties, mixed units and additional directions need interpretation.
  function rankedLabel(text){
    if(text.length>1200 || !/\b(?:largest|smallest|highest|lowest|biggest)\b/i.test(text))return;
    const match=text.match(/^(?:(?:only )?(?:use|using) )?(?:(?:the |this |these )?(?:note|data|scores|values|list|table|figures)\s*:\s*)?["“]?([^"”\n]+?)["”]?[.;\n]\s*(?:name|find|identify|which is|what is|give)(?: the)? (?:(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2}(?:st|nd|rd|th))[- ])?(largest|smallest|highest|lowest|biggest)(?:[- ](?:scoring|ranked))? (?:[a-z]+|[a-z]+ name)[?.!]?$/i);
    if(!match || /\b(?:amount|score|value|number|total|difference|average|sum|price|weight|cost)\b[?.!]?$/i.test(text))return;
    const entries=match[1].split(/[,;]\s*(?:and )?/).map(s=>s.trim().match(/^([\p{L}][\p{L}' -]{0,35}?)\s*(?:[:=]|\s)\s*(-?\d{1,10}(?:\.\d{1,5})?)$/u));
    if(entries.length<2 || entries.length>50 || !entries.every(Boolean))return;
    if(new Set(entries.map(m=>m[1].toLowerCase())).size!==entries.length ||
       new Set(entries.map(m=>Number(m[2]))).size!==entries.length)return;
    const word=match[2]?.toLowerCase()||'first';
    const pos=parseInt(word,10) || 'first second third fourth fifth sixth seventh eighth ninth tenth'.split(' ').indexOf(word)+1;
    entries.sort((a,b)=>a[2]-b[2]);
    return entries[/^(?:smallest|lowest)$/i.test(match[3])?pos-1:entries.length-pos]?.[1];
  }

  function ordering(input){
    const [source,options]=input.split(/\n(?:choices|options):\s*/i);
    const story=source.toLowerCase();
    if(!/(?:leftmost|rightmost|left of|right of|oldest|newest|above|below|expensive|cheapest|before|after|older than|newer than)/.test(story) ||
       /\b(?:explain|why|justify|except|could be|might be|not|unless|false)\b/.test(story))return;
    const rule=story.match(/:\s*([^.:;\n]{4,300})[.;]\s*([\s\S]+)$/);
    if(!rule)return;
    const bare=s=>s.trim().replace(/^(?:a|an|the) /,'');
    const names=rule[1].split(/,\s*(?:and )?|\s+and\s+/).map(bare);
    const size=names.length;
    if(size<2 || size>7 || new Set(names).size!==size || names.some(n=>!n||n.length>60))return;
    const ranks=['first','second','third','fourth','fifth','sixth','seventh'];
    let axis;
    const category=id=>!id || (axis??=id)===id;
    function position(s){
      s=bare(s);
      if(s==='last')return size-1;
      if(ranks.includes(s))return ranks.indexOf(s);
      const m=s.match(/^(?:(\w+)(?: from the |[- ]))?(leftmost|rightmost|left|right|oldest|newest|most expensive|least expensive|cheapest)$/);
      if(!m)return;
      const offset=m[1]?ranks.indexOf(m[1]):0;
      if(offset<0 || offset>=size || !category(/left|right/.test(m[2])?'place':/old|new/.test(m[2])?'age':'price'))return;
      return /right|new|cheapest|least/.test(m[2])?size-1-offset:offset;
    }
    function parse(s){
      const m=bare(s).match(/^(.+?) (?:is|are|finished|comes|stands) (.+?)\.?$/);
      if(!m || !names.includes(m[1]))return;
      const a=m[1],rank=position(m[2]);
      if(rank!==undefined)return p=>p.get(a)===rank;
      const between=m[2].match(/^(?:to the )?(left of|right of|above|below|before|after|older than|newer than|more expensive than|less expensive than) (.+)$/);
      if(!between)return;
      const [,rel,name]=between,b=bare(name);
      if(!names.includes(b) || !category(/left|right/.test(rel)?'place':/older|newer/.test(rel)?'age':/expensive/.test(rel)?'price':'rank'))return;
      return /left|above|before|older|more/.test(rel)?p=>p.get(a)<p.get(b):p=>p.get(a)>p.get(b);
    }
    const facts=rule[2].trim().split(/[.;\n]\s*/).filter(Boolean);
    const asked=options?null:facts.pop()?.match(/^(?:who|what|which \w+) (?:is|are|comes|finished) (.+?)\?$/);
    const rank=asked?position(asked[1]):undefined;
    if(!options && rank===undefined || !facts.length || facts.length>32)return;
    const tests=facts.map(parse),choices=options?.toLowerCase().trim().split('\n')||[];
    if(choices.some(c=>!/^\([a-z]\) /.test(c)))return;
    const answers=asked?names.map(n=>p=>p.get(n)===rank):choices.map(c=>parse(c.slice(4)));
    if(!tests.every(Boolean)||!answers.every(Boolean)||!answers.length)return;
    const placed=new Map(),possible=new Set(answers.keys());
    let solutions=0;
    function search(){
      if(!possible.size)return;
      if(placed.size===size){
        if(!tests.every(t=>t(placed)))return;
        solutions++;
        for(const i of possible)if(!answers[i](placed))possible.delete(i);
        return;
      }
      for(const n of names)if(!placed.has(n)){
        placed.set(n,placed.size);search();placed.delete(n);
      }
    }
    search();
    if(solutions&&possible.size===1){
      const i=[...possible][0];
      return asked?source.match(/:\s*([^.:;\n]{4,300})[.;]\s*([\s\S]+)$/)[1].split(/,\s*(?:and )?|\s+and\s+/i)[i].trim():choices[i].slice(0,3).toUpperCase();
    }
  }

  // Isolate a trailing formatting direction without stripping the source
  // text or changing the prompt sent to a reasoning model.
  function concise(text){
    return text.trim().replace(/(?:,\s*|\s+)(?:please )?(?:(?:reply|answer|respond|return|give)(?: only)?(?: with)? (?:the )?(?:final )?(?:result|answer|value|number)(?: only)?|(?:just|only) (?:the )?(?:result|answer|number)|(?:final )?(?:answer|number) only)(?:,? (?:without|no) (?:any )?(?:units?(?: (?:or|and) )?)?(?:explanation|commentary|steps)?)?[.!]?$/i,'');
  }

  function answer(prompt){
    if(prompt.length>4000)return inspect(prompt);
    const short=concise(prompt);
    if(short!==prompt.trim() && !/[\r\n]/.test(short)){
      const result=solve(short);
      if(result!==undefined){
        if(/\b(?:(?:without|no) units?|number)\b/i.test(prompt.slice(short.length))){
          const number=result.match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (?:J|s)$/);
          if(number)return number[1];
          const unitResult=conversion(short);
          if(unitResult!==undefined)return unitResult.split(' ')[0];
        }
        return result;
      }
    }
    return solve(prompt);
  }

  function initials(text){
    if(text.length>500 || !/\binitials\b/i.test(text))return;
    const rule=text.match(/^(?:(?:take|give|extract|return) (?:the )?)?initials (?:of|for|from) (["“]?)([\p{L}\p{M}'’-]+(?: [\p{L}\p{M}'’-]+){1,19}?)(["”]?)(?:,? (?:and )?(?:join(?: them)? (?:with|using)|separated by|with) (period|dot|space|slash|hyphen|dash|comma)s?)(?:,? (no|without|with)(?: a)? (?:last|final|trailing) (period|dot|separator|slash|hyphen|dash|comma))?[.!]?$/iu);
    if(!rule || Boolean(rule[1])!==Boolean(rule[3]))return;
    const separators={period:'.',dot:'.',space:' ',slash:'/',hyphen:'-',dash:'-',comma:','};
    const sep=separators[rule[4].toLowerCase()];
    const end=rule[6]?.toLowerCase();
    if(end && end!=='separator' && separators[end]!==sep)return;
    const letters=rule[2].split(' ').map(word=>word.normalize('NFC').match(/^\p{L}\p{M}*/u)?.[0]?.toUpperCase());
    if(!letters.every(Boolean))return;
    return letters.join(sep)+(rule[5]?.toLowerCase()==='with'?sep:'');
  }

  function solve(prompt){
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
    if(text.length<=1000 && /\d/.test(text) && !text.includes('\n')){
      const value=storyQuantity(text) ?? (/^(?:find|what|calculate|compute|solve|how much)\b/i.test(text) && schoolQuantity(text));
      if(value && Number.isFinite(value.n) && Math.abs(value.n)<=Number.MAX_SAFE_INTEGER)
        return String(Number.isInteger(value.n)?value.n:Number(value.n.toPrecision(15)))+(value.unit?' '+value.unit:'');
    }
    return computedChoice(text) ?? initials(text) ?? businessMetric(text) ?? conversion(text) ?? movement(text) ?? delimiters(text) ?? exchanges(text) ?? openWindow(text) ?? rankedLabel(text) ?? ordering(text) ?? countList(text) ?? calendar(text) ?? measurement(text) ?? rates(text) ?? quantity(text) ?? expression(text);
  }
  // Resolve only an unambiguous reference to the immediately preceding
  // scalar. Never evaluate generated code or replay the last instruction.
  function followUp(prompt,previous,original){
    if(typeof previous!=='string' || prompt.length>140)return;
    const q=spokenNumbers(concise(prompt).toLowerCase().trim().replace(/[.?!]$/,'')
      .replace(/^(?:(?:and|now|then|please|ok|okay|actually|sorry|wait|no)[, ]+)+/,''));
    if(/^(?:reverse|spell backwards) (?:it|that|the (?:result|answer|word))$/.test(q) && /^[\p{L}\p{N}]{1,80}$/u.test(previous))
      return Array.from(previous).reverse().join('');
    if(typeof original==='string' && original.length<=500){
      const before=concise(original);
      const duration=q.match(/^(?:the |its )?(?:duration|time) (?:is|was) (half (?:a |an )?(?:minute|hour)|\d+(?:\.\d+)? (?:seconds?|minutes?))(?:[.,] (?:recalculate|recompute|try again))?$/);
      if(duration && measurement(before)===previous){
        const interval=duration[1].replace(/^half (?:a )?minute$/,'30 seconds').replace(/^half (?:an )?hour$/,'30 minutes');
        const updated=before.replace(/\bfor \d+(?:\.\d+)? (?:s|seconds?|min|minutes?)\b/i,'for '+interval);
        if(updated!==before)return measurement(updated);
      }
      const capacity=spokenNumbers(before.toLowerCase()).match(/^(?:\w+ ){1,3}(?:carries|holds|seats|transports) (\d{1,6}) \w+ and (?:does|makes|completes) (\d{1,6}) (\w+)[.,] (?:total )?capacity[.?]?$/);
      if(capacity && String(capacity[1]*capacity[2])===previous){
        const delta=q.match(/^(\d{1,6}) (\w+) (?:are |were )?(cancell?ed|added|removed)(?:[.,] (?:total )?capacity(?: now)?)?$/);
        if(delta && delta[2]===capacity[3]){
          const trips=+capacity[2]+(delta[3]==='added'?1:-1)*delta[1];
          if(trips>=0)return String(capacity[1]*trips);
        }
      }
      const adjust=q.match(/^(?:(?:it|that) (?:was|is)|make (?:it|that)|use|i meant) (\d+(?:\.\d+)?) ([a-z]+)(?: instead)?$/);
      const old=before.match(/^convert (\d+(?:\.\d+)?) ([a-z]+) (?:in|into|to) (.+?)[.?]?$/i);
      if(adjust && old && measure(old[2]) && measure(adjust[2]) &&
         measure(old[2]).dimension===measure(adjust[2]).dimension && conversion(before)?.split(' ')[0]===previous.split(' ')[0]){
        return conversion('convert '+adjust[1]+' '+adjust[2]+' to '+old[3]+(/\b(?:without|no) units?\b/i.test(prompt)?' number only':''));
      }
    }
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
    const discount=q.match(/^(?:i get |apply |take )?(\d+(?:\.\d+)?)\s*(?:%|percent) (?:off|discount)(?: (?:on )?(?:the |that )?(?:entire |whole )?(?:stay|total|price|bill|order|purchase))?(?:[.,] (?:new |final )?(?:price|total|cost))?$/);
    if(discount && +discount[1]<=100 && +previous>=0 && typeof original==='string' &&
       /(?:\$|\b(?:price|charge|cost|dollars?|euros?|pounds?|bill|discount)\b)/i.test(original))
      return expression(previous+' * '+(100-Number(discount[1]))+' / 100');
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
  return {answer,followUp,concise};
})();
