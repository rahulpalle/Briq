import {clean,digits} from './visual-values.mjs';

const weekdays='Monday Tuesday Wednesday Thursday Friday Saturday Sunday Today Tomorrow'.split(' ');
const day=/\b(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|tomorrow|today)\b/i;
const clock='(\\d{1,2})(?::(\\d{2}))?\\s*([ap]m)?';
const range=new RegExp('(?:^|\\s)'+clock+'\\s*(?:to|until|through|[-–]|and)\\s*'+clock+'(?!\\d)','gi');
const pad=n=>String(n).padStart(2,'0');
const time=n=>pad(Math.floor(n/60))+':'+pad(n%60);
const minutes=(h,m,ap)=>{
  if(+h>23||+m>59||(ap&&(!+h||+h>12)))return NaN;
  return (ap?+h%12+(ap==='pm'?12:0):+h)*60+Number(m||0);
};
function normalize(t){
  return digits(t.replace(/\b(\w+) (thirty|fifteen|forty five)\b/gi,(_,h,m)=>/^\d{1,2}$/.test(digits(h))?digits(h)+':'+digits(m):_)).toLowerCase().replace(/\bnoon\b/g,'12pm').replace(/\bmidnight\b/g,'12am')
    .replace(/([ap])\.\s*m\.?/g,'$1m').replace(/(\d) thirty\b/g,'$1:30');
}
export function hasSlot(t){
  return day.test(t)&&!!normalize(t).match(range);
}
export function availability(entries){
  const slots=new Map();
  for(const {name='Team',text} of entries){
    const raw=clean(text),s=normalize(raw);
    const days=Array.from(s.matchAll(new RegExp(day.source,'gi')));
    if(!days.length||/\b(?:launch|deadline|shipped|revenue|closed|sales|meeting runs)\b/i.test(s))continue;
    const person=raw.match(/^([\p{L}'-]+(?: [\p{L}'-]+)?) (?:is (?:available|free|busy|unavailable)|can (?:do|make)|will be free|has time)/iu)?.[1];
    const who=person&&!/^(?:I|we|everyone|it|that|team|today|tomorrow)$/i.test(person)&&!day.test(person)?person:name;
    for(const [i,d] of days.entries()){
      const label=weekdays.find(w=>w.toLowerCase().startsWith(d[0])),key=who.toLowerCase()+'|'+label;
      const part=s.slice(i===0?0:d.index,days[i+1]?.index);
      if(/\b(?:unavailable|not free|can't|cannot|no longer available|busy|not available)\b/.test(part)){
        slots.delete(key);continue;
      }
      const windows=[];
      for(const m of part.matchAll(range)){
        const [,a,b,c,x,y,z]=m;
        if(m[0].includes('and')&&!part.includes('between'))continue;
        if(!c&&!z&&+a<8&&+x<8)continue;
        const am=c||(z==='pm'&&+a%12>+x%12?'am':z);
        const pm=z||(c==='am'&&+x%12<+a%12?'pm':c);
        const start=minutes(a,b,am),end=minutes(x,y,pm);
        if(start<end)windows.push([who,label,time(start),time(end)]);
      }
      if(windows.length)slots.set(key,windows);
    }
  }
  return [...slots.values()].flat().slice(-40);
}

// Intersect only participants who explicitly gave hours, on the same day.
export function commonWindows(rows){
  const people=new Set(rows.map(r=>r[0]));
  if(people.size<2)return [];
  const shared=[];
  for(const d of new Set(rows.map(r=>r[1]))){
    const windows=rows.filter(r=>r[1]===d);
    const boundaries=[...new Set(windows.flatMap(r=>r.slice(2)))].sort();
    for(let i=1;i<boundaries.length;i++){
      const a=boundaries[i-1],b=boundaries[i];
      if(new Set(windows.filter(r=>r[2]<=a&&r[3]>=b).map(r=>r[0])).size!==people.size)continue;
      const last=shared.at(-1);
      if(last&&last[0]===d&&last[2]===a)last[2]=b;
      else shared.push([d,a,b]);
    }
  }
  return shared;
}

const months='January February March April May June July August September October November December'.split(' ');
const month=months.map(m=>m.slice(0,3)+'(?:'+m.slice(3)+')?').join('|');
const date='(\\d{1,2})(?:st|nd|rd|th)?(?:,? (20\\d\\d))?';
const dates=new RegExp('\\b('+month+')\\s+'+date+'\\s*(?:to|through|until|[-–]|and)\\s*(?:the )?(?:('+month+')\\s+)?'+date+'\\b','i');
const index=m=>months.findIndex(x=>x.toLowerCase().startsWith(m.toLowerCase()))+1;
const iso=(m,d,y)=>[y,pad(m),pad(d)].join('-');
export function phaseRange(text,at){
  const t=digits(clean(text)),m=t.match(dates);
  if(!m)return;
  const phase=clean(t.slice(0,m.index).trim().replace(/(?:\s+(?:runs|goes|lasts|starts|is|from|on|between|will|be|scheduled|for|takes|happens))+$/i,'').replace(/^(?:we'll|we will|let's|we're going to|we need to) /i,''));
  if(!phase||phase.length>80)return;
  const start=index(m[1]),end=index(m[4]||m[1]),roll=end<start?1:0;
  const y=Number(m[3]||(m[6]?Number(m[6])-roll:new Date(at||Date.now()).getUTCFullYear()));
  return [phase[0].toUpperCase()+phase.slice(1),iso(start,m[2],y),iso(end,m[5],m[6]||y+roll)];
}
