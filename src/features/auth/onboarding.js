const steps=['Welcome','Profile','Apps','Plan'];
const descriptions=['Choose your workspace color.','Choose your account details.','Select the tools you use, or continue without choosing any.','Choose the plan that best fits your needs.'];
const $=q=>document.querySelector(q), form=$('form'), status=$('#status');
import {createBrowserClient} from '@supabase/ssr';
import {projectUrl,publishableKey} from '../../../deploy/auth-project.mjs';
const client=createBrowserClient(projectUrl,publishableKey);
const catalog={
 Inbox:[
  ['Gmail','mail.google.com'],['iCloud Mail'],['Yahoo Mail'],['Outlook','outlook.cloud.microsoft'],
  ['Proton Mail'],['Slack','slack.com'],['Discord','discord.com'],['Teams','teams.microsoft.com'],
  ['Google Chat','chat.google.com'],['Google Meet','meet.google.com'],['Zoom','zoom.us'],['Google Calendar','calendar.google.com'],
  ['Apple Calendar'],['Outlook Calendar','outlook.cloud.microsoft'],['Proton Calendar'],
  ['Calendly','calendly.com'],['Webex','webex.com'],['Loom','loom.com']
 ],
 Space:[
  ['Google Drive','drive.google.com'],['Dropbox','dropbox.com'],['OneDrive','onedrive.live.com'],['Box','box.com'],
  ['Word','word.cloud.microsoft'],['Excel','excel.cloud.microsoft'],['PowerPoint','powerpoint.cloud.microsoft'],['OneNote','onenote.com'],
  ['Google Docs','docs.google.com'],['Google Sheets','sheets.google.com'],['Google Slides','slides.google.com'],['Notion','notion.so'],
  ['SharePoint','sharepoint.com'],['Coda','coda.io'],['Evernote','evernote.com'],
  ['Microsoft Loop','loop.cloud.microsoft'],['Google Keep','keep.google.com'],['WeTransfer','wetransfer.com']
 ],
 Tools:[
  ['GitHub','github.com'],['Linear','linear.app'],['GitLab','gitlab.com'],['Jira','atlassian.com'],
  ['Asana','asana.com'],['Trello','trello.com'],['ClickUp','clickup.com'],['Airtable','airtable.com'],
  ['Figma','figma.com'],['Miro','miro.com'],['Postman','postman.com'],['Vercel','vercel.com'],
  ['Zapier','zapier.com'],['Todoist','todoist.com'],['monday.com','monday.com'],
  ['Make','make.com'],['n8n','n8n.io'],['Bitbucket','bitbucket.org']
 ]
};
const providers=Object.fromEntries(Object.values(catalog).flat());
const apps=Object.keys(providers);
const groups=Object.fromEntries(Object.entries(catalog).map(([name,entries])=>[name,entries.map(([app])=>app)]));
let group='Inbox';
const colors={get White(){return lightTheme()?'#000':'#fff'},Red:'#fa635e',Orange:'#ff9c55',Yellow:'#ffd65a',Green:'#67ce91',Blue:'#68aaff',Purple:'#b394ff',Pink:'#fc96c8'};
const oldColors={Pearl:'White',Iris:'Purple',Coral:'Red',Amber:'Yellow',Mint:'Green',Sky:'Blue'};
const plans={Free:0,Student:10,Pro:20,Max:100};
function appTile(app,index,action,selected){
 return '<button type="button" class="app-tile" data-action="'+action+index+'" aria-pressed="'+selected+'"><img alt="" data-app-logo="'+app+'" src="'+(onboardingArtwork[app] || workspaceAppIcons[providers[app]])+'"><span>'+app+'</span><small aria-hidden="true">'+(selected?'✓':'+')+'</small></button>';
}
const identity=window.briqIdentity;
const draftKey='briq.onboarding.v1.'+identity.id;
let draft;
try{draft=JSON.parse(localStorage.getItem(draftKey));}catch{}
const state={step:0,color:'White',name:identity.name || '',username:'',apps:[],plan:'Free',...draft};
client.auth.onAuthStateChange((_event,session)=>{
 if(session?.user.id!==identity.id)location.replace('/');
});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=(label,key,type='text',v='',attrs='')=>'<label>'+label+'<input name="'+key+'" type="'+type+'" value="'+esc(v)+'" required '+attrs+'></label>';
const btn=(id,text,cls='')=>'<button type="button" data-action="'+id+'" class="'+cls+'">'+text+'</button>';
const choice=(id,title,detail,on)=>'<button type="button" data-action="'+id+'" class="choice" aria-pressed="'+on+'"><span>'+esc(title)+'</span><small>'+esc(detail)+'</small></button>';
function select(label,key,options) {
  const saved=String(state[key] || '');
  const value=options.find(option=>option.toLowerCase()===saved.toLowerCase()) || saved;
  const choices=[...options];
  if(value && !choices.includes(value)) choices.push(value);
  return '<div class="profile-picker"><strong>'+label+'</strong><details name="profile-fields" data-field="'+key+'">'+
    '<summary aria-label="'+esc(label+': '+(value || 'Select'))+'">'+esc(value || 'Select')+'</summary><div class="profile-options">'+
    choices.map(option=>'<button type="button" data-value="'+esc(option)+'" aria-pressed="'+(option===value)+'">'+esc(option)+'</button>').join('')+
    '</div></details></div>';

}
const ageBands=[[17,'Under 18'],[24,'18–24'],[34,'25–34'],[44,'35–44'],[54,'45–54'],[64,'55–64'],[Infinity,'65+']];
if (state && /^\d+$/.test(state.age)) {
  state.age=ageBands.find(([upper])=>Number(state.age)<=upper)[1];
  save();
}
function save(){localStorage.setItem(draftKey,JSON.stringify(state));}
// Keep the existing White preference as the theme-aware neutral option.
function lightTheme(){return document.documentElement.dataset.theme==='light';}
function colorLabel(name){
 return name==='White' && lightTheme()?'Black':name;
}
window.addEventListener('synchronous-theme',()=>{if(state.step===0)render();});
let lookupTimer, lookupId=0;
const validName=/^[a-zA-Z0-9_]{3,32}$/;
async function available(candidate){
 const {data,error}=await client.rpc('briq_username_available',{candidate}).abortSignal(AbortSignal.timeout(8000));
 if(error || typeof data!=='boolean')throw new Error('Username check unavailable');
 return data;
}
function checkUsername(submitting=false){
 clearTimeout(lookupTimer);
 const id=++lookupId;
 const input=form.elements.username;
 const feedback=$('#username-feedback');
 const value=input.value;
 input.removeAttribute('aria-invalid');
 feedback.textContent='Use 3–32 letters, numbers or underscores.';
 if(!validName.test(value))return;
 feedback.textContent='Checking availability…';
 const check=async()=>{
   let free;
   try{free=await available(value);}catch{free=null;}
   if(id!==lookupId || !input.isConnected || input.value!==value)return;
   feedback.textContent=free===null?'Could not check username. Select Continue to retry.':
     free?'Username available.':'Username taken. Try another.';
   if(free===false)input.setAttribute('aria-invalid','true');
   if(submitting){
     if(free)move(2);
     else input.focus();
   }
 };
 if(submitting)return check();
 lookupTimer=setTimeout(check,350);
}
function render(){
 clearTimeout(lookupTimer);
 lookupId++;
 const i=state.step;
 $('#progress').hidden=false;
 $('#dots').innerHTML=steps.map((_,n)=>'<i class="'+(n<=i?'filled':'')+'"></i>').join('');
 $('#progress').setAttribute('aria-valuenow',String(i+1));
 $('#back').hidden=i===0;
 $('h1').textContent=steps[i];
 $('#intro').textContent=descriptions[i];
 status.textContent='';
 const color=Object.hasOwn(colors,state.color)?state.color:(oldColors[state.color] || 'White');
 document.documentElement.style.setProperty('--accent',colors[color]);
 let content='';
 if(i===0)content='<div class="color-preview"><span class="logo-well"><span class="accent-mark"></span></span><strong>'+colorLabel(color)+'</strong></div><div class="swatches" role="group" aria-label="Workspace color">'+Object.entries(colors).map(([name,hex])=>'<button type="button" data-action="color-'+name+'" aria-label="'+colorLabel(name)+'" aria-pressed="'+(color===name)+'" style="--swatch:'+hex+'">'+(color===name?'✓':'')+'</button>').join('')+'</div>';
 if(i===1)content=field('Full name','name','text',state.name)+field('Username','username','text',state.username,'aria-describedby="username-feedback" autocapitalize="none" spellcheck="false" autocomplete="username" pattern="[a-zA-Z0-9_]{3,32}" title="3–32 letters, numbers or underscores"')+'<small id="username-feedback" role="status"></small><div class="pair">'+
   select('Account','accountType',['Individual','Enterprise'])+
   select('Gender','gender',['Woman','Man','Nonbinary','Self-described','Prefer not to say'])+
   select('Age range','age',ageBands.map(([,label])=>label))+'</div>';
 if(i===2)content='<div class="group-tabs">'+Object.keys(groups).map((name,k)=>'<button type="button" data-action="group'+k+'" aria-pressed="'+(name===group)+'">'+name+'</button>').join('')+'</div><div class="tiles">'+groups[group].map(app=>appTile(app,apps.indexOf(app),'app',state.apps.includes(app))).join('')+'</div>';
 if(i===3)content='<div class="plan-list">'+Object.entries(plans).map(([name,price])=>choice('plan-'+name,name,'$'+price+' / month',state.plan===name)).join('')+'</div>';
 form.innerHTML=content+'<div class="nav"><button class="primary">Continue</button></div>';
 if(i===1)checkUsername();
}
$('#back').onclick=()=>{if(state?.step>0)move(state.step-1);};
function move(step){state.step=step;save();render();window.scrollTo(0,0);}
form.oninput=e=>{if(state?.step===1 && e.target.name){state[e.target.name]=e.target.value;save();if(e.target.name==='username')checkUsername();}};
form.addEventListener('toggle',event=>{
 const picker=event.target;
 if(!picker.matches('.profile-picker details[open]'))return;
 const next=picker.closest('.profile-picker').nextElementSibling || form.querySelector('.nav');
 if(next.getBoundingClientRect().bottom>window.innerHeight){
   picker.querySelector('summary').scrollIntoView({block:'start'});
 }
},true);
form.addEventListener('click',event=>{
 const option=event.target.closest('.profile-options button');
 if(!option)return;
 const key=option.closest('details').dataset.field;
 state[key]=option.dataset.value;
 save();render();form.querySelector('[data-field="'+key+'"] summary').focus();
});
document.addEventListener('keydown',event=>{
 const picker=form.querySelector('.profile-picker details[open]');
 if(!picker || !picker.contains(event.target))return;
 if(event.key==='Escape'){
   picker.open=false;
   picker.querySelector('summary').focus();
   return;
 }
 const options=[...picker.querySelectorAll('.profile-options button:enabled')];
 if(!options.length || !['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
 event.preventDefault();
 const current=options.indexOf(event.target);
 const last=options.length-1;
 const next={Home:0,End:last,ArrowDown:current===last?0:current+1,ArrowUp:current<=0?last:current-1};
 options[next[event.key]].focus();
});
document.addEventListener('click',event=>{
 const picker=form.querySelector('.profile-picker details[open]');
 if(picker && !picker.contains(event.target))picker.open=false;
});
form.onclick=e=>{const action=e.target.closest('[data-action]')?.dataset.action;if(!action)return;

 if(action.startsWith('group')){group=Object.keys(groups)[Number(action.slice(5))];render();return;}
 if(action.startsWith('app')){const app=apps[Number(action.slice(3))];state.apps=state.apps.includes(app)?state.apps.filter(x=>x!==app):[...state.apps,app];}
 if(action.startsWith('plan-') && Object.hasOwn(plans,action.slice(5)))state.plan=action.slice(5);
 if(action.startsWith('color-'))state.color=action.slice(6);
 save();render();};
form.onsubmit=async e=>{e.preventDefault();
 if(state.step===1){
   const next=form.querySelector('.primary');
   next.disabled=true;
   try{await checkUsername(true);}finally{next.disabled=false;}
   return;
 }
 if(state.step<3){move(state.step+1);return;}
 const submit=form.querySelector('.primary');
 submit.disabled=true;
 $('#back').disabled=true;
 form.querySelectorAll('.choice').forEach(choice=>choice.disabled=true);
 try{
   const {data,error}=await client.auth.getUser();
   if(error || data.user?.id!==identity.id){location.replace('/');return;}
   const result=await client.auth.updateUser({data:{
     full_name:state.name.trim(),
     briq_onboarding:{version:1,username:state.username,accountType:state.accountType || '',gender:state.gender || '',age:state.age || '',
       color:state.color,apps:state.apps,preferred_plan:state.plan}
   }});
   if(result.error)throw result.error;
   localStorage.removeItem(draftKey);
   location.replace('/');
 }catch{
   // A competing save can claim a previously available name.
   const free=await available(state.username).catch(()=>null);
   if(free===false){move(1);form.elements.username.focus();}
   else status.textContent='Could not save your account details. Please try again.';
 }finally{
   $('#back').disabled=false;
   submit.disabled=false;
   form.querySelectorAll('.choice').forEach(choice=>choice.disabled=false);
 }
};
render();
