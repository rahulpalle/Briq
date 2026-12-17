const authUrl='https://pnbgbvgrcdzfdoluhozs.supabase.co/auth/v1/authorize?provider=google';
const storageKey='briq.auth';
const button=document.querySelector('.google');
const status=document.querySelector('.status');
const session=document.querySelector('.session');

function payload(token){
  try{return JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));}
  catch{return {};}
}
function read(){
  try{return JSON.parse(sessionStorage.getItem(storageKey)||'');}
  catch{return null;}
}
function show(account){
  session.hidden=false;
  session.querySelector('strong').textContent=account.email||account.name||'Signed in';
  button.hidden=true;
}
function fail(message){
  status.textContent=message;
  button.setAttribute('aria-disabled','false');
}

const here=location.origin+location.pathname;
button.href=authUrl+'&redirect_to='+encodeURIComponent(here);
button.addEventListener('click',()=>{
  if(button.getAttribute('aria-disabled')==='true')return;
  button.setAttribute('aria-disabled','true');
  status.textContent='Opening Google…';
});

const hash=new URLSearchParams(location.hash.slice(1));
const query=new URLSearchParams(location.search);
if(hash.get('error')||query.get('error')){
  fail(hash.get('error_description')||query.get('error_description')||'Google sign-in did not finish.');
  history.replaceState(null,'',location.pathname);
}else if(hash.get('access_token')){
  const token=hash.get('access_token');
  const account=payload(token);
  const saved={
    accessToken:token,
    refreshToken:hash.get('refresh_token'),
    expiresAt:Date.now()+Number(hash.get('expires_in')||3600)*1000,
    email:account.email||'',
    name:account.user_metadata?.full_name||account.user_metadata?.name||''
  };
  sessionStorage.setItem(storageKey,JSON.stringify(saved));
  history.replaceState(null,'',location.pathname);
  show(saved);
  location.replace('/');
}else{
  const saved=read();
  if(saved?.accessToken&&saved.expiresAt>Date.now())show(saved);
}

session.querySelector('button').addEventListener('click',()=>{
  sessionStorage.removeItem(storageKey);
  session.hidden=true;
  button.hidden=false;
  status.textContent='';
});
