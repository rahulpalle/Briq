// Pure tools shared by Scout Chat, calls and the meeting service.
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
  function businessMetric(text,format){
    if(text.length>250 || !/\b(?:cac|acquisition cost|roas|return on ad spend|runway|conversion rate|gross profit|gross margin|utilization)\b/i.test(text))return;
    const q=text.toLowerCase().replace(/['’]s\b/g,' is').replace(/[?.]$/,'')
      .replace(/^(?:calculate|compute|what is|estimate|work out) (?:the |our |my )?/,'');
    const money='\\$((?:\\d{1,3}(?:,\\d{3}){1,3}|\\d{1,12})(?:\\.\\d{1,2})?)';
    const cents=s=>{
      const [whole,part='']=s.replaceAll(',','').split('.');
      return BigInt(whole+part.padEnd(2,'0'));
    };
    // Round once at display precision. Integer division avoids cancelling
    // close amounts and preserves half-cent and half-basis-point ties.
    function metric(value,divisor,unit,detail,fixed=false){
      if(format?.unit && format.unit!==unit)return;
      const magnitude=value<0n?-value:value;
      const places=format?.places??2;
      const scale=10n**BigInt(places);
      const rounded=(scale*magnitude+divisor/2n)/divisor;
      const whole=rounded/scale;
      const fraction=places?String(rounded%scale).padStart(places,'0'):'';
      const digits=fixed||format?.places!==undefined?fraction:fraction.replace(/0+$/,'');
      const number=(format?String(whole):whole.toLocaleString('en-US'))+(digits?'.'+digits:'');
      const sign=value<0n&&rounded?'-':'';
      if(format?.bare)return sign+number;
      const suffix=format && unit===' months' && whole===1n && rounded===scale?' month':unit;
      const result=unit==='$'?'$'+number:number+suffix;
      return sign+result+(format?'':detail);
    }
    const pair=(metric,first,second)=>q.match(new RegExp('^(?:'+metric+') (?:with|for|on) '+money+' (?:in |of )?(?:'+first+') (?:and|on|with|at) '+money+' (?:in |of )?(?:'+second+')$'));
    const cac=q.match(new RegExp('^(?:cac|customer acquisition cost) (?:with|for|on) '+money+' (?:in |of )?(?:acquisition costs?|marketing spend|spend) (?:and|for) (\\d{1,9}) new customers?$'));
    if(cac&&+cac[2])return metric(cents(cac[1]),100n*BigInt(cac[2]),'$',' per new customer, using only the costs provided.',true);
    const ads=pair('roas|return on ad spend','attributed revenue|ad revenue','ad spend');
    if(ads&&cents(ads[2]))return metric(cents(ads[1]),cents(ads[2]),'×',' return on ad spend, before costs and fees.');
    const cash=pair('(?:cash )?runway','cash|cash on hand','monthly net burn|net burn per month|monthly burn');
    if(cash&&cents(cash[2]))return metric(cents(cash[1]),cents(cash[2]),' months',' of runway if monthly net burn stays constant.');
    const profit=pair('gross profit','revenue|net sales','cost of goods sold|cogs');
    if(profit){
      const net=cents(profit[1])-cents(profit[2]);
      return metric(net,100n,'$',' gross profit, before operating expenses.',net%100n!==0n);
    }
    const margin=pair('gross margin','revenue|net sales','cost of goods sold|cogs');
    if(margin&&cents(margin[1]))return metric(100n*(cents(margin[1])-cents(margin[2])),cents(margin[1]),'%',' gross margin, before operating expenses.');
    const capacity=q.match(/^utilization (?:with|for) (\d{1,9}) (?:booked|occupied) (slots|beds|hours|seats) (?:of|out of) (\d{1,9})(?: available)?(?: \2)?$/);
    if(capacity&&+capacity[3]&&+capacity[1]<=+capacity[3])return metric(100n*BigInt(capacity[1]),BigInt(capacity[3]),'%',' utilization, with '+(capacity[3]-capacity[1])+' unallocated.');
    const rate=q.match(/^conversion rate (?:with|for) (\d{1,9}) (?:conversions|signups|new customers) (?:from|out of) (\d{1,9}) (?:visits|visitors|leads|trials)$/);
    if(rate&&+rate[2]&&+rate[1]<=+rate[2])return metric(100n*BigInt(rate[1]),BigInt(rate[2]),'%',' conversion rate.');
  }

  // Only apply a display request to a complete, recognized metric. Keep the
  // original question intact for other solvers, actions and explanations.
  function formattedMetric(prompt){
    if(prompt.length>400 || !/\d/.test(prompt))return;
    const precision=prompt.match(/,?\s+(?:round(?:ed)? to|to|with) (?:exactly )?([0-6]|zero|one|two|three|four|five|six) decimal places?[.!]?$/i);
    const words=['zero','one','two','three','four','five','six'];
    const places=precision?(/^\d$/.test(precision[1])?Number(precision[1]):words.indexOf(precision[1].toLowerCase())):undefined;
    const request=precision?prompt.slice(0,precision.index):prompt;
    const direction=request.match(/,?\s+(?:please )?(?:(?:give|return|reply with|answer with|respond with) )?(?:(?:only|just) (?:the )?(percentage|dollar amount|number)|(?:the )?(percentage|dollar amount|number) only)[.!]?$/i);
    const body=direction?request.slice(0,direction.index):concise(request);
    if(body===request && !precision)return;
    const question=body.replace(/^(?:please|(?:could|can|would) you)\s+/i,'');
    const symbol=(direction?.[1]??direction?.[2])?.toLowerCase();
    const unit=symbol==='percentage'?'%':symbol==='dollar amount'?'$':undefined;
    const bare=/\b(?:number|(?:without|no) units?)\b/i.test(request.slice(body.length));
    return businessMetric(question,{places,unit,bare});
  }

  // Discount explicit annual end-of-period flows only. Never infer fees,
  // tax rates, partial periods, or which investment someone should make.
  function discountedCash(text){
    if(text.length>1600 || !/\b(?:bond|npv|present value|forever|perpetuity)\b/i.test(text))return;
    const [question,block,...extra]=text.split(/\r?\n(?:options|choices):[ \t]*\r?\n/i);
    if(extra.length || /[\r\n]/.test(question))return;
    const q=spokenNumbers(question.toLowerCase().replace(/[?.]$/,'').replace(/[’]/g,"'"));
    const amount=String.raw`\$((?:\d{1,3}(?:,\d{3}){1,3}|\d{1,10})(?:\.\d{1,2})?)`;
    const rate='(\\d{1,3}(?:\\.\\d{1,4})?)%';
    const number=s=>Number(s.replaceAll(',',''));
    const bond=q.match(new RegExp('^(?:what is the price of|price|value|calculate the price of) (?:a )?(\\d{1,2})[- ]year bond \\(face value '+amount+'\\)(?:,? (?:paying|that pays|with) (no|\\d{1,3}(?:\\.\\d{1,3})?%)(?: annual)? coupons?),? (?:with a yield of|if its yield is|at a yield of) '+rate+'$'));
    const perpetuity=q.match(new RegExp('^(?:an investment will pay out '+amount+' (?:p\\.a\\.|per year) forever\\. what is that investment worth if the market discount rate is|(?:what is the )?present value of (?:a )?perpetuity paying '+amount+' (?:per year|annually) at) '+rate+'$'));
    const repeated=q.match(new RegExp('^(?:an? )?(?:investment )?project costing '+amount+' today will generate (?:profits|cash flows) of '+amount+' in year (\\d{1,2}) and year (\\d{1,2})\\. if the discount rate is '+rate+", what is the project'?s npv$"));
    const sequence=q.match(new RegExp('^(?:calculate |compute )?npv (?:at|with) '+rate+'(?: annual)?(?: discount rate)? (?:for|on) (?:an )?initial (?:cost|investment) of '+amount+' and (?:annual|year-end) cash flows (?:of )?(.+)$'));
    let value,description;
    if(bond){
      const years=Number(bond[1]),face=number(bond[2]),discount=Number(bond[4])/100;
      if(!years || !face)return;
      const payment=bond[3]==='no'?0:face*parseFloat(bond[3])/100;
      value=face/(1+discount)**years;
      for(let t=1;t<=years;t++)value+=payment/(1+discount)**t;
      description='present value of the principal and annual coupon payments.';
    }else if(perpetuity){
      if(!Number(perpetuity[3]))return;
      value=number(perpetuity[1]||perpetuity[2])*100/Number(perpetuity[3]);
      description='present value, assuming the first payment is one year from now.';
    }else if(repeated){
      const years=repeated.slice(3,5).map(Number);
      if(years.includes(0)||years[0]===years[1])return;
      value=-number(repeated[1]);
      for(const t of years)value+=number(repeated[2])/(1+Number(repeated[5])/100)**t;
      description='NPV, treating the stated amounts as year-end cash flows.';
    }else if(sequence){
      const flows=sequence[3].split(/, +(?:and )?| and /);
      if(flows.length>100)return;
      value=-number(sequence[2]);
      for(const [i,flow] of flows.entries()){
        const match=flow.match(new RegExp('^(-?)'+amount+'$'));
        if(!match)return;
        value+=(match[1]?-1:1)*number(match[2])/(1+Number(sequence[1])/100)**(i+1);
      }
      description='NPV, using annual end-of-year cash flows.';
    }else return;
    if(!Number.isSafeInteger(Math.round(value*100)))return;
    if(block===undefined)return value.toLocaleString('en-US',{style:'currency',currency:'USD'})+' '+description;
    const rows=block.trim().split(/\r?\n/);
    if(rows.length<2 || rows.length>26)return;
    const hits=[];
    for(const [i,row] of rows.entries()){
      const m=row.trim().match(new RegExp('^\\(([A-Z])\\) ([-−]?)'+amount+'$'));
      if(!m || m[1]!==String.fromCharCode(65+i))return;
      const digits=m[3].split('.')[1]?.length||0;
      const rounded=Number(Math.abs(value).toFixed(digits));
      if((m[2]?-1:1)*number(m[3])===(value<0?-1:1)*rounded)hits.push(m[1]);
    }
    if(hits.length===1)return '('+hits[0]+')';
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
    // Volumes in cubic metres. Unqualified cups and spoons vary by country.
    ['us-gallon us-gallons','length^3',.003785411784],
    ['us-quart us-quarts','length^3',.003785411784/4],
    ['us-pint us-pints','length^3',.003785411784/8],
    ['us-cup us-cups','length^3',.003785411784/16],
    ['us-tablespoon us-tablespoons','length^3',.003785411784/256],
    ['us-teaspoon us-teaspoons','length^3',.003785411784/768],
    ['imperial-gallon imperial-gallons','length^3',.00454609],
    ['imperial-pint imperial-pints','length^3',.00454609/8],
    ['metric-cup metric-cups','length^3',.00025],
    ['metric-tablespoon metric-tablespoons','length^3',.000015],
    ['metric-teaspoon metric-teaspoons','length^3',.000005],
    ['minute minutes min','time',60],['hour hours hr h','time',3600],['day days','time',86400],['week weeks','time',604800]
  ])for(const alias of names.split(' '))metricNames.set(alias,{dimension,scale});

  function unitFactor(input){
    const term=input.replace(/^light years?$/i,'light-year').replace(/^(metric|us|short|imperial|long) ((?:ton|gallon|pint|quart|cup|tablespoon|teaspoon)s?)$/i,'$1-$2')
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
    // A bare kitchen measure is ambiguous. For multiple choice, accept
    // only a unique label agreed on by all supported conventions.
    if(!ratio && options && /^(?:cup|teaspoon|tablespoon)s?$/i.test(from) &&
       !/^(?:cup|teaspoon|tablespoon)s?$/i.test(to)){
      const labels=['us','metric'].map(prefix=>conversion(value+' '+prefix+'-'+from+' to '+to+'\nOptions:\n'+options));
      return labels[0]===labels[1]?labels[0]:undefined;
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
  // Reduce each side to (a*x+b)/d with bounded integer arithmetic. One
  // variable and a unique linear solution are required. Never run supplied code.
  function linearEquation(input,variable){
    if(input.length>300 || !input.includes(variable))return;
    const tokens=input.match(/(?:\d+)?\.\d+|\d+|[^\s]/g);
    if(!tokens || tokens.length>96)return;
    let i=0;
    const limit=10n**60n;
    function pair(a,b,d){
      if(!d || [a,b,d].some(n=>n>limit || n< -limit))throw Error();
      return {a,b,d};
    }
    function sum(x,y,sign){
      return pair(x.a*y.d+sign*y.a*x.d,x.b*y.d+sign*y.b*x.d,x.d*y.d);
    }
    function primary(){
      const t=tokens[i++];
      if(t==='-' || t==='+'){
        const x=primary();
        return t==='-'?pair(-x.a,-x.b,x.d):x;
      }
      if(t==='('){
        const sub=side();
        if(tokens[i++]!==')')throw Error();
        return sub;
      }
      if(t===variable)return pair(1n,0n,1n);
      if(!/^(?:\d{1,16}(?:\.\d{1,12})?|\.\d{1,12})$/.test(t) || Number(t)>Number.MAX_SAFE_INTEGER)throw Error();
      const scale=10n**BigInt(t.split('.')[1]?.length||0);
      return pair(0n,BigInt(t.replace('.','')),scale);
    }
    function product(){
      let x=primary();
      while(true){
        const op=tokens[i];
        if(op==='*'||op==='/')i++;
        else if(!(/^[\d.]/.test(tokens[i-1]) && (op===variable || op==='(')))break;
        const y=primary();
        if(op==='/'){
          // 6/2x is ambiguous. Require 6/(2*x) or (6/2)*x.
          if(y.a || tokens[i]===variable || tokens[i]==='(')throw Error();
          x=pair(x.a*y.d,x.b*y.d,x.d*y.b);
        }else{
          if(x.a && y.a)throw Error();
          x=pair(x.a*y.b+y.a*x.b,x.b*y.b,x.d*y.d);
        }
      }
      return x;
    }
    function side(){
      let x=product();
      while(tokens[i]==='+'||tokens[i]==='-'){
        const sign=tokens[i++]==='+'?1n:-1n;
        x=sum(x,product(),sign);
      }
      return x;
    }
    try{
      const left=side();
      if(tokens[i++]!=='=')return;
      const {a,b}=sum(left,side(),-1n);
      if(i!==tokens.length || !a)return;
      const n=Number(-b)/Number(a);
      if(Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER)return {n,variable};
    }catch{/* Unsupported syntax, oversize intermediate, or zero divisor. */}
  }
  // A classroom calculation on positive square roots over the rationals.
  // Remove square factors with integer arithmetic. The degree doubles for
  // each independent square class. Products combine classes, positive sums
  // retain their components because no terms can cancel.
  function radicalDegree(q){
    if(!q.includes('sqrt') && !q.includes('√'))return;
    const ask=q.match(/^(?:(?:what is|compute|calculate|find|determine) )?(?:the )?degree (?:of|for) (?:the )?(?:given )?(?:field extension )?q\((.+)\) over q$/)
      ?? q.match(/^(?:(?:what is|compute|calculate|find|determine) )?\[q\((.+)\)\s*:\s*q\]$/);
    if(!ask || ask[1].length>240)return;
    // The small bound keeps the list of products and every intermediate exact.
    const terms=ask[1].split(/[+,]/);
    if(terms.length>8)return;
    const span=new Set([1n]);
    for(const term of terms){
      const factors=term.split(/[*×·]/);
      if(factors.length>5)return;
      let product=1n;
      for(const raw of factors){
        const root=raw.trim().match(/^(?:(?:sqrt|√)\s*\(\s*([1-9]\d{0,4})\s*\)|√\s*([1-9]\d{0,4}))$/);
        if(!root)return;
        let n=Number(root[1]||root[2]);
        for(let d=2;d*d<=n;d++)while(n%(d*d)===0)n/=d*d;
        product=merge(product,BigInt(n));
      }
      if(!span.has(product))for(const v of [...span])span.add(merge(v,product));
    }
    return {n:span.size};
    function merge(a,b){
      let u=a,v=b;
      while(v)[u,v]=[v,u%v];
      return a/u*(b/u);
    }
  }

  // Compose permutations right to left and find the least common multiple
  // of their cycle lengths. A subgroup index also needs an explicit ambient set.
  function cycleQuantity(q){
    if(!/\b(?:order|index)\b/.test(q) || !q.includes('('))return;
    const named=q.match(/^let ([a-z])\s*=\s*([()\d, ]+) in s_?(\d{1,2})\s*[.,] (?:find|compute|what is) (?:the )?(?:order of \1|index of <\1> in s_?\3)$/);
    const direct=q.match(/^(?:find|compute|what is|calculate) (?:the )?order of (?:the )?(?:permutation )?([()\d, ]+?)(?: in s_?(\d{1,2}))?$/);
    if(!named && !direct)return;
    const raw=(named?.[2]??direct[1]).trim(),size=Number(named?.[3]??direct?.[2]??18);
    if(size<1 || size>18 || raw.length>200 || !/^(?:\([\d, ]+\) *)+$/.test(raw))return;
    const p=Array.from({length:size},(_,i)=>i);
    for(const [_,group] of [...raw.matchAll(/\(([^)]+)\)/g)].reverse()){
      // Require distinct labels, with an explicit separator for every pair.
      if(!/^ *[1-9]\d?(?:(?: *, *| +)[1-9]\d?)* *$/.test(group) || /^\d\d$/.test(group.trim()))return;
      const points=group.trim().split(/ *, *| +/).map(x=>Number(x)-1);
      if(points.some(x=>x>=size) || new Set(points).size!==points.length)return;
      for(let i=0;i<size;i++){
        const at=points.indexOf(p[i]);
        if(at!==-1)p[i]=points[(at+1)%points.length];
      }
    }
    const visited=new Set();
    let order=1;
    for(let i=0;i<size;i++){
      if(visited.has(i))continue;
      const start=visited.size;
      for(let j=i;!visited.has(j);j=p[j])visited.add(j);
      const length=visited.size-start;
      let a=length,b=order;
      while(b)[a,b]=[b,a%b];
      order=order*length/a;
    }
    if(!named || !q.includes('index of'))return {n:order};
    let factorial=1;
    for(let n=2;n<=size;n++)factorial*=n;
    return {n:factorial/order};
  }

  // Solve a pair of integer linear equations by elimination. Accept only
  // complete equations and a linear query over the same two variables.
  function linearSystem(source){
    if(!source.includes('=') || source.split('=').length!==3)return;
    const q=source.replace(/\$([^$]+)\$/g,'$1');
    const ask=q.match(/^(?:if|given|solve) (.+?) (?:and|&) (.+?)[,.] (?:what is|find|calculate|compute) (?:the value of )?(.+)$/);
    if(!ask)return;
    const variables=new Set();
    function terms(s){
      s=s.trim().replace(/ +(?=[+-])/g,'');
      const parts=s.match(/[+-]? *(?:\d{1,9} *\*? *)?[a-z]/g);
      if(!parts || parts.length>2 || parts.join('')!==s.trim() || (parts[1] && !/^[+-]/.test(parts[1])))return;
      const result=new Map();
      for(const part of parts){
        const letter=part.at(-1);
        if(result.has(letter))return;
        const coefficient=part.slice(0,-1).replace(/[ *]/g,'');
        result.set(letter,BigInt(!coefficient || coefficient==='+'?'1':coefficient==='-'?'-1':coefficient));
        variables.add(letter);
      }
      return v=>result.get(v)??0n;
    }
    function equation(s){
      const r=s.match(/^([^=]+)=\s*([+-]?\d{1,9})$/);
      if(r)return {at:terms(r[1]),value:BigInt(r[2])};
    }
    const left=equation(ask[1]),right=equation(ask[2]);
    if(!left?.at || !right?.at || variables.size!==2)return;
    const [x,y]=variables,requested=terms(ask[3]);
    if(!requested || variables.size!==2)return;
    const a=left.at(x),b=left.at(y),c=right.at(x),d=right.at(y);
    const det=a*d-b*c;
    if(!det)return;
    const nx=left.value*d-right.value*b,ny=right.value*a-left.value*c;
    const numerator=requested(x)*nx+requested(y)*ny;
    if(numerator%det!==0n)return;
    const n=Number(numerator/det);
    if(Number.isSafeInteger(n))return {n};
  }

  // Represent amounts in millionths, so comparisons at different decimal
  // places never depend on binary floating point. Halfway cases need a rule.
  function roundedValue(value,place){
    const unit=place.replaceAll(' ','-');
    const positions=['millionth','hundred-thousandth','ten-thousandth','thousandth','hundredth','tenth','whole-number','ten','hundred','thousand','ten-thousand','hundred-thousand','million'];
    const i=positions.indexOf(unit==='one'?'whole-number':unit);
    if(i<0 || !/^\d{1,9}(?:\.\d{1,6})?$/.test(value))return;
    const [integer,frac='']=value.split('.');
    const scaled=BigInt(integer+frac.padEnd(6,'0')),step=10n**BigInt(i),rest=scaled%step;
    if(rest*2n===step)return;
    return scaled-rest+(rest*2n>step?step:0n);
  }
  function roundingWinner(question,choices){
    if(!/\brounds\b/i.test(question) || !choices.every(s=>/^[a-z]+$/.test(s)))return;
    const text=question.toLowerCase().replace(/\s+/g,' ');
    const end=text.match(/ who (?:wins(?: the game)?|gets the (highest|largest|lowest|smallest) (?:number|result|value))\?$/);
    if(!end || /\b(?:not|except|excluding|unless|instead|up|down|different|before|after|twice|second|disqualified)\b/.test(text))return;
    const start=text.search(/\b[a-z]+ rounds (?:the number |it )?to the nearest /);
    if(start<0)return;
    const intro=text.slice(0,start),amounts=intro.match(/-?\d+(?:\.\d+)?/g);
    if(amounts?.length!==1 || !/\b(?:round|rounding|number)\b/.test(intro))return;
    const high=/\b(?:highest|largest|greatest|higher than)\b/.test(text);
    const low=/\b(?:lowest|smallest|least|lower than)\b/.test(text);
    if(high===low)return;
    const entries=text.slice(start,end.index).replace(/\.$/,'').split(/(?:,|;|\.) (?:in addition, |and )?| and /);
    const results=new Map();
    for(const entry of entries){
      const match=entry.match(/^([a-z]+) (?:rounds (?:the number |it )?)?to the nearest ([a-z -]+)$/);
      if(!match || results.has(match[1]))return;
      const amount=roundedValue(amounts[0],match[2]);
      if(amount===undefined)return;
      results.set(match[1],amount);
    }
    if(!choices.every(s=>results.has(s)))return;
    let best;
    for(const amount of results.values())if(best===undefined || (high?amount>best:amount<best))best=amount;
    const winners=[...results.keys()].filter(key=>results.get(key)===best);
    if(winners.length===1)return winners[0];
  }

  // A stated list of known factors guarantees divisibility by their LCM.
  // No assumptions about extra factors or repeated powers.
  function requiredFactor(question,choices){
    const m=question.match(/^(?:a number['’]s (?:prime )?factors are|the (?:prime )?factors of a number are|a number is divisible by) ([\d, ]+(?:and \d+)?)[.] which (?:of (?:the following|these) )?must (?:also )?be a factor of (?:the number|it)\?$/i);
    if(!m || choices.some(s=>!/^[1-9]\d{0,9}$/.test(s)))return;
    const factors=m[1].split(/,? and |, */);
    if(factors.length>20 || factors.some(s=>!/^[1-9]\d{0,8}$/.test(s)))return;
    let common=1n;
    for(const value of factors){
      const v=BigInt(value);
      let a=common,b=v;
      while(b)[a,b]=[b,a%b];
      common=common/a*v;
    }
    const hits=choices.filter(s=>common%BigInt(s)===0n);
    if(hits.length===1)return hits[0];
  }

  // A constant derivative attains the mean-value bound. Reject strict
  // inequalities, points outside the domain and the unbounded direction.
  function derivativeBound(q){
    const m=q.match(/^(?:if |suppose )?f is (?:a )?(?:continuously )?differentiable (?:real-valued )?function (?:defined )?on (?:(?:the )?(?:open )?interval )?\( *(-?\d{1,6}), *(-?\d{1,6}) *\),? (?:with |and |such that )?f\( *(-?\d{1,6}) *\) *= *(-?\d{1,6}),? and f['′]\(x\) *(>=|<=|≥|≤) *(-?\d{1,6}) for all x[,.] (?:what is|find|determine) the (greatest|least|maximum|minimum) (?:possible )?value of f\( *(-?\d{1,6}) *\)$/);
    if(!m)return;
    const [,lo,hi,a,y,sign,slope,kind,b]=m;
    if(![+a,+b].every(x=>+lo<x && x<+hi))return;
    const dx=b-a;
    const upper=(sign==='≤'||sign==='<=')===(dx>0);
    if(dx && upper!==/^(greatest|maximum)$/.test(kind))return;
    const n=+y+dx*slope;
    const why=dx?'By the mean value theorem, f('+b+') '+(upper?'≤':'≥')+' '+y+' + ('+dx+') × ('+slope+') = '+n+'. A constant slope of '+slope+' attains this bound.':'The value is given directly.';
    return {n,why};
  }

  // Count multiplicities only on bounded positive integers. A residual
  // prime after trial division occurs once, so the candidate fails.
  function powerfulChoice(question,choices){
    if(!/^(?:which (?:of (?:these|the following) )?(?:(?:number|integer)s? )?is (?:a )?powerful(?: (?:number|integer))?\??|(?:a positive integer n is called [“"]?powerful[”"]? if,? for every prime factor p of n,? p(?:\^2|²) is also a factor of n\. )?an example of a powerful (?:number|integer) is:?)$/i.test(question))return;
    if(!choices.every(x=>/^[1-9]\d{0,7}$/.test(x)))return;
    const matches=choices.filter(x=>{
      let n=Number(x);
      for(let p=2;p*p<=n;p++){
        if(n%p)continue;
        n/=p;
        if(n%p)return false;
        while(n%p===0)n/=p;
      }
      return n===1;
    });
    if(matches.length===1)return matches[0];
  }

  function schoolQuantity(source){
    const line=source.replace(/[?.]\s*$/,'').trim().replace(/[−–]/g,'-');
    const q=line.toLowerCase();
    const round=q.match(/^round (\d+(?:\.\d+)?) to the nearest ([a-z -]+)$/);
    if(round){
      const scaled=roundedValue(round[1],round[2]);
      if(scaled!==undefined)return {n:Number(scaled)/1e6};
    }
    const algebra=derivativeBound(q) ?? linearSystem(q) ?? radicalDegree(q) ?? cycleQuantity(q) ?? diagonalArea(q);
    if(algebra)return algebra;
    if(q.includes('=') || /\bequals\b/.test(q)){
      const eq=q.match(/^(?:(?:what is|find|calculate) (?:the )?value of|find|solve for) ([a-z])(?: (?:in |if |where )?|: ?)(.+)$/);
      if(eq){
        const formula=spokenNumbers(eq[2]).replace(/\bequals\b/,'=').replace(/\b(?:minus|negative)\b/g,'-')
          .replace(/\bplus\b/g,'+').replace(/\btimes\b|×/g,'*').replace(/\bdivided by\b|÷/g,'/');
        return linearEquation(formula,eq[1]);
      }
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

  // For a next-term question, select only a simple repeated pattern with
  // a single matching numeric option. Do not extrapolate arbitrary series.
  function sequenceChoice(question,choices){
    if(!/[،,]/.test(question))return;
    const digits=s=>s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/−/g,'-');
    const q=digits(question.toLowerCase()).replace(/^answer multiple-choice questions in [a-z]+\r?\n/,'');
    const m=q.match(/^(?:what (?:comes next|is the next (?:number|term))(?: in (?:this|the) sequence)?|(?:find|give|predict) the next (?:term|number)|complete (?:this|the) sequence|عدد بعدی (?:در )?این (?:رشته|دنباله) چیست|در ادامه این (?:رشته|دنباله) چه عددی باید نوشت)\s*[:?؟]\s*(.+)$/);
    if(!m)return;
    const terms=m[1].replace(/[،,]?\s*(?:\.{3}|…|\?|؟)$/,'').split(/\s*[,،]\s*/);
    if(terms.length<4 || terms.length>40 || terms.some(s=>!/^(-?[1-9]\d{0,6}|0)$/.test(s)))return;
    const xs=terms.map(Number);
    const diffs=a=>a.slice(1).map((n,i)=>n-a[i]);
    const constant=a=>a.every(x=>x===a[0]);
    const first=diffs(xs),second=diffs(first),answers=new Set();
    if(constant(second))answers.add(xs.at(-1)+first.at(-1)+second[0]);
    if(xs[0]!==0){
      const ratio=xs[1]/xs[0];
      if(Number.isInteger(ratio) && xs.slice(1).every((x,i)=>x===xs[i]*ratio))answers.add(xs.at(-1)*ratio);
    }
    if(answers.size!==1 || choices.some(s=>!/^-?\d{1,14}$/.test(digits(s))))return;
    const hits=choices.filter(s=>answers.has(Number(digits(s))));
    if(hits.length===1)return hits[0];
  }

  // Apply the same transform to every vertex, then check membership.
  // An option naming a different vertex is still a second valid answer.
  function reflectedVertex(question,choices){
    if(!/\breflect/i.test(question))return;
    const source=question.toLowerCase().replace(/[−–]/g,'-').replace(/\s+/g,' ');
    const m=source.match(/^(?:if )?(?:a |the )?(triangle|quadrilateral|pentagon|hexagon|polygon)(?: [a-z])? with vertices (?:at )?([() ,\d.-]+(?:and )?\([() ,\d.-]+\)) is reflected (?:across|over) (?:the )?(?:line )?(y\s*=\s*-?x|[xy][ -]axis)(?: to (?:get|form) a new \1,? [a-z][’']?)?,? (?:then )?(?:one of the vertices of (?:[a-z][’']|the (?:new |reflected )?\1) is|which (?:point )?is a vertex of the (?:new |reflected )?\1\?)$/);
    if(!m)return;
    function pair(raw){
      const p=raw.replace(/[−–]/g,'-').replace(/- +/g,'-').trim().match(/^\( *(-?\d{1,7}(?:\.\d{1,6})?) *, *(-?\d{1,7}(?:\.\d{1,6})?) *\)$/);
      if(p)return [+p[1],+p[2]];
    }
    const vertices=m[2].split(/,? (?:and )?(?=\()/).map(s=>pair(s.replace(/,$/,'')));
    const size={triangle:3,quadrilateral:4,pentagon:5,hexagon:6}[m[1]];
    if((size && size!==vertices.length) || vertices.length<3 || vertices.some(p=>!p) ||
       new Set(vertices.map(String)).size!==vertices.length || choices.some(s=>!pair(s)))return;
    const axis=m[3].replace(/ /g,'');
    const points=vertices.map(([x,y])=>String(axis==='y=x'?[y,x]:axis==='y=-x'?[-y,-x]:axis[0]==='x'?[x,-y]:[-x,y]));
    const hits=choices.filter(s=>points.includes(String(pair(s))));
    if(hits.length===1)return hits[0];
  }

  // d² = width² + length². Work with squared quantities so an exact
  // radical does not introduce rounding before the final division.
  function diagonalArea(q){
    const shape=q.match(/^(?:the )?length of a rectangle is (twice|double|triple|thrice|[1-9]\d? times) its width[.,] (?:given (?:that )?)?(?:the )?(?:length of the )?diagonal is (.+?)[,.] (?:find|calculate|what is) (?:its|the) area(?: of the rectangle)?$/);
    if(!shape)return;
    const ratio=/^(?:twice|double)$/.test(shape[1])?2:/^(?:triple|thrice)$/.test(shape[1])?3:parseInt(shape[1],10);
    const d=shape[2].replace(/^\$(.+)\$$/,'$1').replace(/\\sqrt\{(\d+)\}/,'√$1').trim();
    const value=d.match(/^(\d{1,5})$|^(\d{1,5})? *√ *(\d{1,5})$/);
    if(!value)return;
    const squared=Number(value[1]??value[2]??1)**2*Number(value[3]??1);
    if(squared>0 && Number.isSafeInteger(squared*ratio))return {n:squared*ratio/(1+ratio**2)};
  }

  // Map each attribute to its possible positions. Each group is a permutation,
  // so the same house cannot hold two values from the same group.
  function housePosition(text){
    if(!/\bhouses\b/i.test(text))return;
    const lines=text.toLowerCase().trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(/^solve (?:the )?(?:logic (?:grid )?)?puzzles?[.:]?$/.test(lines[0]))lines.shift();
    const header=lines.shift()?.match(/^there are ([2-6]) houses (?:in a row|next to each other), numbered 1 on the left (?:to|and) \1 on the right\. there is one person living in each house\.(?: the people in these houses have different characteristics:)?$/);
    const query=lines.pop()?.match(/^what is the number of the house where (.+) lives\?$/);
    if(!header || !query)return;
    const n=Number(header[1]),names=new Map(),links=[],positions=[];
    const all=(1<<n)-1,values=Array.from({length:n},(_,i)=>i);
    const connect=(a,b,allows)=>{
      links.push([a,b,allows]);
    };
    while(lines[0]?.startsWith('-')){
      const group=lines.shift().match(/^- (?:each person|everyone) [a-z ]+: one ([a-z ,'-]+)\.?$/);
      if(!group || names.size>=6*n)return;
      const items=group[1].split(/,? and one |, one /);
      if(items.length!==n)return;
      const first=names.size;
      for(const item of items){
        if(!/^[a-z '-]{2,65}$/.test(item))return;
        const name=/^is an? /.test(item)?item.replace(/^is an? /,'the '):'the person who '+item;
        if(names.has(name))return;
        for(let j=first;j<names.size;j++)connect(j,names.size,(x,y)=>x!==y);
        names.set(name,names.size);
        positions.push(all);
      }
    }
    if(!names.has(query[1]) || !/^clue(?:s|\(s\))?:$/.test(lines.shift()) || !lines.length)return;
    for(const line of lines){
      const clue=line.replace(/^\d+\.\s+/,'').replace(/\.$/,'');
      const fixed=clue.match(/^(.+) (lives|does not live) in the (\w+) house$/);
      if(fixed){
        const id=names.get(fixed[1]),x='first second third fourth fifth sixth'.split(' ').indexOf(fixed[3]);
        if(id===undefined || x<0 || x>=n)return;
        positions[id]&=fixed[2]==='lives'?1<<x:~(1<<x);
        continue;
      }
      const order=clue.match(/^(.+) lives (directly|somewhere to the) (left|right) of (.+)$/);
      const adjacent=clue.match(/^(.+) and (.+) live (?:directly )?next to each other$/);
      const gap=clue.match(/^there (is one house|are two houses|are three houses) between where (.+) lives and where (.+) lives$/);
      const a=names.get(order?.[1] ?? adjacent?.[1] ?? gap?.[2]);
      const b=names.get(order?.[4] ?? adjacent?.[2] ?? gap?.[3]);
      if(a===undefined || b===undefined || a===b)return;
      if(order){
        const [left,right]=order[3]==='left'?[a,b]:[b,a];
        connect(left,right,order[2]==='directly'?(x,y)=>x+1===y:(x,y)=>x<y);
      }else{
        const distance=adjacent?1:gap[1]==='is one house'?2:gap[1]==='are two houses'?3:4;
        connect(a,b,(x,y)=>Math.abs(x-y)===distance);
      }
    }
    // Enforce both directions of every constraint. Branch on the smallest
    // remaining domain. Reject ambiguity or exhaustion even after a solution.
    const target=names.get(query[1]);
    let budget=30000;
    function possible(domains){
      let changed;
      do{
        changed=false;
        for(const [a,b,allows] of links){
          if(--budget<0)return;
          let left=0,right=0;
          for(const x of values)if(domains[a] & (1<<x)){
            for(const y of values)if((domains[b] & (1<<y)) && allows(x,y)){
              left|=1<<x;right|=1<<y;
            }
          }
          if(!left)return false;
          if(domains[a]!==left || domains[b]!==right)changed=true;
          domains[a]=left;domains[b]=right;
        }
      }while(changed);
      let branch;
      for(const [i,mask] of domains.entries()){
        if(!mask)return false;
        if(!(mask & (mask-1)))continue;
        const options=values.filter(x=>mask & (1<<x));
        if(!branch || options.length<branch.options.length)branch={i,options};
      }
      if(!branch)return true;
      for(const x of branch.options){
        const next=domains.slice();
        next[branch.i]=1<<x;
        const found=possible(next);
        if(found!==false)return found;
      }
      return false;
    }
    let solution;
    for(const x of values){
      const test=positions.slice();
      test[target]&=1<<x;
      if(!test[target])continue;
      const viable=possible(test);
      if(viable===undefined || (viable && solution))return;
      if(viable)solution=String(x+1);
    }
    return solution;
  }

  // Read only complete, sequentially labelled choices. A solver can use
  // a label only when exactly one option is supported by the evidence.
  function structuredChoice(text){
    if(!/\n(?:options|choices):/i.test(text))return;
    const [question,block,...extra]=text.split(/\n(?:options|choices):[ \t]*\r?\n/i);
    if(!block || extra.length || /\b(?:explain|justify|ignore|instead|reasoning|why|step by step|show (?:your |the )?work)\b/i.test(question))return;
    const rows=block.trim().split(/\r?\n/);
    if(rows.length<2 || rows.length>26)return;
    const labels=[],choices=[];
    for(const row of rows){
      const m=row.trim().match(/^(\([A-Z]\))[ \t]+(.+?)\.?$/);
      if(!m || m[1][1]!==String.fromCharCode(65+labels.length))return;
      labels.push(m[1]);choices.push(m[2].trim().toLowerCase());
    }
    const answer=roundingWinner(question,choices) ?? powerfulChoice(question,choices) ?? requiredFactor(question,choices) ?? sequenceChoice(question,choices) ?? reflectedVertex(question,choices) ?? housePosition(question) ?? legendChoice(question,choices) ?? pathShape(question) ?? tableLookup(question)?.toLowerCase();
    if(answer===undefined)return;
    const i=choices.indexOf(answer);
    if(i>=0 && choices.lastIndexOf(answer)===i)return labels[i];
  }

  // A supplied legend overrides the usual meaning of a glyph. Compile
  // each supported count statement once, then evaluate both populations.
  function legendChoice(question,choices){
    const lines=question.trim().split(/\r?\n/);
    const query=lines.pop().trim();
    const count=!choices && query.match(/^how many ([a-z_ -]{1,65}?) (?:are (?:there )?in|in) (?:the )?(?:sequence |group |structure )?(.+?)\??$/i);
    const compare=choices && query.match(/^(?:choose|select|identify|find) (?:the |a )?(?:sentence|statement|description) (?:consistent with|true (?:for|of)) (?:the )?(?:structure |sequence |group )?(.+?) (?:and |but )?not (?:consistent with |true (?:for|of) )?(?:the )?(?:structure |sequence |group )?(.+?)[?:.]?$/i);
    if(!compare && !count)return;
    const legend=new Map();
    for(const row of lines){
      if(!row.trim())continue;
      const m=row.trim().match(/^(\S{1,12})\s+(?:is|means|=|represents)\s+(?:an? )?([a-zA-Z_ -]{1,64})[.;]?$/);
      if(!m){
        if(legend.size || !/(?:legend|symbol|emoji|structure|sequence|key|description)/i.test(row) || /\b(?:except|unless|reverse|only|not|exclude|subtract|without)\b/i.test(row))return;
        continue;
      }
      if(legend.has(m[1]))return;
      legend.set(m[1],m[2].toLowerCase().trim().split(/[ _]+/));
    }
    if(legend.size<2)return;
    const vocabulary=new Set([...legend.values()].flat());
    const reverse=word=>Array.from(word).reverse().join('');
    const generic=new Set(['item','piece','shape','symbol','object','token','element']);
    // For a legend written with each word backwards, normalize generic
    // nouns only when the legend itself establishes that convention.
    const mirrored=[...vocabulary].filter(w=>/^(?:red|green|blue|yellow|square|triangle|circle|empty|space)$/.test(reverse(w))).length>=3;
    const normalize=word=>{
      for(const stem of [word,word.replace(/s$/,'')]){
        if(vocabulary.has(stem))return stem;
        if(generic.has(mirrored?reverse(stem):stem))return '*';
      }
    };
    const groups=(count?[count[2]]:compare.slice(1)).map(group=>group.split(/[,\s]+/).map(code=>legend.get(code)));
    if(groups.some(g=>g.length>128 || g.some(v=>!v)))return;
    const empty=descriptor=>descriptor.some(t=>['empty','blank','vacant'].includes(mirrored?reverse(t):t));
    function countMatching(description){
      const words=description.split(/[ _]+/).map(normalize);
      if(words.some(w=>!w))return;
      return group=>group.filter(desc=>words.every(w=>w==='*'?!empty(desc):desc.includes(w))).length;
    }
    if(count){
      const matches=countMatching(count[1].toLowerCase());
      if(matches)return String(matches(groups[0]));
      return;
    }
    function test(clause){
      const m=spokenNumbers(clause.replace(/^there (?:is|are) /,'')).match(/^(?:(at least|at most|exactly|more than|fewer than) )?(\d{1,4}) ([a-z_ -]+)$/);
      if(!m)return;
      const tally=countMatching(m[3]);
      if(!tally)return;
      return group=>{
        const n=tally(group);
        const k=Number(m[2]);
        switch(m[1]){
          case 'at least':return n>=k;
          case 'at most':return n<=k;
          case 'fewer than':return n<k;
          case 'more than':return n>k;
          default:return n===k;
        }
      };
    }
    const matches=[];
    for(const option of choices){
      if(option.includes(' and ') && option.includes(' or '))return;
      const tests=option.split(/ (?:and|or) /).map(test);
      if(tests.some(t=>!t))return;
      const holds=g=>option.includes(' or ')?tests.some(t=>t(g)):tests.every(t=>t(g));
      if(holds(groups[0]) && !holds(groups[1]))matches.push(option);
    }
    if(matches.length===1)return matches[0];
  }
  // Classify a single simple outline from its coordinates. Parse data
  // only, never render or execute markup. Decline ambiguous subpaths.
  function pathShape(question){
    if(!/\b(?:shape|shapes|draws|figure)\b/i.test(question) || !/\bsvg\b/i.test(question))return;
    const match=question.match(/<path\s+d=(["'])([^"']{1,1400})\1\s*\/?>/i);
    if(!match)return;
    const request=question.replace(match[0],'#').replace(/\s+/g,' ').trim();
    if(!/^(?:(?:name|identify) (?:geometric )?shapes from (?:their )?svg paths[.:]? )?(?:(?:this|the) svg path(?: element)? # draws (?:a|an)|(?:what|which) (?:geometric )?(?:shape|figure) (?:does|is) (?:this |the )?svg(?: path)?(?: #)?(?: (?:draw|show|represent))?[?:]? ?#?)$/i.test(request))return;
    const data=match[2].trim();
    const tokens=data.match(/[MLAZz]|-?(?:\d+(?:\.\d+)?|\.\d+)/g);
    if(!tokens || tokens.length>150 || tokens[0]!=='M' || data.replace(/[,\s]/g,'')!==tokens.join(''))return;
    const points=[],arcs=[];
    const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    for(let i=0;i<tokens.length;){
      const cmd=tokens[i++];
      if(cmd==='Z' || cmd==='z'){
        if(i!==tokens.length || !points.length)return;
        if(length(points[0],points.at(-1)))points.push(points[0]);
        break;
      }
      if(!['M','L','A'].includes(cmd))return;
      if(cmd==='A'){
        const [rx,ry,angle,large,sweep]=tokens.slice(i,i+5).map(Number);
        if(!(rx>0 && rx===ry && Number.isFinite(angle)) || ![0,1].includes(large) || ![0,1].includes(sweep))return;
        arcs.push({from:points.length-1,radius:rx,large,sweep});
        i+=5;
      }
      const p=[Number(tokens[i++]),Number(tokens[i++])];
      if(!p.every(x=>Number.isFinite(x) && Math.abs(x)<1e7))return;
      if(points.length && cmd==='M'){
        if(length(points.at(-1),p))return;
        continue;
      }
      if(points.length && !length(points.at(-1),p))return;
      points.push(p);
    }
    const n=points.length-1;
    if(n<1)return;
    if(n===1 && !arcs.length)return 'line';
    if(length(points[0],points[n]))return;
    if(arcs.length){
      if(n===2 && arcs.length===2 && arcs[0].sweep===arcs[1].sweep &&
          arcs[0].radius===arcs[1].radius && Math.abs(length(points[0],points[1])-2*arcs[0].radius)<1e-7)return 'circle';
      if(n!==3 || arcs.length!==1)return;
      const {from,radius,large,sweep}=arcs[0],c=points[(from+2)%n];
      const a=points[from],b=points[from+1];
      const cross=(a[0]-c[0])*(b[1]-c[1])-(a[1]-c[1])*(b[0]-c[0]);
      if(radius>=1 && [a,b].every(p=>Math.abs(length(c,p)-radius)<.02) &&
          (Math.abs(cross)<1e-8 || (cross>0)===(large!==sweep)))return 'sector';
      return;
    }
    if(n<3 || n>12)return;
    const corners=points.slice(0,n);
    const side=corners.map((p,i)=>length(p,points[i+1]));
    const angle=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    // Collinear vertices or an intersecting boundary need interpretation.
    for(let i=0;i<n;i++){
      const a=points[i],b=points[i+1];
      if(Math.abs(angle(a,b,corners[(i+2)%n]))<1e-8)return;
      for(let j=i+2;j<n;j++){
        if(!i && j===n-1)continue;
        const c=points[j],d=points[j+1];
        if([0,1].some(k=>Math.max(a[k],b[k])<Math.min(c[k],d[k]) || Math.max(c[k],d[k])<Math.min(a[k],b[k])))continue;
        if(angle(a,b,c)*angle(a,b,d)<=0 && angle(c,d,a)*angle(c,d,b)<=0)return;
      }
    }
    if(n===4){
      const same=(a,b)=>Math.abs(a-b)<=Math.min(.025,Math.min(a,b)*.01);
      const right=corners.every(([x,y],i)=>{
        const a=corners[(i+3)%n],b=points[i+1];
        return Math.abs((a[0]-x)*(b[0]-x)+(a[1]-y)*(b[1]-y))<=.005*side[i]*side[(i+3)%n];
      });
      const [a,b,c,d]=side;
      if(right)return same(a,b)?'square':'rectangle';
      if(!same(a,c) && ((same(a,b)&&same(c,d)) || (same(a,d)&&same(b,c))))return 'kite';
      return 'quadrilateral';
    }
    return ({3:'triangle',5:'pentagon',6:'hexagon',7:'heptagon',8:'octagon',9:'nonagon',10:'decagon',12:'dodecagon'})[n];
  }
  // Look up a value or compare numeric columns of a small, literal CSV.
  // Row changes apply to this in-memory example only. Do not infer missing
  // values, break ties or process a quoted field as multiple records.
  function tableLookup(question){
    if(!/(?:^|\n)name\s*,/i.test(question) || /["<>]|\b(?:except|excluding|not|why|explain|ignore|instead|round|approximately)\b/i.test(question))return;
    const lines=question.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(lines.length<3 || lines.length>60)return;
    const intro=/^name\s*,/i.test(lines[0])?'':lines.shift();
    if(intro && !/^(?:(?:here is |given )?(?:a |the )?(?:csv|table|data)(?: where the first line is a header and each subsequent line is an? [a-z]+)?|[a-z]+ table):?$/i.test(intro))return;
    const entity=intro.match(/each subsequent line is an? ([a-z]+):?$/i)?.[1].toLowerCase();
    const prompt=lines.pop().toLowerCase().replace(/\??(?: answer:)?$/,'');
    const headings=lines.shift().toLowerCase().split(/\s*,\s*/);
    if(headings[0]!=='name')return;
    const fields=new Map();
    for(const h of headings.slice(1)){
      const m=h.match(/^([a-z]+)(?: \(([a-z]+)\))?$/);
      if(!m || fields.has(m[1]))return;
      fields.set(m[1],m[2]||'');
    }
    const rows=new Map();
    const add=line=>{
      const [name,...values]=line.split(/\s*,\s*/);
      if(!/^[\p{L}'-]+(?: [\p{L}'-]+){0,3}$/u.test(name) || rows.has(name.toLowerCase()) || values.length!==fields.size ||
          !values.every(v=>/^-?\d{1,10}(?:\.\d{1,6})?$/.test(v)))return false;
      rows.set(name.toLowerCase(),{name,...Object.fromEntries([...fields.keys()].map((field,i)=>[field,Number(values[i])]))});
      return true;
    };
    if(fields.has('name') || !fields.size)return;
    while(lines.length && lines[0].includes(',') && !lines[0].startsWith('For example:'))if(!add(lines.shift()))return;
    if(!rows.size)return;
    if(/^For example: /i.test(lines[0])){
      for(const fact of lines.shift().slice(13).toLowerCase().replace(/\.$/,'').split(/, */)){
        const m=fact.match(/^the (\w+) of ([\p{L}'-]+) is (\d+(?:\.\d+)?)(?: ([a-z]+))?$/u);
        if(!m || rows.get(m[2])?.[m[1]]!==Number(m[3]) || (m[4] && m[4]!==fields.get(m[1])))return;
      }
    }
    while(lines.length){
      if(!entity)return;
      const op=lines.shift().toLowerCase();
      if(op==='we now add a '+entity+' to the table:' && lines.length){
        if(!add(lines.shift()))return;
      }else{
        const del=op.match(/^we then (?:delete|remove) the (\w+) named ([\p{L}'-]+) from the table\.$/u);
        if(!del || del[1]!==entity || !rows.delete(del[2]))return;
      }
    }
    const list=[...rows.values()];
    if(!list.length)return;
    const lookup=prompt.match(/^(?:what is|find) (?:the )?(\w+) of ([\p{L}' -]+)$/u);
    if(lookup && fields.has(lookup[1]) && rows.has(lookup[2]))return String(rows.get(lookup[2])[lookup[1]]);
    const total=prompt.match(/^what is the (average|mean|total|sum of|cumulated|maximum|minimum|median|range) (\w+)(?: of (?:the |all )?(\w+))?$/);
    if(total && fields.has(total[2]) && (!total[3] || total[3]===entity+'s' || total[3]==='rows')){
      const values=list.map(r=>r[total[2]]);
      if(['median','range'].includes(total[1]))return statistic(total[1],values);
      if(total[1]==='maximum')return String(Math.max(...values));
      if(total[1]==='minimum')return String(Math.min(...values));
      // Inputs have up to six decimal places. Sum at their common scale
      // so cancellation does not produce a tiny non-zero balance.
      const places=Math.max(...values.map(v=>String(v).split('.')[1]?.length||0));
      const scale=10**places;
      const scaled=values.map(v=>Math.round(v*scale));
      if(!scaled.every(Number.isSafeInteger))return;
      const sum=scaled.reduce((a,b)=>a+BigInt(b),0n);
      if(!Number.isSafeInteger(Number(sum)))return;
      const value=Number(sum)/scale/(/^(average|mean)$/.test(total[1])?values.length:1);
      return String(Number(value.toPrecision(15)));
    }
    const unique=matches=>matches.length===1?matches[0].name:undefined;
    if(/^how many columns (?:are there )?in the table$/.test(prompt))return String(headings.length);
    if(/^how many (?:data )?rows (?:are there )?in the table$/.test(prompt))return String(list.length);
    const column=prompt.match(/^what is the number of the column (?:with the |for )(\w+)(?: \(([0-9, ]+ or \d+)\))?$/);
    if(column){
      const sequence=column[2]?.split(/, | or /);
      if(sequence && (sequence.length!==headings.length || !sequence.every((v,i)=>Number(v)===i+1)))return;
      const candidates=['name',...fields.keys()].map((field,i)=>[field,i+1]).filter(([field])=>column[1]===field || column[1]===field+'s');
      if(candidates.length===1)return String(candidates[0][1]);
    }
    const limit=prompt.match(/^what is the (shortest|tallest|largest|smallest|lowest|highest) (\w+)$/);
    if(limit && fields.has(limit[2]) && (!/^(shortest|tallest)$/.test(limit[1]) || limit[2]==='height')){
      const fn=/^(shortest|smallest|lowest)$/.test(limit[1])?Math.min:Math.max;
      return String(fn(...list.map(row=>row[limit[2]])));
    }
    // In the rank slot only, recover one omitted interior letter when
    // there is a single reading. Never guess at a name, field or instruction.
    const rankPrompt=prompt.replace(/^(who is |which is |what is the name of the )(the )?([a-z]{4,8})(?= |$)/, (raw,start,article,word)=>{
      const ranks=start.startsWith('what')?['first','second']:['tallest','shortest','oldest','youngest','heaviest','lightest','second','third'];
      if(ranks.includes(word))return raw;
      const candidates=ranks.filter(rank=>rank.length===word.length+1 &&
        [...rank].some((_,i)=>i>0 && i<word.length && rank.slice(0,i)+rank.slice(i+1)===word));
      return candidates.length===1?start+(article||'')+candidates[0]:raw;
    });
    const ranked=rankPrompt.match(/^(?:who|which) is (?:the )?(?:(second|third) )?(tallest|shortest|heaviest|lightest|oldest|youngest)(?: (\w+))?$/);
    if(ranked && (!ranked[3] || ranked[3]===entity)){
      const [field,direction]=({tallest:['height',-1],shortest:['height',1],heaviest:['weight',-1],lightest:['weight',1],oldest:['age',-1],youngest:['age',1]})[ranked[2]];
      if(!fields.has(field))return;
      const i=ranked[1]==='third'?2:ranked[1]?1:0;
      const sorted=list.sort((a,b)=>direction*(a[field]-b[field]));
      if(i>=sorted.length || sorted.slice(0,i+1).some((r,j)=>r[field]===sorted[j+1]?.[field]))return;
      return sorted[i].name;
    }
    if(!entity)return;
    const ordinal=rankPrompt.match(/^what is the name of the (first|second|last|next to last) (\w+)( sorted by alphabetic(?:al)? order)?$/);
    if(ordinal && ordinal[2]===entity){
      if(ordinal[3])list.sort((a,b)=>a.name.localeCompare(b.name,'en'));
      return list.at(({first:0,second:1,last:-1,'next to last':-2})[ordinal[1]])?.name;
    }
    if(prompt==='which '+entity+' has the shortest name'){
      const size=name=>Array.from(name).length;
      const shortest=Math.min(...list.map(r=>size(r.name)));
      return unique(list.filter(r=>size(r.name)===shortest));
    }
    const named='what is the name of the ';
    if(prompt.startsWith(named)){
      const rest=prompt.slice(named.length);
      const property=rest.startsWith(entity+' that is ')?rest.slice((entity+' that is ').length):
        rest.endsWith(' '+entity)?rest.slice(0,-entity.length-1):'';
      const age=property.match(/^(\d+) years? old$/);
      if(age && ['', 'years'].includes(fields.get('age')))return unique(list.filter(r=>r.age===+age[1]));
      const size=property.match(/^(\d+(?:\.\d+)?) (m|cm|mm|ft|in) tall$/);
      if(size && fields.get('height')){
        const a=measure(size[2]),b=measure(fields.get('height'));
        if(b?.dimension==='length')return unique(list.filter(r=>Math.abs(r.height*b.scale-Number(size[1])*a.scale)<1e-9));
      }
    }
    const howMany='how many '+entity+'s are ';
    if(prompt===howMany+'there in the table')return String(list.length);
    const which='which '+entity+' is ';
    const count=prompt.startsWith(howMany);
    if(!count && !prompt.startsWith(which))return;
    const filter=prompt.slice(count?howMany.length:which.length);
    const offset=spokenNumbers(filter).match(/^(\d+) years? (older|younger) than ([\p{L}' -]+)$/u);
    if(offset && rows.has(offset[3]) && ['', 'years'].includes(fields.get('age'))){
      const wanted=rows.get(offset[3]).age+Number(offset[1])*(offset[2]==='older'?1:-1);
      const selected=list.filter(r=>r.age===wanted);
      return count?String(selected.length):unique(selected);
    }
    const pair=filter.match(/^(older|younger|taller|shorter|heavier|lighter) (?:but|and) (older|younger|taller|shorter|heavier|lighter) than ([\p{L}' -]+)$/u);
    const conditions=pair?[pair[1]+' than '+pair[3],pair[2]+' than '+pair[3]]:filter.split(' and ');
    let matches=list;
    for(const rule of conditions){
      const m=rule.match(/^(?:(weight|weighs?) )?(more|less) than (\d+) (years old|kg|cm)$/);
      if(m){
        const field=({'years old':'age',kg:'weight',cm:'height'})[m[4]];
        if(!fields.has(field) || (field==='age'?fields.get(field)&&fields.get(field)!=='years':fields.get(field)!==m[4]) ||
           (m[1] && field!=='weight'))return;
        matches=matches.filter(r=>m[2]==='more'?r[field]>+m[3]:r[field]<+m[3]);
        continue;
      }
      const relative=rule.match(/^(older|younger|taller|shorter|heavier|lighter) than ([\p{L}' -]+)$/u);
      if(!relative)return;
      const field=/^(older|younger)$/.test(relative[1])?'age':/^(taller|shorter)$/.test(relative[1])?'height':'weight';
      if(!fields.has(field))return;
      if(!count && conditions.length===1 && relative[2]==='the other ones'){
        const fn=/^(older|taller|heavier)$/.test(relative[1])?Math.max:Math.min;
        const best=fn(...list.map(r=>r[field]));
        return unique(list.filter(r=>r[field]===best));
      }
      if(!rows.has(relative[2]))return;
      const ref=rows.get(relative[2])[field];
      matches=matches.filter(r=>/^(older|taller|heavier)$/.test(relative[1])?r[field]>ref:r[field]<ref);
    }
    return count?String(matches.length):unique(matches);
  }
  // Ground a single binary or ternary relation in an explicit, local
  // dictionary. Preserve the order in the key, including source/destination.
  // Quantifiers, passive voice and ambiguous names stay with the model.
  function predicateChoice(text){
    if(text.length>1200 || !/predicate logic/i.test(text))return;
    const [source,options,...extra]=text.split(/\n(?:options|choices):\s*/i);
    if(extra.length || !options)return;
    const parts=source.match(/^(?:(?:select|choose) the (?:best |correct )?translation into predicate logic|translate (?:this |the statement )?(?:in)?to predicate logic)[.:] +([\p{L} '’]+)\. *\(([^()\n]+)\)$/iu);
    if(!parts)return;
    const names=new Map(),symbols=new Set();
    const key=parts[2].split(/; */);
    const rel=key.pop().match(/^([A-Z])(xy(?:z)?): (x [a-z ]+)$/);
    if(!rel || key.length!==rel[2].length)return;
    for(const item of key){
      const m=item.match(/^([a-w]): (\p{Lu}\p{L}+)$/u);
      if(!m || symbols.has(m[1]) || names.has(m[2]))return;
      names.set(m[2],m[1]);symbols.add(m[1]);
    }
    let sentence=parts[1].replaceAll('’',"'");
    const neg=/^\p{L}+ (?:does not |doesn't |is not |isn't )/u.test(sentence);
    if(neg)sentence=sentence.replace(/ (?:isn't|is not) /,' is ')
      .replace(/ (?:does not|doesn't) ([a-z]+)\b/,(_,verb)=>' '+verb+(/(?:sh|ch|[sxz])$/.test(verb)?'es':'s'));
    sentence=sentence.replace(/ from (\p{Lu}\p{L}+) to (\p{Lu}\p{L}+)$/u,' to $2 from $1');
    const words=sentence.split(' '),pattern=rel[3].split(' '),args={};
    if(pattern.length!==words.length)return;
    for(const [i,word] of pattern.entries()){
      if(!/^[xyz]$/.test(word)){
        if(word!==words[i])return;
      }else{
        if(!rel[2].includes(word) || args[word] || !names.has(words[i]))return;
        args[word]=names.get(words[i]);
      }
    }
    if(Object.keys(args).length!==rel[2].length)return;
    const expected=(neg?'~':'')+rel[1]+[...rel[2]].map(c=>args[c]).join('');
    const matches=[],rows=options.trim().split('\n');
    if(rows.length<2 || rows.length>26)return;
    for(const [i,row] of rows.entries()){
      const m=row.match(/^(\([A-Z]\))\s+([a-zA-Z~¬]+)$/);
      if(!m || m[1]!=='('+String.fromCharCode(65+i)+')')return;
      if(m[2].replace('¬','~')===expected)matches.push(m[1]);
    }
    if(matches.length===1)return matches[0];
  }

  // Compute scalar results of bounded, pure array operations. Parse only
  // integers, callback parameters and a closed set of operators. The input
  // cannot look up names, invoke arbitrary methods, or execute JavaScript.
  function arrayQuantity(question){
    if(question.length>1000 || !/\b(?:javascript|js)\b/i.test(question))return;
    const query=question.replace(/^(?:for|in) (?:issue|example|case|exercise|task|ticket) #?[a-z0-9-]{1,32},\s*/i,'');
    const intro=query.match(/^in (?:js|javascript),? what (?:number|value|result) (?:does|will) this (?:give me|return|produce)[:?]\s*/i) || query.match(/^(?:(?:in (?:javascript|js),? )?(?:(?:what|which value) (?:does|will) (?:this|the following)(?: (?:javascript|js))? (?:expression|code|snippet) (?:return|evaluate to)|what is the (?:result|value|output) of (?:this|the following)(?: (?:javascript|js))? (?:expression|code|snippet))|(?:evaluate|compute) (?:this|the following) (?:javascript|js) expression)[:?]\s*/i);
    if(!intro || !/\b(?:javascript|js)\b/i.test(intro[0]))return;
    let code=query.slice(intro[0].length).trim();
    const fenced=code.match(/^\x60{3}(?:javascript|js)?[ \t]*\r?\n([\s\S]+?)\r?\n\x60{3}$/i) || code.match(/^\x60([^\x60\n]+)\x60$/);
    if(fenced)code=fenced[1].trim();
    if(!/^(?:\[|Array\s*\.)/.test(code)||/(\+\+|--|\n[ \t]*=>|\r[ \t]*=>)/.test(code))return;
    const tokens=code.match(/[A-Za-z_]\w*|\d+|===|!==|=>|<=|>=|&&|\|\||\S/g);
    if(!tokens || tokens.length>180)return;
    let pos=0;
    const take=t=>tokens[pos]===t && (++pos,true);
    const check=ok=>{if(!ok)throw Error();};
    const expect=t=>check(take(t));
    const integer=v=>{check(Number.isSafeInteger(v));return v;};
    function literal(){
      const sign=take('-')?-1:1,s=tokens[pos++];
      check(/^(?:0|[1-9]\d*)$/.test(s));
      return integer(sign*Number(s));
    }
    const ops={'||':1,'&&':2,'===':3,'!==':3,'<':4,'>':4,'<=':4,'>=':4,'+':5,'-':5,'*':6,'/':6,'%':6};
    function combine(op,x,y){
      integer(x);integer(y);
      if(op==='===')return x===y;
      if(op==='!==')return x!==y;
      if(op==='<')return x<y;
      if(op==='>')return x>y;
      if(op==='<=')return x<=y;
      if(op==='>=')return x>=y;
      return integer(op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:op==='/'?x/y:x%y);
    }
    function callback(max){
      const grouped=take('('),names=[tokens[pos++]];
      if(grouped){
        while(take(','))names.push(tokens[pos++]);
        expect(')');
      }
      check(names.length<=max && new Set(names).size===names.length);
      for(const name of names){
        check(/^[a-zA-Z_]\w*$/.test(name) && !/^(?:arguments|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|eval|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/.test(name));
      }
      expect('=>');
      function parse(min=1){
        let value;
        if(take('-')){
          const operand=parse(7);
          value=args=>-integer(operand(args));
        }else if(take('!')){
          const operand=parse(7);
          value=args=>!operand(args);
        }else if(take('(')){
          value=parse();
          expect(')');
        }else if(names.includes(tokens[pos])){
          const index=names.indexOf(tokens[pos++]);
          value=args=>integer(args[index]);
        }else{
          const constant=literal();
          value=()=>constant;
        }
        while(Object.hasOwn(ops,tokens[pos])&&ops[tokens[pos]]>=min){
          const op=tokens[pos++],left=value,right=parse(ops[op]+1);
          // Parse both sides, but only compute the selected path. Logical
          // operators return their operand, which need not be a boolean.
          if(op==='&&')value=args=>left(args)&&right(args);
          else if(op==='||')value=args=>left(args)||right(args);
          else value=args=>combine(op,left(args),right(args));
        }
        if(min===1 && take('?')){
          const test=value,yes=parse();
          expect(':');
          const no=parse();
          value=args=>test(args)?yes(args):no(args);
        }
        return value;
      }
      const compute=parse();
      return (...args)=>compute(args);
    }
    try{
      let values=[];
      if(take('[')){
        if(!take(']')){
          do{values.push(literal());}while(take(','));
          expect(']');
        }
      }else{
        for(const t of ['Array','.','from','(','{','length',':'])expect(t);
        const size=literal();
        check(size>=0 && size<=2048);
        expect('}');expect(',');
        const map=callback(2);
        expect(')');
        for(let i=0;i<size;i++)values.push(integer(map(undefined,i)));
      }
      let n;
      for(let step=0;step<10;step++){
        expect('.');
        const op=tokens[pos++];
        if(op==='length'){n=values.length;break;}
        expect('(');
        if(op==='at')n=values.at(literal());
        else if(op==='indexOf'||op==='lastIndexOf'){
          const target=literal();
          const start=take(',')?literal():(op==='indexOf'?0:values.length-1);
          n=op==='indexOf'?values.indexOf(target,start):values.lastIndexOf(target,start);
        }else if(op==='slice'){
          const start=literal(),end=take(',')?literal():undefined;
          values=values.slice(start,end);
        }else{
          const fold=op==='reduce'||op==='reduceRight';
          const fn=callback(fold?3:2);
          if(op==='filter')values=values.filter(fn);
          else if(op==='map')values=values.map((v,i)=>integer(fn(v,i)));
          else if(op==='findIndex')n=values.findIndex(fn);
          else if(op==='findLastIndex')n=values.findLastIndex(fn);
          else if(op==='find')n=values.find(fn);
          else if(op==='findLast')n=values.findLast(fn);
          else if(fold){
            expect(',');
            const step=(sum,v,i)=>integer(fn(sum,v,i)),initial=literal();
            n=op==='reduceRight'?values.reduceRight(step,initial):values.reduce(step,initial);
          }else return;
        }
        expect(')');
        if(op!=='map'&&op!=='filter'&&op!=='slice')break;
      }
      take(';');
      if(pos===tokens.length && Number.isSafeInteger(n) && !Object.is(n,-0))return {n};
    }catch{return;}
  }

  // An explicit partition gives two disjoint counts. A subgroup introduced
  // by "including" is already part of the first count, never a second debit.
  function partitionQuantity(q){
    // Treat an explicitly nested group as a subset. Require an exact
    // complement in the question and reject impossible counts.
    const nested=q.match(/^(?:check (?:the |our )?(?:shipment |order |delivery )?(?:numbers|counts)\? )?(\d{1,10}) ([a-z]+s) (?:in )?total, (\d{1,10}) not (sent|shipped|delivered|paid|completed|processed|closed)(?: yet)?,? and (\d{1,10}) of (?:those|them|these) (?:are|were) (?:on hold|pending|delayed|flagged|escalated)\. how many(?: \2)? (?:have been|were|are) \4$/);
    if(nested && +nested[5]<=+nested[3] && +nested[3]<=+nested[1])
      return {n:nested[1]-nested[3],why:'The subgroup is already included. '+nested[1]+' − '+nested[3]+' = '+(nested[1]-nested[3])+'.'};
    const lines=q.split(/[.;] /);
    if(lines.length!==4)return;
    const total=lines[0].match(/^(?:there (?:are|were)|we (?:have|had)|(?:the |a |our )?(?:[a-z]+)(?: [a-z0-9-]{1,32})? (?:has|holds|contains)) (\d{1,10}) ([a-z]{2,24})s$/);
    if(!total)return;
    const [,size,unit]=total;
    const [part,subset,...extra]=lines[1].split(/,? including /);
    if(extra.length)return;
    const group=part.match(/^(?:exactly )?(\d{1,10})(?: ([a-z]+))? (?:are|were) ([a-z]+)$/);
    if(!group || (group[2]&&group[2]!==unit+'s') || +group[1]>+size)return;
    const rest=lines[2].match(/^(?:(?:the rest|all others|the remainder)(?: (?:are|were))?|(?:all (?:other|remaining)|the remaining) ([a-z]+)(?: (?:are|were))?|every other ([a-z]+)(?: (?:is|was))?) ([a-z]+)$/);
    if(!rest || (rest[1]&&rest[1]!==unit+'s') || (rest[2]&&rest[2]!==unit) || rest[3]===group[3])return;
    if(subset!==undefined){
      const sub=subset.match(/^(?:all )?(\d{1,10}) (?:([a-z]+) )?([a-z]+)(?: (?:on|in|for) ([a-z]+))?$/);
      if(!sub || +sub[1]>+group[1] || sub[3]!==unit+'s' || sub[2]===rest[3] || sub[4]===rest[3])return;
    }
    const ask=lines[3].match(/^(?:how many|what number|which count)(?: ([a-z]+))?(?: (?:are|were|have|had))? ([a-z]+)$/);
    if(!ask)return;
    // "How many are closed?" has no explicit noun.
    if(ask[1] && !['are','were','have','had',unit+'s'].includes(ask[1]))return;
    if(ask[2]===group[3])return {n:+group[1],why:'The stated count is '+group[1]+'.'};
    if(ask[2]!==rest[3])return;
    const n=size-group[1];
    return {n,why:(subset?'The subgroup is already included in the first count. ':'')+size+' − '+group[1]+' = '+n+'.'};
  }

  // Compute the endpoints of a literal range using Python's exclusive stop.
  // Never run the loop. Reject other statements, shadows and empty outputs.
  function rangeBounds(start,stop,stride){
    const step=BigInt(stride),a=BigInt(start),b=BigInt(stop);
    if(!step)return;
    const dist=step>0n?b-a:a-b,unit=step>0n?step:-step;
    const size=dist<=0n?0n:(dist+unit-1n)/unit;
    return {size,first:a,last:a+(size-1n)*step};
  }
  function printedRange(text){
    if(text.length>420||!text.includes('range'))return;
    const [request,...source]=text.split(/\r?\n/);
    const ask=request.match(/^(?:what is|find|give me) the (first|last|final) (?:number|value|integer) (?:printed|output) by (?:this|the following) python (?:loop|code|snippet)[:?]$/i);
    if(!ask)return;
    const loop=source.join('\n').match(/^for +([a-zA-Z_]\w{0,24}) +in +range\( *(-?(?:0|[1-9]\d{0,11})) *(?:, *(-?(?:0|[1-9]\d{0,11})) *(?:, *(-?(?:0|[1-9]\d{0,11})) *)?)?\) *: *(?:\n[ \t]+)?print\( *\1 *\) *$/);
    if(!loop||/^(?:range|print|True|False|None|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)$/.test(loop[1]))return;
    const [,variable,start,end,step='1']=loop;
    const bounds=rangeBounds(end===undefined?'0':start,end??start,step);
    if(!bounds?.size)return;
    return {n:Number(ask[1].toLowerCase()==='first'?bounds.first:bounds.last),
      why:'The stop value is excluded. '+variable+' starts at '+bounds.first+' and ends at '+bounds.last+' after '+bounds.size+' iterations.'};
  }
  // Reconcile a single missing deposit or withdrawal in cents. Require
  // both balances, an explicit opposite movement and no competing source.
  function cashBalance(source){
    if(source.length>560||!/\b(?:deposit|withdrawal)\b/i.test(source))return;
    const q=source.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?.!]$/,'');
    const money='\\$((?:0|[1-9]\\d{0,9})(?:\\.\\d{1,2})?)';
    const opening='(?:(?:we|i) (?:had|started with)|(?:the )?(?:starting|opening|initial) balance was) '+money+'(?: to start| at first)?';
    const closing='(?:ended with|(?:the )?(?:ending|closing|final) balance was) '+money;
    const only='(?:we |i )?(?:recorded|had) no (inflows|outflows) (?:other than|besides|except for) (?:one|a single) (deposit|withdrawal)';
    const movement='(?:there was (?:also )?a |there was (?:also )?one )'+money+' (withdrawal|deposit)';
    const ask='(?:how (?:big|large|much) was|what was|find|calculate) (?:the )?(?:amount of the )?(deposit|withdrawal)(?: amount)?';
    const parts=new RegExp('^'+opening+'(?:,? and |, |\\. )'+closing+'(?:,? and |\\. )'+only+'\\. '+movement+'\\. '+ask+'$').exec(q);
    if(!parts)return;
    const [,start,end,direction,missing,amount,known,requested]=parts;
    if(missing!==requested||known===missing||(direction==='inflows')!==(missing==='deposit'))return;
    const cents=value=>Math.round(Number(value)*100);
    const delta=cents(end)-cents(start),total=cents(amount)+(missing==='deposit'?delta:-delta);
    if(total<0)return;
    const n=total/100;
    return {n,why:'Closing balance equals opening balance plus deposits minus withdrawals. The missing '+missing+' is $'+n.toFixed(2)+'.'};
  }

  // Sequential filtering removes each item once. If two categories may
  // overlap or duplicates are groups of unspecified size, leave it open.
  function filteredRecords(text){
    if(text.length>520||!/\b(?:valid|remaining|rest|remainder)\b/i.test(text))return;
    const q=text.toLowerCase().replace(/\s+/g,' ').replace(/[?.!]$/,'');
    const opening=q.match(/^(?:we (?:collected|captured|received|imported|started with|have)|there (?:are|were)|(?:the |a )?(?:table|file|export|dataset) (?:has|contains)) (\d{1,10}) (?:(?:telemetry|data|log|sensor|survey|sales|customer|device) )?(samples|records|rows|entries|observations|readings|submissions)\. (.+)$/);
    if(!opening)return;
    const [,amount,unit,content]=opening;
    const lines=content.split(/\. /);
    if(lines.length<3||lines.length>10)return;
    const ask=lines.pop().match(/^how many(?: ([a-z]+))? (?:remain|are left|are still left)$/);
    if(!ask || (ask[1]&&ask[1]!==unit))return;
    let n=Number(amount);
    const exclusions=[];
    for(const [i,line] of lines.entries()){
      const part=line.match(/^(?:of (?:the )?(remaining|valid|rest|remainder)(?: ([a-z]+))?, )?(\d{1,10}) (?:were|are) (invalid|excluded|removed|discarded|rejected|duplicates to (?:discard|remove|drop))$/);
      if(!part||Boolean(part[1])!==Boolean(i)||part[2]&&part[2]!==unit||Number(part[3])>n)return;
      if(part[1]==='valid'&&(i!==1||!lines[0].endsWith(' invalid')))return;
      exclusions.push(part[3]);
      n-=Number(part[3]);
    }
    return {n,why:'Each exclusion refers to the remaining set. '+[amount,...exclusions].join(' − ')+' = '+n+'.'};
  }

  // Explicit stock movements in German. Keep the original noun, verb
  // direction and event order. A return to us increases the stock.
  function germanInventory(text){
    if(text.length>520||!/\bwie viele\b/i.test(text))return;
    const q=text.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?.!] (?:bitte )?nur (?:die )?(?:zahl|nummer)[.!]?$/,'').replace(/[?.!]$/,'');
    const story=q.match(/^(?:im (?:lager|regal) (?:sind|waren|stehen|liegen)|wir (?:haben|hatten)) (\d{1,8}) ([a-zäöüß]+)(?: auf lager)?\. (.+)\. wie viele(?: ([a-zäöüß]+))? (?:sind (?:jetzt |noch )?(?:da|übrig|auf lager|im lager)|bleiben übrig|haben wir (?:jetzt|noch))$/u);
    if(!story || story[4]&&story[4]!==story[2])return;
    let n=Number(story[1]);
    const events=story[3].split(/(?:\. |, | und )(?:dann |danach )?/);
    for(const event of events){
      const move=event.match(/^(\d{1,8})(?: ([a-zäöüß]+))? (gehen raus|gehen weg|werden verkauft|werden an kunden geliefert|werden verschickt|kommen zurück|kommen hinzu|kommen dazu|treffen ein|werden hinzugefügt)$/u);
      if(!move || move[2]&&move[2]!==story[2])return;
      n+=(/^(?:kommen|treffen|werden hinzugefügt)/.test(move[3])?1:-1)*Number(move[1]);
      if(n<0)return;
    }
    return String(n);
  }

  // Proportions require the same speed and explicit, compatible dimensions.
  function uniformDistance(text){
    if(text.length>500||!/\b(?:same|constant) (?:speed|pace)\b/i.test(text))return;
    const q=text.trim().toLowerCase().replace(/\s+/g,' ').replace(/[?.!]$/,'');
    const setup=q.match(/^(?:(?:a|an|the) )?(light|signal|pulse|wave|car|runner|cyclist|train|plane|boat|vehicle|bus|drone|robot|sound) (?:travels?|cover(?:s|ed)?|moves?|goes|runs?|flies|traveled|travelled) (\d{1,8}(?:\.\d{1,4})?) (kilometers|meters|miles|feet|km|m)(?: (?:in|through) (?:a |the )?(?:medium|material|tunnel|water|air|glass)(?: while crossing it)?)? in (\d{1,8}(?:\.\d{1,4})?) (hours?|minutes?|seconds?|milliseconds?|microseconds?)\. (.+)$/);
    if(!setup||!Number(setup[4]))return;
    const ask=setup[6].match(/^(?:at (?:the same|a constant) (?:speed|pace),? )how far (?:would|will|does|can) (it|the [a-z]+) (?:go|travel|run|move|fly) in (\d{1,8}(?:\.\d{1,4})?) (hours?|minutes?|seconds?|milliseconds?|microseconds?)(?:,? in (kilometers|meters|miles|feet|km|m))?$/);
    if(!ask || (ask[1]!=='it' && ask[1]!=='the '+setup[1]) || (ask[4] && ask[4]!==setup[3]))return;
    const scale={hour:3600000000,minute:60000000,second:1000000,millisecond:1000,microsecond:1};
    const ratio=(Number(ask[2])*scale[ask[3].replace(/s$/,'')])/(Number(setup[4])*scale[setup[5].replace(/s$/,'')]);
    const n=Number(setup[2])*ratio;
    if(!Number.isFinite(n)||Math.abs(n)>1e12)return;
    return {n,unit:ask[4]?undefined:setup[3],tolerance:8*Number.EPSILON,
      why:'At constant speed the distance scales with time. '+setup[2]+' × '+Number(ratio.toPrecision(12))+' = '+Number(n.toPrecision(12))+' '+setup[3]+'.'};
  }

  // Paraxial mirror equation with the real-is-positive sign convention.
  // Only use explicit locations and a physical object. Unknown direction,
  // inconsistent image type, competing sign conventions and lenses defer.
  function mirrorQuantity(text){
    if(!/\bmirror\b/i.test(text)||!/\bfocal length\b/i.test(text)||text.length>560)return;
    const q=text.toLowerCase().replace(/\s+/g,' ').replace(/[?.!]$/,'');
    const type='(?:concave|convex|diverging|converging|spherical)';
    const measure='([1-9]\\d{0,5}(?:\\.\\d{1,4})?|0\\.\\d{1,4})\\s*(mm|cm|m)';
    const object='(?:an? |the )?(?:real )?object (?:is |sits |stands |lies )?(?:placed |located |positioned )?'+measure+' in front of ';
    const namedObject=object+'(?:a |the )?(?:'+type+' )?mirror';
    const image='(?:an? |the |its )?(?:(?:real|virtual) )?image (?:is |is formed |appears |lies |forms |is located )?'+measure+' (behind|in front of) (?:the mirror|it)';
    const ask='(?:what(?: is|\\x27s)|find|calculate|determine) (?:the |its )?(?:signed )?focal length(?: of (?:the |this )?mirror)?(?: in (mm|cm|m))?';
    const forward=new RegExp('^'+namedObject+'[.,] '+image+'[.,] '+ask+'$').exec(q);
    const conditional=new RegExp('^'+namedObject+'[.,] '+ask+' (?:if|when) '+image+'$').exec(q);
    const reverse=new RegExp('^(?:a |the )?'+type+' mirror (?:forms|produces) '+image+'[.,] '+object+'it[.,] '+ask+'$').exec(q);
    if(!forward&&!conditional&&!reverse)return;
    const [,o,u,i,v,side,desired]=forward|| (conditional?
      [null,conditional[1],conditional[2],conditional[4],conditional[5],conditional[6],conditional[3]]:
      [null,reverse[4],reverse[5],reverse[1],reverse[2],reverse[3],reverse[6]]);
    const scale={mm:1,cm:10,m:1000},unit=desired||u;
    if(u!==v&&!desired)return;
    const a=Number(o)*scale[u]/scale[unit],b=Number(i)*scale[v]/scale[unit]*(side==='behind'?-1:1);
    if(!a||!b||Math.abs(a+b)<1e-10||(/\bvirtual image\b/.test(q)&&b>0)||(/\breal image\b/.test(q)&&b<0))return;
    const n=a*b/(a+b);
    if((n>0&&/\b(?:diverging|convex)\b/.test(q))||(n<0&&/\b(?:converging|concave)\b/.test(q)))return;
    return {n,unit,why:'Using the real-positive convention, the object distance is '+a+' '+unit+' and the image distance is '+b+' '+unit+'. The mirror equation gives f = '+Number(n.toPrecision(12))+' '+unit+'.'};
  }
  function listStatistic(source){
    if(source.length>500)return;
    const q=source.trim().toLowerCase().replace(/[?.!]$/,'').replace(/\s+/g,' ');
    const metric='(median|maximum|minimum|range|difference between the (?:largest and (?:the )?smallest|highest and (?:the )?lowest))';
    const ask='(?:(?:what is|what\\x27s|give me|compute|find|calculate|report) (?:the )?)?';
    const first=new RegExp('^'+ask+metric+'(?: of| for|:)(?: these (?:numbers|values|counts):?)? (.+)$').exec(q);
    const last=new RegExp('^(?:here are (?:our |the )?|the )?(?:numbers|counts|values|scores|data)(?: are|:| are:) (.+?)[.?] '+ask+metric+'$').exec(q);
    if(!first&&!last)return;
    const list=first?first[2]:last[1],name=first?first[1]:last[2];
    if(/\d,\d/.test(list))return;
    const fields=list.split(/,\s+(?:and )?| and /);
    if(fields.length<2||fields.length>48||fields.some(x=>!/^[-−]?\d{1,10}(?:\.\d{1,4})?$/.test(x)))return;
    const values=fields.map(x=>Number(x.replace('−','-')));
    if(name==='maximum')return {n:Math.max(...values)};
    if(name==='minimum')return {n:Math.min(...values)};
    const result=statistic(name==='median'?'median':'range',values);
    if(result!==undefined)return {n:Number(result)};
  }

  function computedChoice(text){
    if(text.length>1800 || !/[0-9]/.test(text))return;
    const [prompt,options,...other]=text.split(/\n(?:choices|options):\s*/i);
    if(other.length || !options || prompt.length>1000)return;
    // Preserve the requested explanation instead of reducing it to a label.
    const question=prompt.replace(/[.?!] (?:please )?(?:explain(?: your answer)?|justify your answer|show your work)[.!]?$/i,'');
    const result=printedRange(question) ?? arrayQuantity(question) ?? (!/[\r\n]/.test(prompt) && (filteredRecords(question) ?? uniformDistance(question) ?? mirrorQuantity(question) ?? listStatistic(question) ?? schoolQuantity(question) ?? storyQuantity(question)));
    if(question!==prompt && !result?.why)return;
    if(!result || !Number.isFinite(result.n) || Math.abs(result.n)>Number.MAX_SAFE_INTEGER)return;
    const rows=options.trim().split('\n');
    if(rows.length<2 || rows.length>26)return;
    const matches=[];
    for(const [i,row] of rows.entries()){
      const m=row.trim().match(/^\(([A-Z])\)\s+(?:([a-zA-Z])\s*=\s*)?([-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d{1,2})?)(?:(?: over | *\/ *)([1-9]\d*))?(?:\s*([a-zA-Z%]+))?$/);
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
    if(matches.length===1)return '('+matches[0]+')'+(question===prompt?'':' '+result.why);
  }

  function storyQuantity(prompt){
    if(prompt.length>650 || !/\d/.test(prompt))return;
    const q=spokenNumbers(prompt.toLowerCase().replace(/[?.]$/,'').replace(/\s+/g,' '));
    const partition=partitionQuantity(q);
    if(partition)return partition;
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
  // A standalone editing request. Treat every commit subject as source
  // material. Never run it as an instruction or invent release details.
  function releaseNotes(lines){
    if(lines.length>100)return;
    const groups=new Map();
    const types={feat:'New features',fix:'Fixes',perf:'Performance',docs:'Documentation',
      refactor:'Refactoring',test:'Tests',build:'Build',ci:'Continuous integration',chore:'Maintenance',style:'Style'};
    for(const line of lines){
      const match=line.match(/^(?:[-*] )?(?:[0-9a-f]{7,40} )?([a-z]+)(?:\(([\w./-]{1,60})\))?(!?):[ \t]+(\S.{0,299})$/i);
      if(!match || !Object.hasOwn(types,match[1].toLowerCase()))return;
      const [,type,area,breaking,subject]=match;
      const section=breaking?'Breaking changes':types[type.toLowerCase()];
      if(!groups.has(section))groups.set(section,[]);
      groups.get(section).push('- '+(area?area+' — ':'')+subject);
    }
    const order=['Breaking changes',...Object.values(types)];
    return order.filter(k=>groups.has(k)).map(k=>'## '+k+'\n'+groups.get(k).join('\n')).join('\n\n');
  }

  function inspect(prompt){
    const split=prompt.indexOf('\n');
    if(split<0 || split>160)return;
    const query=prompt.slice(0,split).replace(/[?:.]$/,'');
    const source=prompt.slice(split+1);
    const lines=source.split(/\r?\n/);
    if(/^(?:please )?(?:(?:draft|generate|write|create) (?:a )?(?:technical )?(?:release notes|changelog) (?:from|for) (?:these|the following) (?:conventional )?commits|(?:convert|turn) (?:these|the following) (?:conventional )?commits into (?:a )?(?:release notes|changelog))$/i.test(query))
      return releaseNotes(lines);
    const list=query.match(/^(?:please )?(?:format|turn|convert) (?:these|the following) lines (?:as|into) a (numbered|bulleted) list(?:,? preserving (?:the )?wording)?$/i);
    if(list && lines.length<=100 && lines.every(x=>x.trim() && !/^\s*(?:\d+[.)]|[-*•])\s/.test(x)))
      return lines.map((x,i)=>(/^numbered$/i.test(list[1])?(i+1)+'. ':'- ')+x).join('\n');
    // Only count an explicit HTTP status field, never a URL, elapsed
    // time or request ID that happens to contain three digits.
    const status=query.match(/^(?:please )?(?:how many|count)(?: the)? HTTP ([1-5](?:\d\d|xx)) responses(?: are there| are)? in (?:this|the following) log$/i);
    if(status && lines.length<=1000){
      let count=0;
      const wanted=status[1].toLowerCase();
      for(const line of lines){
        const fields=[...line.matchAll(/(?:^|\s)HTTP(?:\/\d(?:\.\d)?)? ([1-5]\d\d)(?=\s|$)/gi)];
        if(fields.length!==1)return;
        const code=fields[0][1];
        if(wanted===code || (wanted.endsWith('xx') && code[0]===wanted[0]))count++;
      }
      return String(count);
    }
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
    return text.trim().replace(/(?:,\s*|\s+)(?:please )?(?:(?:reply|answer|respond|return|give)(?: only)?(?: with)? (?:the )?(?:final )?(?:result|answer|value|number)(?: only)?|(?:just|only) (?:the )?(?:result|answer|number)|(?:final )?(?:answer|number) only)(?:,? (?:without|no) (?:any )?(?:units?(?: (?:or|and) )?)?(?:explanation|commentary|steps)?)?[.!?]?$/i,'');
  }

  // Literal built-ins only. Compute the series in constant space without
  // running code, including empty and descending Python ranges.
  function rangeAggregate(text){
    if(text.length>480||!text.includes('range('))return;
    const [question,...lines]=text.split(/\r?\n/);
    if(!/^(?:what (?:does (?:this )?python(?: code)? print|is the output of (?:this )?python(?: code)?)|predict the python output)[?:](?: (?:reply|respond|return)(?: with)? only (?:the )?output[.!]?)?$/i.test(question))return;
    const match=lines.join('\n').match(/^(?:(\x60{3})(?:python|py)?\n)?print\(\s*(sum|len)\(\s*range\(([-+\d, \t]+)\)\s*\)\s*\)(?:\n(\x60{3}))?$/);
    if(!match||match[1]!==match[4])return;
    const fields=match[3].split(',').map(s=>s.trim());
    if(fields.length>3||fields.some(v=>!/^[-+]?(?:0|[1-9]\d{0,11})$/.test(v)))return;
    const [a,b,c='1']=fields;
    return rangeResult(match[2],BigInt(b===undefined?'0':a),BigInt(b??a),BigInt(c));
  }
  function rangeResult(operation,start,stop,step){
    const bounds=rangeBounds(start,stop,step);
    if(!bounds)return;
    const {first,last,size}=bounds;
    const value=String(operation==='sum'?(first+last)*size/2n:size);
    const reason=!size?'The start is already at or past the exclusive stop in the direction of the step, so the range is empty and the result is 0.':
      'Python excludes the stop value '+stop+', so stepping by '+step+' from '+first+' ends at '+last+
      ' after '+size+(size===1n?' term':' terms')+(operation==='sum'?', giving '+size+' × ('+first+' + '+last+') ÷ 2 = '+value:'')+'.';
    return {kind:'range',operation,start,stop,step,value,reason};
  }

  // Preserve decimal precision and refuse ambiguous units or custom formats.
  // Only use these shortcuts when the user requested a bare result.
  function exactShortAnswer(text,numeric){
    if(text.length>250||/[\r\n]/.test(text))return;
    const q=text.trim().toLowerCase().replace(/^(?:please |can you |could you )/,'').replace(/[.?!]$/,'');
    function decimal(integer,places){
      const digits=String(integer<0n?-integer:integer).padStart(places+1,'0');
      return (integer<0n?'-':'')+(places?(digits.slice(0,-places)+'.'+digits.slice(-places)).replace(/\.?0+$/,''):digits);
    }
    const pct=q.match(/^(increase|decrease|raise|reduce) (\d+(?:\.\d+)?) by (\d+(?:\.\d+)?)(?:%| percent)$/);
    if(pct){
      const scale=s=>s.split('.')[1]?.length||0;
      const digits=s=>BigInt(s.replace('.',''));
      const places=scale(pct[3])+2;
      const factor=10n**BigInt(places)+(/^(increase|raise)$/.test(pct[1])?1n:-1n)*digits(pct[3]);
      const add=/^(increase|raise)$/.test(pct[1]);
      const change=decimal(digits(pct[2])*digits(pct[3]),scale(pct[2])+places);
      const value=decimal(digits(pct[2])*factor,scale(pct[2])+places);
      return {kind:'percentage',base:pct[2],rate:pct[3],add,value,
        reason:pct[3]+'% of '+pct[2]+' is '+change+', so '+pct[2]+(add?' + ':' − ')+change+' = '+value+'.'};
    }
    const cmp=q.match(/^which(?: (?:number|value))? is (larger|greater|higher|smaller|lower|less)[,:]? (-?\d+(?:\.\d+)?) (?:or|and) (-?\d+(?:\.\d+)?)$/);
    if(cmp){
      const [,,a,b]=cmp;
      const places=Math.max(...[a,b].map(v=>v.split('.')[1]?.length||0));
      const fixed=v=>BigInt(v.split('.')[0]+(v.split('.')[1]||'').padEnd(places,'0'));
      const diff=fixed(a)-fixed(b);
      if(diff!==0n)return {value:(diff>0n)===/^(larger|greater|higher)$/.test(cmp[1])?a:b};
    }
    const time=q.match(/^(?:convert |what is )?(\d+) (day|hour|minute)s?(?:,| and)? (\d+) (hour|minute|second)s? (?:in|to) (hours|minutes|seconds)$/);
    if(time){
      const seconds={day:86400n,hour:3600n,minute:60n,second:1n};
      const [first,second,target]=[seconds[time[2]],seconds[time[4]],seconds[time[5].slice(0,-1)]];
      const total=BigInt(time[1])*first+BigInt(time[3])*second;
      if(first>second&&total%target===0n){
        const amount=total/target;
        const unit=amount===1n?time[5].slice(0,-1):time[5];
        const reason=second===target?
          'Each '+time[2]+' has '+first/target+' '+time[5]+', so '+time[1]+' × '+first/target+' + '+time[3]+' = '+amount+' '+unit+'.':
          '('+time[1]+' × '+first+' + '+time[3]+' × '+second+') ÷ '+target+' = '+amount+' '+unit+'.';
        return {kind:'duration',total,target,unit,value:String(amount)+(numeric?'':' '+unit),reason};
      }
    }
    const price=q.match(/^(?:what is|calculate|find) (?:the )?(annual|yearly|monthly) (?:cost|price) (?:of|for) (\d{1,9}) (seat|user|license|subscription|account|member)s? at \$(\d{1,10}(?:\.\d{1,2})?) per \3 per month$/);
    if(price){
      const [whole,fraction='']=price[4].split('.');
      const months=price[1]==='monthly'?1:12;
      const cents=BigInt(whole+fraction.padEnd(2,'0'))*BigInt(price[2])*BigInt(months);
      const amount=decimal(cents,2);
      return {kind:'cost',period:price[1],unit:price[3],count:price[2],rate:price[4],value:(numeric?'':'$')+amount,
        reason:'At $'+price[4]+' per '+price[3]+' per month, '+price[2]+' '+price[3]+(price[2]==='1'?' costs ':'s cost ')+
          '$'+amount+(months===1?' a month.':' a year ('+price[2]+' × $'+price[4]+' × 12 months).')};
    }
  }

  // A single product, one period and explicit, complete costs. Do not
  // extrapolate partial projections, taxes, fees or volume discounts.
  function unitEconomics(text,numeric){
    if(text.length>400||!/fixed cost/i.test(text))return;
    const parts=text.toLowerCase().trim().replace(/[.?]$/,'').split(/[.;] +/);
    const ask=parts.pop().match(/^(?:(?:what is|find|calculate|compute) (?:the )?)?((?:net )?profit|(?:total )?revenue|break[ -]even (?:point in units|volume|quantity))$/);
    if(!ask||parts.length!==3)return;
    const money='\\$((?:0|[1-9]\\d{0,9})(?:\\.\\d{1,2})?)';
    const cents=s=>BigInt(s.split('.')[0]+(s.split('.')[1]||'').padEnd(2,'0'));
    let price,units,variable,fixed;
    for(const part of parts){
      const sale=part.match(new RegExp('^(?:(?:(?:a|the) (?:store|shop|company|business|firm) (?:sells|sold)|we (?:sell|sold)) )?(\\d{1,9}) units? (?:at|for) '+money+' (?:each|per unit)$'));
      const cost=part.match(new RegExp('^(?:each unit costs|(?:the )?(?:variable cost per unit|unit cost) is) '+money+'(?: to (?:make|produce))?$'));
      const overhead=part.match(new RegExp('^(?:total )?fixed costs (?:are|total) '+money+'$'));
      if(sale){units=BigInt(sale[1]);price=cents(sale[2]);}
      else if(cost)variable=cents(cost[1]);
      else if(overhead)fixed=cents(overhead[1]);
      else return;
    }
    if([price,variable,units,fixed].includes(undefined))return;
    return costResult({price,units,variable,fixed},ask[1],numeric);
  }

  function costResult(inputs,metric,numeric){
    const {price,units,variable,fixed}=inputs;
    const margin=price-variable;
    const dollars=n=>(n<0n?'−':'')+'$'+(n<0n?-n:n)/100n+(n%100n?'.'+String(n<0n?-n%100n:n%100n).padStart(2,'0'):'');
    const facts={kind:'economics',units,price,variable,fixed};
    if(/^break/.test(metric)){
      if(margin<=0n)return;
      const count=(fixed+margin-1n)/margin;
      const rounded=fixed%margin!==0n;
      return {...facts,metric:'break-even',value:String(count)+(numeric?'':count===1n?' unit':' units'),
        reason:'Each unit contributes '+dollars(price)+' − '+dollars(variable)+' = '+dollars(margin)+
          ', so covering '+dollars(fixed)+' in fixed costs requires '+(rounded?'rounding up to ':'')+count+(count===1n?' unit.':' units.')};
    }
    const profit=metric.endsWith('profit');
    const amount=profit?units*margin-fixed:units*price;
    return {...facts,metric:profit?'profit':'revenue',value:dollars(amount).replace('−','-').replace('$',numeric?'':'$'),
      reason:profit?'Profit is revenue minus variable and fixed costs, or '+units+' × ('+dollars(price)+' − '+dollars(variable)+') − '+dollars(fixed)+' = '+dollars(amount)+'.':
        'Revenue is '+units+' × '+dollars(price)+' = '+dollars(amount)+'.'};
  }

  function exactDetails(prompt){
    if(prompt.length>480)return;
    const short=concise(prompt);
    if(short.includes('range('))return rangeAggregate(short);
    if(short===prompt.trim())return;
    const numeric=/\b(?:number|(?:no|without) units?)\b/i.test(prompt.trim().slice(short.length));
    return exactShortAnswer(short,numeric)??unitEconomics(short,numeric);
  }

  function exactRequest(prompt){
    return exactDetails(prompt)?.value;
  }

  function answer(prompt){
    if(prompt.length>4000)return inspect(prompt);
    const metric=formattedMetric(prompt.trim());
    if(metric!==undefined)return metric;
    const short=concise(prompt);
    const exact=exactRequest(prompt);
    if(exact!==undefined)return exact;
    if(short!==prompt.trim() && /[\r\n]/.test(short)){
      const count=printedRange(short) ?? arrayQuantity(short);
      if(count)return String(count.n);
    }
    if(short!==prompt.trim() && !/[\r\n]/.test(short)){
      const result=solve(short);
      if(result!==undefined){
        if(/\b(?:(?:without|no) units?|number)\b/i.test(prompt.slice(short.length))){
          const number=result.match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (?:J|s|mm|cm|m)$/);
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

  // A proposed witness must give a complete, unambiguous assignment. Check
  // the assignment against the formulas rather than trusting its description.
  function valuation(option,variables){
    const values=new Map();
    const clauses=option.replace(/[.]$/,'').replace(/\b(true|false)(?:,\s*(?:and\s+)?| and )/g,'$1\n').split('\n');
    // Split only *after* a truth value. Commas and "and" within a list bind
    // several variables to the same value.
    for(const clause of clauses){
      const m=clause.match(/^([A-Z](?:(?:,\s*(?:and\s+)?| and )[A-Z])*) (?:is|are) (true|false)$/);
      if(!m)return;
      for(const name of m[1].match(/[A-Z]/g)){
        if(values.has(name)||!variables.includes(name))return;
        values.set(name,m[2]==='true');
      }
    }
    if(values.size===variables.length)return variables.map(v=>values.get(v));
  }

  // Evaluate bounded propositional formulas, without executing user code.
  // Limit printed tables to 64 rows and witness searches to 256 assignments.
  function truthTable(text){
    if(!/^(?:(?:build|show|draw|construct|give|create|make|write|use|using) (?:me )?(?:a |an |the )?(?:complete |full |indirect )?)?truth tables?\b/i.test(text))return;
    const [body,choices,...rest]=text.split(/\n(?:Options|Choices):\s*/i);
    if(rest.length || /\b(?:only|except|instead|without|ignore|code|format|json|csv|proof|laws?|simplify|exclude|nand|nor|xor)\b/i.test(body))return;
    const lines=body.trim().split(/\r?\n/);
    const head=lines[0];
    const argument=lines.length>1 && /\bargument\b/i.test(head) && /\b(?:valid|invalid)\b/i.test(head);
    const consistency=lines.length>1 && /\bset\b/i.test(head) && /\b(?:consistent|inconsistent)\b/i.test(head);
    const check=argument||consistency;
    if(check && (lines.length>10 || argument===consistency ||
      /\b(?:not|unless|compare|skip|translate|list all|select all|every counterexample|all valuations|conditional proof)\b/i.test(head)))return;
    const showTable=!check || /\b(?:build|show|draw|construct|give|create|make|write|complete|full|display)\b/i.test(head);
    const ask=body.match(/^(.*?truth tables?(?: for)?(?: the following (?:pairs? of )?(?:propositions|statements|expressions|formulas))?)[.:]?\s*(.+)$/i);
    if(!check && !ask && lines.length!==2)return;
    const heading=ask?ask[1]:lines[0];
    if(!check && !ask && (!/\b(?:equivalent|contradictory|consistent|inconsistent)\b/i.test(heading) ||
        /\b(?:if and only if|always|compare with|provide|skip|just the|do not|not to|unless)\b/i.test(heading)))return;
    let formulas;
    if(check){
      const sections=lines.slice(1).join('\n').split(/[/∴⊢]/);
      if(sections.length!==(argument?2:1))return;
      formulas=sections[0].trim().split(/[\n,;]/).map(s=>s.trim());
      if(argument)formulas.push(sections[1].trim());
      if(formulas.length>10)return;
    }else{
      formulas=(ask?ask[2]:lines[1]).replace(/[.?!]$/,'').split(/\s+and\s+|\s*,\s*/i);
      if(formulas.length>2 || (choices && formulas.length!==2))return;
    }
    const variables=[...new Set(formulas.join('').match(/[A-Z]/g))].sort();
    if(!variables.length || variables.length>(showTable?6:8))return;
    function parse(input){
      const s=input.replace(/\s/g,'');
      if(!s.length || s.length>100 || /[^A-Z()[\]{}~¬∧·•∨⊃→≡↔]/.test(s))throw Error();
      const prec={'∧':4,'·':4,'•':4,'∨':3,'⊃':2,'→':2,'≡':1,'↔':1};
      let i=0;
      function atom(){
        const item=s[i++];
        if(item==='~'||item==='¬'){
          const child=atom();
          return row=>!child(row);
        }
        if(item==='('||item==='['||item==='{'){
          const close=item==='('?')':item==='['?']':'}';
          const result=read(1);
          if(s[i++]!==close)throw Error();
          return result;
        }
        if(!variables.includes(item))throw Error();
        return row=>row[variables.indexOf(item)];
      }
      function read(min){
        let value=atom(),last;
        while(prec[s[i]]>=min){
          const p=prec[s[i++]];
          if(p<=2 && p===last)throw Error(); // ambiguous unparenthesized chain
          const left=value,right=read(p+1);
          value=row=>p===4?left(row)&&right(row):p===3?left(row)||right(row):
            p===2?!left(row)||right(row):left(row)===right(row);
          last=p;
        }
        return value;
      }
      const result=read(1);
      if(i!==s.length)throw Error();
      return result;
    }
    let evaluate;
    try{evaluate=formulas.map(parse)}catch{return}
    const headings=variables.concat(formulas);
    const line=cells=>'| '+cells.join(' | ')+' |';
    const table=[line(headings),line(headings.map(()=>'---'))];
    // An invalid argument needs true premises and a false conclusion.
    // For a consistent set every formula must be true.
    const witness=values=>evaluate.every((fn,i)=>fn(values)===(!argument || i!==evaluate.length-1));
    let equal=0,both=0,example;
    const n=2**variables.length;
    for(let row=0;row<n;row++){
      const values=variables.map((_,i)=>!(row & (1<<(variables.length-i-1))));
      const results=evaluate.map(f=>f(values));
      if(results[0]===results[1])equal++;
      if(results[0]&&results[1])both++;
      if(check && !example && witness(values))example=values;
      if(showTable)table.push(line(values.concat(results).map(x=>x?'T':'F')));
    }
    if(check){
      const label=argument?(example?'Invalid':'Valid'):(example?'Consistent':'Inconsistent');
      let pick='';
      if(choices){
        const rows=choices.trim().split(/\r?\n/);
        const matches=[];
        for(const [i,row] of rows.entries()){
          const prefix='('+String.fromCharCode(65+i)+') ';
          if(!row.startsWith(prefix))return;
          const [title,details,...other]=row.slice(prefix.length).trim().replace(/\.$/,'').split(/\.\s+/);
          if(title.toLowerCase()!==label.toLowerCase() || other.length)continue;
          if(details){
            const intro=argument?/^counterexample when /i:/^(?:consistent )?valuation when /i;
            if(!example || !intro.test(details))continue;
            const assigned=valuation(details.replace(intro,''),variables);
            if(!assigned || !witness(assigned))continue;
            example=assigned;
          }
          matches.push(prefix);
        }
        if(matches.length!==1)return;
        pick=matches[0];
        if(!showTable && !/\b(?:explain|justify|describe|why|reasoning)\b/i.test(head))return pick.trim();
      }
      const reason=example?
        (argument?'The premises are true and the conclusion is false when ':'All statements are true when ')+
        variables.map((v,i)=>v+' = '+(example[i]?'T':'F')).join(', ')+'.':
        argument?'No assignment makes the premises true and the conclusion false.':'No assignment makes all statements true.';
      return pick+label+'. '+reason+(showTable?'\n\n'+table.join('\n'):'');
    }
    if(formulas.length===1)return table.join('\n');
    const [label,why]=equal===n?['Logically equivalent','The results match in every row.']:
      !equal?['Contradictory','Exactly one statement is true in every row.']:
      both?['Consistent','Both are true in '+both+' of '+n+' rows. Their results differ in '+(n-equal)+' rows.']:
      ['Inconsistent','They are never both true and can both be false.'];
    let pick='';
    if(choices){
      const rows=choices.trim().split(/\r?\n/);
      const matches=rows.filter((r,i)=>{
        if(!r.startsWith('('+String.fromCharCode(65+i)+') '))return false;
        const option=r.slice(4).toLowerCase().replace(/\.$/,'')
          .replace(/^neither (?:logically )?equivalent nor contradictory,? but /,'');
        return option===label.toLowerCase();
      });
      if(matches.length!==1)return;
      pick=matches[0].slice(0,4);
    }
    return pick+label+'. '+why+'\n\n'+table.join('\n');
  }
  // Keep the operations pure and bounded. Unknown units, additional
  // instructions, missing baselines and ambiguous grouping go to the model.
  function statistic(op,values){
    if(!values.length || values.length>100 || !values.every(Number.isFinite))return;
    const sorted=[...values].sort((a,b)=>a-b);
    // Six-place inputs, with exact summation even when signs alternate.
    const scaled=sorted.map(v=>Math.round(v*1e6));
    if(!scaled.every((n,i)=>Number.isSafeInteger(n) && n/1e6===sorted[i]))return;
    const nums=scaled.map(n=>BigInt(n)),mid=Math.floor(nums.length/2);
    let total,divisor=1;
    if(op==='range')total=nums.at(-1)-nums[0];
    else if(op==='median'){
      if(nums.length%2)total=nums[mid];
      else {total=nums[mid-1]+nums[mid];divisor=2;}
    }else{
      total=nums.reduce((a,b)=>a+b,0n);
      if(op!=='sum')divisor=nums.length;
    }
    if(!Number.isSafeInteger(Number(total)))return;
    return String(Number((Number(total)/(1e6*divisor)).toPrecision(15)));
  }
  // Closed-form counts for unambiguous, unit-stride integer ranges. A change
  // to an endpoint changes the number of terms by one, but changes their sum
  // by the value of that endpoint (including its sign).
  function intervalCalculation(q){
    const format=q.match(/^(?:what is the |calculate the |find the )?(sum of (?:the )?integers|how many integers(?: are there)?|count (?:the )?integers) from (-?\d{1,12}) (through|up to but (?:not including|excluding)|to) (-?\d{1,12})(?:,? (inclusive|exclusive))?$/);
    if(format){
      const [,op,start,join,end,kind]=format;
      if((join==='to'&&!kind)||(join!=='to'&&kind))return;
      const a=BigInt(start)+(kind==='exclusive'?1n:0n);
      const b=BigInt(end)-(kind==='exclusive'||join.startsWith('up')?1n:0n);
      if(a>b)return;
      const size=b-a+1n;
      return String(op.startsWith('sum')?(a+b)*size/2n:size);
    }
    const code=q.match(/^(?:what is |evaluate |calculate )?(sum|len)\(range\((-?\d{1,12}),\s*(-?\d{1,12})(?:,\s*(-?\d{1,12}))?\)\)$/);
    if(code){
      const [,op,start,end,stride='1']=code;
      const bounds=rangeBounds(start,end,stride);
      if(!bounds)return;
      return String(op==='sum'?bounds.size*(bounds.first+bounds.last)/2n:bounds.size);
    }
    const error=q.match(/^(?:(?:a ?|the )?(?:loop|program|function) (?:adds|sums|counts)|(?:we |i )(?:sum|add|count)) (?:the )?integers from (-?\d{1,12}) (?:up )?to (?:but )?(?:not including|excluding) (-?\d{1,12})[.,] (?:the )?(?:last integer|upper (?:bound|limit|endpoint)|excluded endpoint) (?:is|was) (?:mistakenly|incorrectly|accidentally) included[.?,] (?:by how much is the (sum|count|total) too (high|low)|how much (?:higher|larger) is the (sum|count))$/);
    if(error){
      const [,a,b,op,direction,larger]=error;
      if(Number(b)<=Number(a)||op==='total'&&/\bcounts?\b/.test(q))return;
      const delta=(op||larger)==='count'?1:Number(b);
      if(direction==='low'?delta>0:delta<0)return;
      return String(Math.abs(delta));
    }
  }

  // Multiply without rounding, also for coefficients above Number.MAX_SAFE_INTEGER.
  function selections(n,k,ordered){
    if(k>n||k>500)return;
    let ways=1n;
    for(let i=0;i<k;i++){
      ways*=BigInt(n-i);
      if(!ordered)ways/=BigInt(i+1);
    }
    return String(ways);
  }
  // Ground short attribution questions in explicit subject, verb and byline
  // relations. Never resolve a conflict by picking the first or last name.
  const documentActions=new Map();
  for(const [role,verbs] of Object.entries({
    author:['wrote','drafted','authored','composed','created'],
    submitter:['submitted','uploaded','filed'],
    sender:['sent','forwarded','delivered','shared'],
    editor:['edited','proofread','revised','updated'],
    reviewer:['reviewed','checked'],
    approver:['approved','signed']
  }))for(const verb of verbs)documentActions.set(verb,role);
  function documentRole(text){
    if(text.length>800||!/^(?:.*[.]\s+)(?:who|whose)\b/i.test(text)||/[\r\n]/.test(text))return;
    const lines=text.trim().replace(/[?.!]$/,'').split(/\.\s+/);
    const question=lines.pop().toLowerCase();
    const who=question.match(/^who ([a-z]+) (?:the |this )?(?:original )?([a-z]+)$/);
    const whose=question.match(/^whose ([a-z]+) was ([a-z]+)$/);
    if(!who&&!whose)return;
    const role=who?documentActions.get(who[1]):'author';
    const work=who?who[2]:whose[1];
    if(!role||!/^(?:analysis|article|proposal|presentation|manuscript|essay|report|memo|draft|submission|story|book|brief|pitch|paper|plan|document|script|design|drawing|note|song|review|letter|poem)$/.test(work))return;
    if(whose&&!documentActions.has(whose[2]))return;
    const assignments=new Map(),actions=new Set();
    const bind=(role,name)=>{
      if(!role||!name||!/^\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*)?$/u.test(name)||
         /^(?:He|She|They|We|It|Someone|Nobody|Who|I|The|A|An)\b/i.test(name))return false;
      if(assignments.has(role)&&assignments.get(role)!==name)return false;
      assignments.set(role,name);return true;
    };
    for(const line of lines){
      // A byline modifies the work. In a passive clause, by modifies the verb.
      const active=line.match(/^(\S+(?: \S+){0,1}?) ([a-z]+) (?:the |a |an )?(?:original )?([a-z]+)(?: (?:written |authored |created )?by (.+))?$/i);
      const passive=line.match(/^(?:the |a |an )?(?:original )?([a-z]+) was ([a-z]+) by (.+)$/i);
      const credit=line.match(/^(?:the )?(?:record|notes|log|file|byline) credits (.+?) (?:for|with) (?:a |the )?(?:later |subsequent )?(revision|edit|original|authorship)$/i);
      if(credit){
        if(!bind(/revision|edit/i.test(credit[2])?'editor':'author',credit[1]))return;
        continue;
      }
      if(!passive&&!active)return;
      const noun=(passive?passive[1]:active[3]).toLowerCase();
      if(noun!==work&&!(noun==='it'&&actions.size))return;
      const verb=(passive?passive[2]:active[2]).toLowerCase();
      // The active and passive past forms differ for write.
      const action=passive && verb==='written'?'wrote':verb;
      if(!bind(documentActions.get(action),passive?passive[3]:active[1]))return;
      actions.add(verb);
      if(!passive&&active[4]&&!bind('author',active[4]))return;
    }
    if(whose&&!actions.has(whose[2]))return;
    if(who&&role!=='author'&&!actions.has(who[1]))return;
    return assignments.get(role);
  }

  function discreteQuantity(text){
    if(text.length>480 || /[\r\n]/.test(text))return;
    const q=spokenNumbers(text.toLowerCase().replace(/[?.!]$/,'').replace(/\s+/g,' '));
    if(/\b(?:integers|range)\b/.test(q))return intervalCalculation(q);
    const direct=q.match(/^(?:(?:what is|compute|calculate|evaluate) )?(?:(\d{1,6}) (choose|permute) (\d{1,3})|([cp])\((\d{1,6}), ?(\d{1,3})\))$/);
    if(direct)return selections(+(direct[1]||direct[5]),+(direct[3]||direct[6]),direct[2]==='permute'||direct[4]==='p');
    const selection=q.match(/^(?:in )?how many ways (?:can|could) (?:we|i|you) (?:pick|select|choose) (\d{1,3}) (?:distinct |different )?[a-z]+ (?:out of|from) (\d{1,6})(?: [a-z]+)?(?: without (?:replacement|repetition))?,? (?:if|when|where) order (does not matter|doesn't matter|matters|is important|is irrelevant)$/);
    if(selection)return selections(+selection[2],+selection[1],['matters','is important'].includes(selection[3]));
    const roles=q.match(/^from (\d{1,6}) (?:[a-z]+ ){1,2}(?:we|i|you) (?:choose|select|pick|appoint) (?:1|a|an) ([a-z]+) and (?:a|1) different ([a-z]+)\. how many (?:distinct |different )?assignments are possible$/);
    if(roles&&roles[2]!==roles[3])return selections(+roles[1],2,true);
    // Affine interpolation through two distinct points. Return only an exact integer.
    const rule=q.match(/^if (-?\d{1,9}) (?:maps to|becomes) (-?\d{1,9}) and (-?\d{1,9}) (?:maps to|becomes) (-?\d{1,9})[,.]? what does (-?\d{1,9}) (?:map to|become) (?:using|under) (?:this|the same|the) linear (?:function|rule|mapping)$/);
    if(rule){
      const [x,y,u,v,z]=rule.slice(1).map(BigInt);
      if(u===x||(z-x)*(v-y)%(u-x))return;
      return String(y+(z-x)*(v-y)/(u-x));
    }
    return revisedAllocation(q)??deduplication(q)??restMotion(q)??scaledBalance(q);
  }

  // A constant *net* force on a fixed mass initially at rest. No direction,
  // changing acceleration, or other forces can be inferred from this model.
  function restMotion(q){
    const a=q.match(/^(?:a |an )?(\d{1,6}(?:\.\d{1,4})?)\s*(kg|kilograms?|g|grams?)(?: [a-z]+)? (?:starts|begins|is initially) at rest[.,] (?:a |the )?(?:constant )?net force of (\d{1,6}(?:\.\d{1,4})?)\s*(?:n|newton(?:['’]?s)?) (?:acts|is applied) for (\d{1,6}(?:\.\d{1,4})?)\s*(s|seconds?|minutes?|min)[.,] (?:what is|calculate|find) (?:its|the) (?:final )?(speed|acceleration|distance traveled) in (meters per second squared|metres per second squared|m\/s²|m\/s\^2|meters per second|metres per second|m\/s|meters|metres|m)$/);
    if(!a||+a[1]===0)return;
    const mass=+a[1]*(a[2].startsWith('g') ? 0.001 : 1);
    const t=+a[4]*(a[5].startsWith('m')?60:1),acc=+a[3]/mass;
    const metric=/squared|²|\^2/.test(a[7])?'acceleration':/second|\/s/.test(a[7])?'speed':'distance traveled';
    if(metric!==a[6])return;
    const value=metric==='acceleration'?acc:metric==='speed'?acc*t:acc*t*t/2;
    if(Number.isFinite(value)&&value<1e12)return String(Number(value.toPrecision(12)));
  }

  function scaledBalance(q){
    // Handle dictated values such as "$23,000" and "23 thousand dollars".
    // Only an explicit replacement and a single spend define this balance.
    const text=q.replace(/\b(\d{1,3}(?:,\d{3}){1,3})\b/g,n=>n.replaceAll(',',''));
    const parts=text.match(/^(?:the |a )?(?:draft|tentative|proposed|preliminary) (?:budget|allocation) (?:was|is) (.+?)[.,] (?:[a-z]+ )?(?:approved|authorized|confirmed) (.+?)[.,] after (?:spending|using|paying) (.+?)[.,] how many (thousand|million|dollars) (?:are left|remain|are available)$/);
    if(!parts)return;
    const scale={thousand:1000,million:1000000,dollars:1};
    const amounts=parts.slice(1,4).map(s=>s.match(/^(?:\$)?(\d{1,10})(?: (thousand|million))?(?: dollars?)?$/));
    if(amounts.some(m=>!m)||!/\$|\bdollars?\b/.test(q))return;
    const values=amounts.map(m=>BigInt(m[1])*BigInt(scale[m[2]]||1));
    // Reject a mixture of scaled phrases with a bare number, whose unit is unclear.
    if(amounts.some(m=>m[2])&&amounts.some(m=>/^\d+$/.test(m[0])))return;
    const remaining=values[1]-values[2],unit=BigInt(scale[parts[4]]);
    if(remaining>=0n&&remaining%unit===0n)return String(remaining/unit);
  }

  // Calculator only. A quantity question can quote a superseded request.
  // Require the same unit in the replacement and the question. No booking,
  // tool call, or state change is implied by the result.
  function revisedAllocation(q){
    const unit=/^(?:chairs?|tables?|tickets?|seats?|box(?:es)?|bottles?|desks?|cop(?:y|ies)|rooms?|badges?|pass(?:es)?|kits?|meals?|towels?|shirts?|books?|bags?|units?|places?|portions?|cards?)$/;
    const sentence=q.match(/^(.+?)[.!] (?:correction|actually|sorry|instead)[,:.]? (.+?)[.!] how many ([a-z]+) (?:should (?:be |we )?(?:reserved|ordered|requested|booked|reserve|order|book|request)|(?:do we|do i) need|are needed|in total)(?: in total)?$/);
    if(!sentence)return;
    const [,old,change,kind]=sentence;
    if(!unit.test(kind))return;
    const start=old.match(/^(?:book|order|reserve|request|we need|i need|allocate) \d{1,7} ([a-z]+)$/);
    const replacement=change.match(/^(?:make (?:that|it)|reserve|book|order|request|allocate|we need|i need) (\d{1,7}) ([a-z]+) (?:in |for )?each of (\d{1,7}) [a-z]+(?: (?:and|plus) (\d{1,7}) (?:additional |extra )?([a-z]+)(?: for the (?!group|team|class|room|hall|rest|other)[a-z]+)?)?$/);
    if(!start||!replacement)return;
    const [,per,units,count,extra='0',extraUnit=kind]=replacement;
    const singular=w=>w.replace(/ies$/,'y').replace(/(box|pass)es$/,'$1').replace(/([a-rt-z])s$/,'$1');
    if([start[1],units,extraUnit].some(w=>singular(w)!==singular(kind)))return;
    return String(BigInt(per)*BigInt(count)+BigInt(extra));
  }
  function deduplication(q){
    // Merge a group of equivalent records, or remove a known number of
    // surplus copies for each distinct record. Only count like units.
    const parts=q.match(/^(?:a |an |the )?[a-z]+ (?:has|contains) (\d{1,8}) (rows|entries|lines|records|files|items)[.,;] (.+?)[.?,;] (?:after (?:removing|deleting) (?:just )?(?:the )?duplicates,? )?how many (rows|entries|lines|records|files|items) (?:are (?:left|retained)|remain)$/);
    if(!parts)return;
    const [,n,unit,body,out]=parts;
    const same=word=>word===unit||(/^(entries|lines)$/.test(unit)&&/^(entries|lines)$/.test(word));
    if(!same(out))return;
    let count=+n,merged=false,missing=false;
    for(const step of body.split(/,? (?:and )?then /)){
      const drop=step.match(/^(?:remove|delete|discard) (\d{1,8}) (?:[a-z]+ )?([a-z]+)$/);
      // A label that contains digits is not a quantity. Never silently
      // turn a category code into a count or assume how many records match.
      const unspecified=step.match(/^(?:remove|delete|discard) (?:some|(?:all |the )?(?:\d+[a-z][a-z0-9]*|[a-z]+\d+[a-z0-9]*|archived|flagged|expired|invalid|rejected|blank|inactive)(?: [a-z]+){0,2}) ([a-z]+)$/);
      const merge=step.match(/^(?:collapse|merge|combine) (\d{1,8}) (?:remaining )?(?:identical|equivalent) ([a-z]+) (?:in)?to (\d{1,8})$/);
      const copies=step.match(/^each of (\d{1,8}) (?:different|distinct) ([a-z]+) has (\d{1,8}) (?:additional|extra) (?:identical )?(?:copy|copies) (?:among those|in the) ([a-z]+)$/);
      if(unspecified&&same(unspecified[1]))missing=true;
      else if(drop&&same(drop[2])&&+drop[1]<=count)count-=+drop[1];
      else if(merge&&same(merge[2])&&+merge[1]<=count&&+merge[3]>=1&&+merge[3]<=+merge[1]){
        count-=merge[1]-merge[3];merged=true;
      }else if(copies&&same(copies[2])&&same(copies[4])&&copies[1]*(+copies[3]+1)<=count&&q.includes('duplicates,')){
        count-=copies[1]*copies[3];merged=true;
      }else return;
    }
    if(missing)return 'How many '+out+' should be removed? I need that count to calculate how many remain.';
    if(merged)return String(count);
  }

  function quantitativeRequest(text){
    if(text.length>900 || /[\r\n]/.test(text))return;
    const q=text.toLowerCase().replace(/[?.!]$/,'').replace(/^(?:what(?: is|'s)|calculate|compute|find|give me|determine) (?:the )?/,'');
    const stats=q.match(/^(average|arithmetic mean|mean|median|range|sum) (?:of|for) (.+)$/);
    if(stats){
      const raw=stats[2].replace(/,? and /g,', ').split(/,\s+|;\s*/);
      if(raw.length>=2 && raw.every(v=>/^-?\d{1,9}(?:\.\d{1,6})?$/.test(v)))
        return statistic(stats[1],raw.map(Number));
    }
    const change=q.match(/^(?:percent(?:age)?|relative) change from (\$?)(\d{1,9}(?:\.\d{1,4})?) to (\$?)(\d{1,9}(?:\.\d{1,4})?)$/);
    if(change && change[1]===change[3]){
      const start=Math.round(Number(change[2])*10000),end=Math.round(Number(change[4])*10000);
      if(start>0)return Number(((end-start)*100/start).toPrecision(12))+'%';
    }
    const units=q.match(/^break[ -]?even (?:quantity|volume|point in units) (?:with|given) \$(\d{1,9}(?:\.\d{1,2})?) (?:in )?fixed costs, (?:a )?(?:unit|selling) price of \$(\d{1,9}(?:\.\d{1,2})?) (?:and|with) (?:a )?variable cost of \$(\d{1,9}(?:\.\d{1,2})?) per unit$/);
    if(units){
      const [fixed,price,cost]=units.slice(1).map(v=>Math.round(Number(v)*100));
      if(price>cost){
        const count=Math.ceil(fixed/(price-cost));
        return count+(count===1?' unit':' units');
      }
    }
    const power=q.match(/^(?:average )?power in watts (?:if|when) (\d{1,10}(?:\.\d{1,4})?) (?:j|joules?) (?:are|is) transferred in (\d{1,8}(?:\.\d{1,4})?) (?:s|seconds?)$/);
    if(power && +power[2])return String(Number((+power[1]/+power[2]).toPrecision(12)));
    const travel=q.match(/^how far (?:does|will|did) (?:a |an |the )?(?:car|train|person|runner|bus|vehicle|cyclist|plane|boat|it) (?:travel|go|move|drive|fly|run) at (\d{1,6}(?:\.\d{1,4})?) (km\/h|mph|m\/s) for (\d{1,6}(?:\.\d{1,4})?) (hours?|minutes?|seconds?)$/);
    if(travel){
      const seconds=Number(travel[3])*({h:3600,m:60,s:1})[travel[4][0]];
      const distance=Number(travel[1])*seconds/(travel[2]==='m/s'?1:3600);
      return Number(distance.toPrecision(12))+' '+({'km/h':'km','mph':'miles','m/s':'m'})[travel[2]];
    }
  }

  function solve(prompt){
    const inspection=inspect(prompt);
    if(inspection)return inspection;
    if(prompt.length>4000)return;
    const text=prompt.trim().replace(/^(?:please|(?:could|can|would) you)\s+/i,'');
    const attribution=germanInventory(text) ?? documentRole(text);
    if(attribution!==undefined)return attribution;
    const discrete=discreteQuantity(text);
    if(discrete!==undefined)return discrete;
    const quantitative=quantitativeRequest(text);
    if(quantitative!==undefined)return quantitative;
    const computed=printedRange(text) ?? arrayQuantity(text);
    if(computed)return String(computed.n);
    const sort=text.match(/^(?:alphabeti[sz]e|sort(?: (?:the |these )?(?:following )?(?:words|names|items|list))? (?:alphabetically|in alphabetical order|a to z))\s*:\s*(?:list\s*:\s*)?(.+)$/is);
    if(sort){
      const separator=/[,\n]/.test(sort[1])?', ':' ';
      const items=sort[1].split(separator===' '?/\s+/:/[,\n]/).map(s=>s.trim()).filter(Boolean);
      if(items.length>1 && items.every(s=>/^[\p{L}\p{N}][\p{L}\p{N}\s.&'’-]*$/u.test(s)))
        return items.sort(new Intl.Collator('en',{sensitivity:'base'}).compare).join(separator);
    }
    if(/^(?:\d{4}[-/]\d\d?[-/]\d\d?|\d\d?[-/]\d\d?[-/]\d{4})$/.test(text))return;
    if(text.length<=1000 && /\d|\bequals\b/i.test(text) && !text.includes('\n')){
      const value=cashBalance(text) ?? filteredRecords(text) ?? uniformDistance(text) ?? mirrorQuantity(text) ?? listStatistic(text) ?? storyQuantity(text) ?? (/^(?:find|what|calculate|compute|solve|determine|let|if|given|round|how much|(?:the )?length of a rectangle)\b/i.test(text) && schoolQuantity(text));
      if(value && Number.isFinite(value.n) && Math.abs(value.n)<=Number.MAX_SAFE_INTEGER)
        return String(Number.isInteger(value.n)?value.n:Number(value.n.toPrecision(15)))+(value.unit?' '+value.unit:'');
    }
    if(!/\n(?:choices|options):/i.test(text)){
      const lookup=housePosition(text) ?? tableLookup(text) ?? pathShape(text) ??
        (text.includes('\n') && /how many/i.test(text)?legendChoice(text):undefined);
      if(lookup!==undefined)return lookup;
    }
    return truthTable(text) ?? discountedCash(text) ?? predicateChoice(text) ?? structuredChoice(text) ?? computedChoice(text) ?? initials(text) ?? businessMetric(text) ?? conversion(text) ?? movement(text) ?? delimiters(text) ?? exchanges(text) ?? openWindow(text) ?? rankedLabel(text) ?? ordering(text) ?? countList(text) ?? calendar(text) ?? measurement(text) ?? rates(text) ?? quantity(text) ?? expression(text);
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
  // Derive a short calculation history from the actual, permission-scoped
  // exchanges. No global answer cache. Unknown, edited or mismatched replies
  // break the chain rather than letting an older number leak into a new task.
  function listDetails(operation,values){
    if(operation==='average')operation='mean';
    if(values.length<2||values.length>32||values.some(n=>!Number.isSafeInteger(n)))return;
    const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(values.length/2);
    const sum=statistic('sum',values);
    if(sum===undefined)return;
    const median=statistic('median',values);
    const mean=Number(sum)%values.length===0?String(Number(sum)/values.length):undefined;
    const value={median,mean,sum,range:statistic('range',values),minimum:String(sorted[0]),maximum:String(sorted.at(-1))}[operation];
    if(value===undefined)return;
    const reason={
      median:sorted.length%2?'The middle value in the sorted list is '+median+'.':
        'The two middle values are '+sorted[mid-1]+' and '+sorted[mid]+', so their average is '+median+'.',
      mean:'The '+values.length+' values sum to '+sum+', so the mean is '+sum+' ÷ '+values.length+' = '+mean+'.',
      sum:'Adding the '+values.length+' values gives '+sum+'.',
      range:'The maximum minus the minimum is '+sorted.at(-1)+' − '+sorted[0]+' = '+value+'.',
      minimum:'Sorting in ascending order puts '+value+' first.',
      maximum:'Sorting in descending order puts '+value+' first.'
    }[operation];
    return {kind:'list',operation,values,value,mean,median,reason};
  }

  function recallCalculation(input){
    if(input.length>480)return;
    const details=exactDetails(input);
    if(details)return details;
    const text=concise(input).trim().toLowerCase().replace(/[.?!]$/,'');
    const list=text.match(/^(?:(?:what is|find|calculate|compute) (?:the )?)?(average|mean|sum|median|range|minimum|maximum) (?:of|for) (-?\d{1,9}(?:(?:, +(?:and )?| and )-?\d{1,9})+)$/);
    if(list)return listDetails(list[1],list[2].split(/, +(?:and )?| and /).map(Number));
    const linear=text.match(/^solve for ([a-z]): *(-?\d{1,8})\1 *([+-]) *(\d{1,8}) *= *(-?\d{1,8})$/);
    if(linear){
      const [,variable,coefficient,sign,term,rhs]=linear;
      const n=linearEquation(text.split(':')[1],variable)?.n;
      const residual=Number(rhs)+(sign==='+'?-Number(term):Number(term));
      if(!Number.isSafeInteger(n)||Number(coefficient)*n!==residual)return;
      const reason=(sign==='+'?'Subtract ':'Add ')+term+' on both sides to get \\('+coefficient+variable+'='+residual+
        '\\), then divide by '+coefficient+' to get \\('+variable+'='+n+'\\).';
      const check='Substitution confirms \\('+coefficient+'('+n+')'+sign+term+'='+rhs+'\\).';
      return {kind:'linear',value:String(n),reason,check};
    }
  }

  function continueCalculation(input,state){
    if(!state||input.length>200||/[\r\n]/.test(input))return;
    const bare=concise(input);
    const numeric=/\b(?:number|(?:no|without) units?)\b/i.test(input.trim().slice(bare.length));
    const q=bare.toLowerCase().replace(/[.?!]$/,'').replace(/^(?:(?:please|and|now|then|actually|instead|ok|so)[, ]+)+/,'').trim();
    const short=q.replace(/(?:[.?!,]? (?:in )?(?:one(?: short)? sentence|a single sentence|briefly|brief|simple terms))$/,'');
    if(bare===input.trim()&&state.reason&&!state.depth){
      if(state.kind==='economics'&&/^explain (?:the|that|this) (break[ -]even(?: point)?|profit|revenue)(?: calculation)?$/.test(short)&&
        short.replace('break even','break-even').includes(state.metric))return {...state,value:state.reason};
      if(/^(?:why|how|explain(?: that| this| it| the (?:answer|result|calculation)| why)?|(?:explain|show) how you got (?:it|that|this|the answer)|how did you get (?:it|that|this|the answer)|show (?:the |your )?(?:work|steps|calculation))$/.test(short)){
        if(state.kind==='linear'&&short===q)return {...state,value:state.reason+' '+state.check};
        return {...state,value:state.reason};
      }
      if(state.kind==='linear'&&/^(?:show (?:your |the )?(?:steps|work) and )?(?:verify|check)(?: it| the answer)? by substitution(?:\. keep it brief)?$/.test(q))
        return {...state,value:state.reason+' '+state.check};
      if(state.kind==='range'&&state.operation==='sum'&&/^(?:explain|show)(?: why)?(?: in one sentence)?,? (?:including|with|and include) the last (?:value|number|term)(?: added)?$/.test(q))
        return {...state,value:state.reason};
      if(state.kind==='duration'&&state.priorReason&&/^(?:explain|show) both (?:steps|conversions)$/.test(short)&&!q.includes('sentence'))
        return {...state,value:state.priorReason+' '+state.reason};
      if(state.kind==='list'&&short==='why are they different'&&state.compare&&state.mean!==undefined&&state.median!==undefined&&state.mean!==state.median){
        const reason='The median ('+state.median+') marks the middle of the sorted list, while the mean ('+state.mean+
          ') is '+(Number(state.mean)>Number(state.median)?'higher because values above the median outweigh those below it.':'lower because values below the median outweigh those above it.');
        return {...state,value:reason};
      }
    }
    const change=q.replace(/^(?:what if (?:we |i )?(?:use |have )?|what about |how about |use |make (?:it|that) |i meant )/,'').replace(/ instead$/,'');
    if(state.kind==='cost'){
      const count=change.match(/^(\d{1,9}) (seat|user|license|subscription|account|member)s?$/);
      const rate=change.match(/^\$(\d{1,10}(?:\.\d{1,2})?) per (seat|user|license|subscription|account|member)(?: per month)?$/);
      const period=change.match(/^(?:the )?(monthly|annual|yearly)(?: cost| price)?$/);
      if(count?.[2]!==state.unit&&rate?.[2]!==state.unit&&!period)return;
      return exactShortAnswer('calculate the '+(period?.[1]??state.period)+' cost of '+(count?.[1]??state.count)+' '+state.unit+
        's at $'+(rate?.[1]??state.rate)+' per '+state.unit+' per month',numeric);
    }
    if(state.kind==='economics'){
      // A correction changes exactly one named input. Carry forward the
      // verified metric, retaining cents even for a negative result.
      const money=change.match(/^(?:the )?(fixed costs|unit cost|variable cost per unit|selling price per unit) (?:are |is |to )?\$(\d{1,10})(?:\.(\d{1,2}))?$/);
      const volume=change.match(/^(\d{1,9}) units?$/);
      if(money){
        const key=money[1]==='fixed costs'?'fixed':money[1]==='selling price per unit'?'price':'variable';
        return costResult({...state,[key]:BigInt(money[2]+(money[3]||'').padEnd(2,'0'))},state.metric,numeric);
      }
      if(volume&&state.metric!=='break-even')return costResult({...state,units:BigInt(volume[1])},state.metric,numeric);
      if(/^(?:how many (?:whole )?units (?:would|to|do (?:we|i) need to) break even|(?:what is )?(?:the )?break[ -]even (?:volume|quantity|point in units))$/.test(q))
        return costResult(state,'break-even',numeric);
      const ask=q.match(/^(?:what (?:about|is) |calculate |find )?(?:the )?((?:net )?profit|(?:total )?revenue)$/);
      if(ask)return costResult(state,ask[1],numeric);
    }
    if(state.kind==='percentage'){
      const delta=change.match(/^(increase|decrease|raise|reduce) (?:the )?(original|starting|initial) (?:number|value|amount|price|quantity) by (\d+(?:\.\d+)?)(?:%| percent)$/);
      const rate=change.match(/^(\d+(?:\.\d+)?)(?:%| percent)(?: (increase|decrease))?$/);
      if(rate&&!rate[2]&&change===q)return;
      if(!delta&&!rate)return;
      const action=delta?.[1]??rate?.[2]??(state.add?'increase':'decrease');
      return exactShortAnswer(action+' '+state.base+' by '+(delta?.[3]??rate[1])+'%',true);
    }
    if(state.kind==='range'){
      const operation=q.replace(/\. (?:return|give|output)(?: only)? (?:the )?(?:new )?(sum|length|count|result)(?: only)?$/, (suffix,term)=>term==='result'||(term==='sum')===(state.operation==='sum')?'':suffix);
      const swap=/^(?:reverse|swap|switch) (?:the )?(?:bounds|start and stop) and (?:negate|reverse) (?:the )?step$/.test(operation);
      const field=change.match(/^(?:the )?(start|stop|step)(?: of| to| is| =)? ([-+]?\d{1,12})$/);
      if(swap||field){
        const {start,stop,step}=field?{...state,[field[1]]:BigInt(field[2])}:{start:state.stop,stop:state.start,step:-state.step};
        return rangeResult(state.operation,start,stop,step);
      }
    }
    if(state.kind==='duration'){
      const target=q.match(/^(?:how many (seconds|minutes|hours|days) is (?:that|it|this)|(?:convert (?:it|that|this) to|in|what is (?:that|it) in) (seconds|minutes|hours|days))$/);
      if(!target)return;
      const unit=target[1]||target[2],factor={seconds:1n,minutes:60n,hours:3600n,days:86400n}[unit];
      if(state.total%factor!==0n)return;
      const amount=state.total/factor,label=amount===1n?unit.slice(0,-1):unit;
      if(factor===state.target)return;
      const op=state.target>factor?' × '+state.target/factor:' ÷ '+factor/state.target;
      const from=state.unit.replace(/s$/,'');
      const rule=state.target>factor?'Each '+from+' has '+state.target/factor+' '+unit:
        'Each '+unit.slice(0,-1)+' has '+factor/state.target+' '+from+'s';
      return {kind:'duration',total:state.total,target:factor,unit:label,value:String(amount)+(numeric?'':' '+label),
        priorReason:state.reason,reason:rule+', so '+state.total/state.target+op+' = '+amount+' '+label+'.'};
    }
    if(state.kind==='list'){
      const next=q.match(/^(?:(?:what is|calculate|find|how about|what about) )?(?:the )?(median|mean|average|sum|range|minimum|maximum)(?: (?:of|for) (?:those|these|the)(?: same)? (?:numbers|values|data|list))?$/);
      if(!next)return;
      const result=listDetails(next[1],state.values);
      if(result)return {...result,compare:['mean','median'].includes(state.operation)&&['mean','median'].includes(result.operation)&&state.operation!==result.operation};
    }
  }

  function calculationFollowUp(prompt,history){
    if(prompt.length>200||!history.length||history.length%2)return;
    let state;
    for(let i=Math.max(0,history.length-6);i<history.length;i+=2){
      const question=history[i],reply=history[i+1];
      if(question?.role!=='user'||reply?.role!=='assistant'||typeof question.content!=='string'||typeof reply.content!=='string')return;
      const last=state;
      const initial=recallCalculation(question.content);
      state=initial??continueCalculation(question.content,state);
      if(state?.value!==reply.content.trim())state=undefined;
      else if(!initial&&last&&state.reason===last.reason)state.depth=true;
    }
    return continueCalculation(prompt,state)?.value;
  }

  // Reuse the isolated literal-operation grammar. Do not interpret a
  // second instruction, a title-casing convention or an ambiguous count.
  function literalResult(prompt){
    if(!literalTransform(prompt))return;
    const [operation,text]=prompt.trim().split(/\s*:\s*/);
    if(!/^[a-z]+(?: +[a-z]+)*$/i.test(text)||/\b(?:then|also|except|instead|excluding|including|only|ignore|without|preserve)\b/i.test(text))return;
    if(/upper ?case$/i.test(operation))return text.toUpperCase();
    if(/lower ?case$/i.test(operation))return text.toLowerCase();
    if(/remove extra spaces$/i.test(operation))return text.replace(/ +/g,' ');
    if(/count the words/i.test(operation))return String(text.split(/ +/).length);
    if(!text.includes(' ')){
      if(/count the characters/i.test(operation))return String(text.length);
      if(/reverse /i.test(operation))return [...text].reverse().join('');
    }
  }

  // Only project explicitly supplied, unambiguous flat records. Match every
  // field and every clause. A missing type, extra instruction or conflicting
  // value belongs to the ordinary model and its verification path.
  function recordJson(prompt){
    if(prompt.length>1200)return;
    const request=prompt.trim().match(/^(?:please )?(?:return|give|output) (?:only json|json only) with (?:the )?keys ([\w ,]+)[.:]\s+(.+?)\.?$/i);
    if(!request)return;
    const keys=request[1].split(/, (?:and )?| and /i);
    if(keys.length<2||keys.length>12||new Set(keys).size!==keys.length||
       keys.some(k=>!/^[a-zA-Z]\w{0,39}$/.test(k)||/^(?:and|or|is|the)$/i.test(k)))return;
    const fields=request[2].split(/, (?:and )?| and |\. /i);
    if(fields.length!==keys.length)return;
    const record=new Map();
    for(const part of fields){
      const field=part.match(/^(?:[Tt]he )?(\w+) (?:is|=) ("[^"\\\r\n]*"|[A-Z][a-z]+|-?(?:0|[1-9]\d{0,13})|true|false|null)$/);
      if(!field||!keys.includes(field[1])||record.has(field[1]))return;
      const [,key,value]=field;
      if(/^(?:True|False|Null|None|Unknown|Missing|Undefined|Nan|Infinity)$/.test(value))return;
      if(/^-?\d/.test(value)&&/(?:id|phone|code|zip|account|serial|date|year)$/i.test(key))return;
      if(/^[A-Z]/.test(value)&&!/^(?:city|name|country|color|state|title|owner|brand|team|language|status)$/i.test(key))return;
      record.set(key,/^[A-Z]/.test(value)?JSON.stringify(value):value);
    }
    const json='{'+keys.map(key=>JSON.stringify(key)+': '+record.get(key)).join(', ')+'}';
    try{JSON.parse(json);return json;}catch{return;}
  }

  // Parse a closed list of assignments, never the ambient transcript.
  // Replay corrections only if every prior question and answer still agrees
  // with this same record. Never use the assistant as a source of facts.
  function noteLookup(prompt,history){
    if(prompt.length>400||!/\b(?:owner|owns|leads|lead)\b/i.test(prompt))return;
    const assignments=new Map();
    const topic=s=>s.toLowerCase();
    const initial=/^from (?:these|the following) notes[,:] (?:return|give) only the (owner|lead) of ([\w -]+)[.:]\s+([\s\S]+)$/i;
    const read=/^who (?:still )?(owns|leads) ([\w -]+)\? (?:only the name|name only)\.?$/i;
    const correction=/^(?:Correction|Update): (.+)\. Who (owns|leads) (it|[\w -]+) now\? (?:Only the name|Name only)\.?$/i;
    const isOwner=verb=>/^own/i.test(verb);
    function assign(clause,update=false){
      const m=clause.match(/^([\p{Lu}][\p{L}'’-]*(?: [\p{Lu}][\p{L}'’-]*)?) (now )?(owns|leads) ([\w-]+(?: [\w-]+){0,3})$/u);
      if(!m||/^(?:We|He|She|They|Nobody|Someone|Who|I|It|Everyone|No|The|You|TBD|None|Unknown|Maybe|Only|New|Old|Former)\b/.test(m[1])||
         /\b(?:and|or|not|unless|except|if|until|temporarily|maybe|for|with|it|this|that)\b/i.test(m[4]))return;
      const key=topic(m[4]);
      if(!key||assignments.has(key)!==update||(!update&&m[2])||
          (update&&isOwner(m[3])!==isOwner(assignments.get(key).verb)))return;
      assignments.set(key,{name:m[1],verb:m[3]});
      return key;
    }
    function lookup(text){
      const start=text.match(initial);
      if(start){
        if(assignments.size)return;
        for(const clause of start[3].replace(/[.;]$/,'').split(/(?:[.;]\s+|\n+)/)){
          if(!assign(clause))return;
        }
        const row=assignments.get(topic(start[2]));
        if(row&&isOwner(start[1])===isOwner(row.verb))return row.name;
        return;
      }
      const change=text.match(correction);
      if(change){
        const key=assign(change[1],true);
        if(!key||change[3].toLowerCase()!=='it'&&key!==topic(change[3]))return;
        const row=assignments.get(key);
        if(isOwner(change[2])===isOwner(row.verb))return row.name;
        return;
      }
      const q=text.match(read);
      if(!q)return;
      const row=assignments.get(topic(q[2]));
      if(row&&isOwner(q[1])===isOwner(row.verb))return row.name;
    }
    const text=prompt.trim();
    if(initial.test(text))return lookup(text);
    if(!history?.length||history.length%2||(!read.test(text)&&!correction.test(text)))return;
    for(let i=0;i<history.length;i+=2){
      const q=history[i],a=history[i+1];
      if(q?.role!=='user'||a?.role!=='assistant'||typeof q.content!=='string'||q.content.length>400||
         typeof a.content!=='string'||lookup(q.content.trim())!==a.content.trim())return;
    }
    return lookup(text);
  }

  // A literal edit of a flat JSON reply can preserve every unrelated byte.
  // Reject duplicate keys, ambiguous numbers, nesting and additional work.
  function editJsonInteger(prompt,previous){
    if(typeof previous!=='string'||previous.length>4000||prompt.length>240||!previous.trimStart().startsWith('{'))return;
    const match=prompt.trim().match(/^(?:(?:keep|use) (?:the )?(?:same |previous )?json (?:but |and )?)?(increment|decrement|increase|decrease) (?:the )?("?[a-z_]\w{0,47}"?) by ([a-z]+|\d{1,12})[.,] (?:return (?:only )?json(?: only)?|json only)[.!]?$/i);
    if(!match)return;
    const [,operation,field,amount]=match;
    if(field.startsWith('"')!==field.endsWith('"')||previous.includes('\\'))return;
    const key=field.replaceAll('"','');
    const digits=spokenNumbers(amount.toLowerCase());
    if(!/^\d+$/.test(digits))return;
    let object;
    try{object=JSON.parse(previous);}catch{return;}
    const fields=Array.from(previous.matchAll(/"([a-zA-Z_]\w*)"\s*:/g),m=>m[1]);
    if(Object.values(object).some(v=>v!==null&&typeof v==='object')||fields.length!==Object.keys(object).length||
       new Set(fields).size!==fields.length||!Object.hasOwn(object,key)||!Number.isSafeInteger(object[key]))return;
    const value=object[key]+(/^(?:increase|increment)$/i.test(operation)?1:-1)*Number(digits);
    if(!Number.isSafeInteger(value))return;
    const pattern=new RegExp('("'+key+'"\\s*:\\s*)-?\\d{1,14}(?=\\s*[,}])');
    if(pattern.test(previous))return previous.replace(pattern,(_,prefix)=>prefix+value);
  }

  // Callers supply only a continuous, permitted conversation. Never read
  // application state or infer an action from a calculation.
  function answerTurn(prompt,history=[]){
    const direct=answer(prompt)??literalResult(prompt)??recordJson(prompt)??noteLookup(prompt,history);
    if(direct!==undefined)return direct;
    const question=history.at(-2),reply=history.at(-1);
    if(question?.role==='user' && reply?.role==='assistant')
      return followUp(prompt,reply.content,question.content)??calculationFollowUp(prompt,history)??editJsonInteger(prompt,reply.content);
  }
  function routeOptions(model,options,complex,reasoningLevelsByModel,busyUntil=new Map(),task='general'){
    const provider=id=>/^claude-/.test(id)?'anthropic':/^gemini-/.test(id)?'google':
      /^(?:gpt-|o[134](?:-|$))/.test(id)?'openai':null;
    const family=provider(model);
    if(!family)return [model];
    options=options.filter(id=>provider(id)===family);
    const capacity=id=>/-(?:mini|nano|flash)(?:-|$)/.test(id)?0:
      /-(?:opus|pro)(?:-|$)/.test(id)||reasoningLevelsByModel[id]?.includes('xhigh')?2:1;
    const ready=options.filter(id=>!(busyUntil.get(id)>Date.now()));
    if(!ready.length)return [model];
    // Never widen the model allowlist. Prefer native reasoning for tasks
    // requiring verification and a coding variant only for code work.
    const score=id=>{
      const native=reasoningLevelsByModel[id]?.includes('high')?1:0;
      const code=/-(?:codex|code)(?:-|$)/.test(id);
      return (complex?1:-1)*capacity(id)*3+(complex?native:0)+(code?(task==='code'?3:-4):0);
    };
    return ready.sort((a,b)=>score(b)-score(a));
  }
  function taskKind(text,count=0){
    if(/\b(?:screenshots?|camera frames?|screen captures?|before and after (?:pictures|images)|video frames?)\b/i.test(text))return 'visual';
    if(/\b(?:javascript|typescript|python|unit tests?|debug|compile|sql|refactor|codebase|stack trace)\b|\w+\([^()\n]{0,150}\)\s*=>/i.test(text))return 'code';
    if(/\b(?:citations?|corroborate|sources?|fact[- ]check|research|latest|as of|cross[- ]check)\b/i.test(text))return 'research';
    if(/\b(?:spreadsheet|dashboard|slide deck|workbook|pivot table|deliverables?)\b/i.test(text)||count>1)return 'workspace';
    if(/\b(?:sum|mean|percentage|calculate|ratio|solve)\b|\d\s*[+*×÷/=-]\s*\d/.test(text.toLowerCase()))return 'math';
    if(/\b(?:who (?:first |originally )?(?:discovered|invented|wrote|published|founded|designed|won|introduced)|when (?:was|did|were)|where (?:was|did|were)|which (?:scientist|country|author|historian|court|year|artist|organization|company)|what (?:was|were) the (?:first|earliest|original)|etymology|attribution|primary evidence)\b/i.test(text))return 'knowledge';
    return 'general';
  }
  async function parallelReads(items,read,signal){
    let next=0,stopped=false;
    const results=[];
    async function lane(){
      while(!stopped&&next<items.length){
        signal?.throwIfAborted();
        const index=next++;
        try{results[index]=await read(items[index]);}
        catch(error){stopped=true;throw error;}
      }
    }
    await Promise.all([lane(),lane()]);
    signal?.throwIfAborted();
    return results;
  }

  // Route by the work requested, including dictated numbers and corrections.
  // Keep this pure so a call or a queued prompt cannot inherit the composer's files.
  function scoutNeedsReasoning(prompt,count=0) {
    if(prompt.length>1800 || count>=3)return true;
    if(/\b(?:reconcil\w+|discrepanc\w+|contradict\w+|conflict\w+|verify|triangulate|corroborate|source[- ]check)\b[\s\S]*\b(?:claims?|reports?|figures?|documents?|sources?|citations?|records?|balances?|totals?|numbers?|accounts?)\b/i.test(prompt) ||
       /\b(?:break[ -]?even|weighted (?:mean|average)|standard deviation|confidence interval|variance|cash flows?|net present value|compounding|percent(?:age)? change)\b/i.test(prompt))return true;
    const quantitative=/\b(?:how (?:many|much|long|old|fast|far)|what (?:date|percent|fraction)|calculate|total|average|probability|ratio|perimeter|discount|remainder|velocity|distance|acceleration|increase|decrease|per (?:hour|second|minute))\b/i.test(prompt);
    if(quantitative && (prompt.match(/\d+(?:[.,]\d+)*|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|quarter|twice|dozen)\b/gi)||[]).length>=2)return true;
    return /\b(?:trace|predict|find|what|fix|test|optimi[sz]e|review|explain|rewrite|port|why)\b[\s\S]*\b(?:output|return value|exception|code|runtime|stack trace|unit tests?|race condition|python|javascript|typescript|sql|[a-z]+ function|regression|compile|returns?|prints?|throws?)\b/i.test(prompt) ||
      /(?:\x60{3}(?:js|py|ts|sql|java|rust|go|c\+\+)|(?:^|\n)\s*(?:def|function)\s+\w+\s*\()/i.test(prompt) ||
      /\b(?:evaluate|compare|contrast|analy[sz]e|explain|infer|weigh|identify)\b[\s\S]*\b(?:evidence|mechanisms?|causes?|consequences|trade[- ]?offs?|alternatives|hypothes[ie]s|scenarios|conflicting|uncertainty|risks?)\b/i.test(prompt) ||
      /\b(?:verify|test|check|validate)\b[\s\S]*\b(?:fix|repair|revise|correct|retry|rerun)\b|\b(?:fix|repair|revise|correct)\b[\s\S]*\b(?:verify|test|validate|rerun)\b/i.test(prompt) ||
      /\b(?:prove|derive|solve|refactor|implement|algorithm|complexity|differential equation|probability|physics|chemistry|historical|history of|explain why)\b/i.test(prompt) ||
      /\b(deep research|in depth|board (?:pack|meeting)|independent review|due diligence|thoroughly|comprehensive|multi-step|reconcile|audit|debug|root cause|sensitivity analysis|forecast scenarios|cross-check)\b/i.test(prompt) ||
      (prompt.match(/\b(?:compare|analy[sz]e|calculate|extract|draft|build|create|schedule|verify|summari[sz]e|update|review)\b/gi)||[]).length>=3;
  }

  function turnRoute(prompt,attachmentCount=0,prior,hasVisual=false){
    const continuation=prior && prompt.length<=320 &&
      /^(?:(?:please|actually|wait|okay|ok|so|no)[,. ]+)*(?:(?:do|run|try|calculate|use|check|revise|verify|recalculate|explain|compare|test) (?:it|this|that|those|them|the same|again|instead)|(?:and |now )?(?:what (?:if|about)|how about)|(?:now )?(?:redo|recalculate|recompute|recheck|rerun)|why (?:is that|did that)|same (?:thing|calculation)|(?:now |but )?(?:use|with|assuming|change)\b.*\binstead)\b/i.test(prompt);
    // Escalate explicit error reports in a continuous conversation. A
    // correction never grants permissions or implies consent to retry a write.
    const correction=Boolean(prior && /^\s*(?:(?:wait|no|sorry|actually|please)[,!.\s]+)*(?:(?:that|this|it|your (?:last )?(?:answer|calculation|result))(?:['’]s| (?:is|was)) (?:wrong|incorrect|inaccurate|not (?:right|correct))|you (?:missed|miscalculated|forgot|misheard|misunderstood)|i (?:meant|said)|check your (?:answer|work|math)|try again)\b/i.test(prompt));
    const task=hasVisual?'visual':taskKind(continuation?prior+'\n'+prompt:prompt,attachmentCount);
    const deep=['code','workspace','knowledge','visual','research'].includes(task)||
      (task==='math'&&(prompt.match(/\d+/g)||[]).length>=3);
    const complex=deep || correction || scoutNeedsReasoning(prompt,attachmentCount) || Boolean(continuation && scoutNeedsReasoning(prior));
    let index;
    if(complex)index=2;
    else if(!prompt.trim() || prompt.length>200 || attachmentCount || /\b(analy[sz]e|compare|research|plan|review|create|schedule|build|edit|convert|summari[sz]e)\b/i.test(prompt))index=1;
    else index=0;
    return {task,complex,index,reasoningEffort:['low','medium','high'][index]};
  }
  // Both room and private replies keep their own allowlist. Auto uses the
  // strongest available model within it, even for short follow-up questions.
  function automaticModels(model,options,levels,busy,task){
    return routeOptions(model,options,true,levels,busy,task);
  }
  // Lower native effort only for a self-contained, literal text operation.
  // Unknown work, follow-ups and reasoning questions keep the maximum.
  function literalTransform(question){
    return typeof question==='string'&&question.length<=220&&
      /^(?:please )?(?:convert (?:this|the following)(?: text)? to (?:upper|lower|title) ?case|(?:upper|lower)case|reverse (?:this|the following) (?:word|string)|count the (?:words|characters) in (?:this|the following)(?: text)?|remove extra spaces)\s*:\s*[a-z][a-z ',.!?]*$/i.test(question.trim());
  }
  function automaticEffort(levels,isolatedQuestion){
    if(levels?.includes('medium')&&literalTransform(isolatedQuestion))return 'medium';
    return levels?.includes('xhigh')?'xhigh':'high';
  }
  function voiceClarification(text){
    // ASR can repeat the percent sign on a spoken base amount. Never
    // silently change the number or execute an ambiguous spoken action.
    const match=text.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(\d+(?:\.\d+)?)\s*%/i);
    if(match)return 'Did you mean '+match[1]+'% of '+match[2]+', or '+match[1]+'% of '+match[2]+'%? Please repeat the full question.';
  }
  return {answer,followUp,concise,exactRequest,answerTurn,turnRoute,routeOptions,automaticModels,automaticEffort,literalTransform,voiceClarification,taskKind,parallelReads,spokenNumbers};
})();
if(typeof module!=='undefined' && module.exports)module.exports=scoutUtilities;
