// The local prototype keeps demo accounts only in memory for this page load.
const authUrl='https://pnbgbvgrcdzfdoluhozs.supabase.co/auth/v1/authorize?provider=google&redirect_to='+encodeURIComponent(location.origin+location.pathname);
const storageKey='briq.auth';
function tokenPayload(token){
  try{return JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}
  catch{return {};}
}
function readSession(){
  try{return JSON.parse(localStorage.getItem(storageKey)||'');}
  catch{return null;}
}
const oauthHash=new URLSearchParams(location.hash.slice(1));
const oauthQuery=new URLSearchParams(location.search);
let oauthError='';
if(oauthHash.get('access_token')){
  const token=oauthHash.get('access_token');
  const account=tokenPayload(token);
  localStorage.setItem(storageKey,JSON.stringify({
    accessToken:token,
    refreshToken:oauthHash.get('refresh_token'),
    expiresAt:Date.now()+Number(oauthHash.get('expires_in')||3600)*1000,
    email:account.email||'',
    name:account.user_metadata?.full_name||account.user_metadata?.name||''
  }));
  location.replace('/');
}else if(oauthHash.get('error')||oauthQuery.get('error')){
  oauthError=oauthHash.get('error_description')||oauthQuery.get('error_description')||'Google sign-in did not finish.';
  history.replaceState(null,'',location.pathname);
}
const existing=readSession();
if(!oauthError&&existing?.accessToken&&existing.expiresAt>Date.now())location.replace('/');
const accounts=new Map();
const screen=document.querySelector('#screen');
let resetEmail='', identity='';
const action=(label,route,primary=false)=>'<a class="action '+(primary?'primary':'')+'" href="#'+route+'">'+label+'</a>';
const field=(label,name,type,autocomplete)=>'<label>'+label+'<input required name="'+name+'" type="'+type+'" autocomplete="'+autocomplete+'"'+(type==='password'&&autocomplete==='new-password'?' minlength="8"':'')+'></label>';
const email=field('Email','email','email','email');
const googleMark='<path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.75-5.59-4.1H3.07v2.59A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.41 13.94a6 6 0 0 1 0-3.88V7.47H3.07a10 10 0 0 0 0 9.06Z"/><path fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.47l3.34 2.59A5.99 5.99 0 0 1 12 5.96Z"/>';
const appleMark='<path fill="currentColor" d="M17.1 12.5c0-2.1 1.7-3.2 1.8-3.3-1-1.5-2.6-1.7-3.2-1.7-1.4-.2-2.7.8-3.4.8-.7 0-1.8-.8-3-.8-1.6 0-3.1 1-3.9 2.4-1.7 2.9-.4 7.3 1.2 9.7.8 1.1 1.6 2.3 2.9 2.2 1.2 0 1.6-.7 3.1-.7s1.9.7 3.2.7c1.3 0 2.1-1.1 2.9-2.2.9-1.3 1.3-2.6 1.3-2.7-.1 0-2.9-1.1-2.9-4.4ZM14.8 6c.7-.9 1.3-2.2 1.2-3.5-1.1.1-2.5.7-3.3 1.7-.7.8-1.3 2.1-1.1 3.3 1.3.1 2.5-.6 3.2-1.5Z"/>';
function providers(view){
  const verb=view==='signup'?'Sign up':'Sign in';
  const buttons=['Google','Apple'].map(name=>{
    const icon='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24">'+(name==='Google'?googleMark:appleMark)+'</svg>';
    if(name==='Google')return '<a class="action" href="'+authUrl+'">'+icon+verb+' with Google</a>';
    return action(icon+verb+' with '+name,(view==='signup'?'signup-':'')+name.toLowerCase());
  });
  return '<div class="divider">or</div><div class="stack">'+buttons.join('')+'</div>';
}
const form=(fields,submit)=>'<form>'+fields+'<p class="error" role="alert"></p><button class="primary">'+submit+'</button></form>';
function render(){
  const view=location.hash.slice(1)||'welcome';
  document.body.dataset.view=view;
  let html;
  switch(view){
    case 'login':
      html='<h1>Sign in</h1>'+form(email+field('Password','password','password','current-password')+'<a class="forgot" href="#forgot">Forgot password?</a>','Sign in')+providers(view)+'<p class="switch">Don’t have an account? <a href="#signup">Sign up</a></p>';break;
    case 'signup':
      html='<h1>Sign up</h1>'+form(field('Full name','name','text','name')+email+field('Password','password','password','new-password'),'Sign up')+providers(view)+'<p class="switch">Have an account? <a href="#login">Sign in</a></p>';break;
    case 'forgot':
      html='<h1>Forgot password?</h1><p>Enter the email you used for this local preview.</p>'+form(email,'Continue')+'<p class="switch"><a href="#login">Back to sign in</a></p>';break;
    case 'reset':
      if(!accounts.has(resetEmail)){location.replace('#forgot');return}
      html='<h1>Reset your password</h1><p>This reset applies to your local demo account.</p>'+form(field('New password','password','password','new-password'),'Save password');break;
    case 'google':case 'apple':case 'signup-google':case 'signup-apple':{
      const provider=view.endsWith('google')?'Google':'Apple';
      const signup=view.startsWith('signup-');
      html='<h1>'+ (signup?'Sign up':'Sign in') +' with '+provider+'</h1><p>Preview this flow with a demo account.</p><div class="stack">'+action('Continue as demo user','demo-'+provider.toLowerCase(),true)+action(signup?'Back to sign up':'Back to sign in',signup?'signup':'login')+'</div>';break;}
    case 'demo-apple':case 'demo-google':
      identity='Demo user';location.replace('#account');return;
    case 'account':
      if(!identity){location.replace('#login');return}
      html='<h1>Signed in</h1><p id="identity"></p><div class="stack"><a class="action primary" href="/">Open workspace</a><button id="logout">Log out</button></div>';break;
    default:html=(oauthError?'<p class="error">'+oauthError.replace(/[&<>]/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[character]))+'</p>':'')+'<div class="stack">'+action('Sign in','login',true)+action('Sign up','signup')+'</div>';
  }
  screen.innerHTML=html;
  document.title=(screen.querySelector('h1')?.textContent||'Welcome')+' · Briq';
  if(view==='account'){
    screen.querySelector('#identity').textContent=identity;
    screen.querySelector('#logout').onclick=()=>{identity='';location.hash='welcome'};
  }
  const currentForm=screen.querySelector('form');
  if(currentForm)currentForm.onsubmit=async event=>{
    event.preventDefault();
    const data=new FormData(currentForm), address=String(data.get('email')||resetEmail).trim().toLowerCase();
    const account=accounts.get(address),error=currentForm.querySelector('.error');
    if(view==='forgot'){
      if(!account){error.textContent='Create a local demo account with this email first.';return}
      resetEmail=address;location.hash='reset';return;
    }
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.get('password'))))).join(',');
    if(view==='reset'){account.digest=digest;resetEmail='';location.hash='login';return}
    if(view==='signup'){
      if(account){error.textContent='This email already has a local account.';return}
      accounts.set(address,{name:data.get('name').trim(),digest});
    }else if(!account||account.digest!==digest){error.textContent='Check your email and password.';return}
    identity=accounts.get(address).name||address;location.hash='account';
  };
}
window.addEventListener('hashchange',render);
render();
