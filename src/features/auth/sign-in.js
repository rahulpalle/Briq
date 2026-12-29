import {createBrowserClient} from '@supabase/ssr';
import {projectUrl,publishableKey} from '../../../deploy/auth-project.mjs';
const client=createBrowserClient(projectUrl,publishableKey,{auth:{detectSessionInUrl:false}});
const screen=document.querySelector('#screen');
const status=document.querySelector('#status');
const callback=location.origin;
const action=(label,route,primary=false)=>'<a class="action '+(primary?'primary':'')+'" href="#'+route+'">'+label+'</a>';
const field=(label,name,type,autocomplete)=>'<label>'+label+'<input required name="'+name+'" type="'+type+'" autocomplete="'+autocomplete+'"'+(type==='password'&&autocomplete==='new-password'?' minlength="8"':'')+'></label>';
const email=field('Email','email','email','email');
const googleMark='<path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.75-5.59-4.1H3.07v2.59A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.41 13.94a6 6 0 0 1 0-3.88V7.47H3.07a10 10 0 0 0 0 9.06Z"/><path fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.47l3.34 2.59A5.99 5.99 0 0 1 12 5.96Z"/>';
function providers(view){
  const verb=view==='signup'?'Sign up':'Sign in';
  const icon='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24">'+googleMark+'</svg>';
  return '<div class="divider">or</div><div class="stack">'+action(icon+verb+' with Google',(view==='signup'?'signup-':'')+'google')+'</div>';
}
const form=(fields,submit)=>'<form>'+fields+'<p class="error" role="alert"></p><button class="primary">'+submit+'</button></form>';
function enterAfterLogin(user){
  document.cookie='__Host-briq-login='+user.id+'; Path=/; Secure; SameSite=Lax; Max-Age=90';
  location.replace('/');
}
function addPasswordToggle(input){
  const label=input.closest('label');
  const wrap=document.createElement('div');
  wrap.className='password-field';
  label.after(wrap);
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.className='password-toggle';
  toggle.ariaLabel='Show password';
  toggle.innerHTML='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3L21 21"/></svg>';
  toggle.onmousedown=e=>e.preventDefault();
  toggle.onclick=()=>{
    const reveal=input.type==='password';
    input.type=reveal?'text':'password';
    toggle.ariaLabel=reveal?'Hide password':'Show password';
    toggle.classList.toggle('revealed',reveal);
  };
  wrap.append(label,toggle);
}
function render(){
  const view=location.hash.slice(1)||'welcome';
  document.body.dataset.view=view;
  let html;
  switch(view){
    case 'login':
      html='<h1>Sign in</h1>'+form(email+'<div class="login-password">'+field('Password','password','password','current-password')+'<a class="forgot" href="#forgot">Forgot password?</a></div>','Sign in')+providers(view)+'<p class="switch">Don’t have an account? <a href="#signup">Sign up</a></p>';break;
    case 'signup':
      html='<h1>Sign up</h1>'+form(field('Full name','name','text','name')+email+field('Password','password','password','new-password'),'Sign up')+providers(view)+'<p class="switch">Already have an account? <a href="#login">Sign in</a></p>';break;
    case 'forgot':
      html='<h1>Forgot password?</h1><p>Enter your email to receive a password reset link.</p>'+form(email,'Continue')+'<p class="switch"><a href="#login">Back to sign in</a></p>';break;
    case 'reset':
      html='<h1>Reset your password</h1><p>Choose a new password for your Briq account.</p>'+form(field('New password','password','password','new-password'),'Save password');break;
    case 'google':case 'signup-google':
      screen.innerHTML='<h1>Continue with Google</h1>';
      client.auth.signInWithOAuth({provider:'google',options:{redirectTo:callback}}).then(({error})=>{if(error)status.textContent=error.message;});
      return;
    default:html='<div class="stack">'+action('Sign in','login',true)+action('Sign up','signup')+'</div>';
  }
  screen.innerHTML=html;
  status.textContent='';
  const formElement=screen.querySelector('form');
  if(!formElement)return;
  formElement.querySelectorAll('input[type="password"]').forEach(addPasswordToggle);
  formElement.onsubmit=async event=>{
    event.preventDefault();
    const submit=formElement.querySelector('button.primary');
    if(submit.disabled)return;
    submit.disabled=true;
    const fields=new FormData(formElement);
    const email=String(fields.get('email')||'').trim();
    const password=fields.get('password');
    try{
      let result;
      if(view==='signup')result=await client.auth.signUp({email,password,options:{emailRedirectTo:callback,data:{full_name:String(fields.get('name')).trim()}}});
      else if(view==='forgot')result=await client.auth.resetPasswordForEmail(email,{redirectTo:callback});
      else if(view==='reset')result=await client.auth.updateUser({password});
      else result=await client.auth.signInWithPassword({email,password});
      if(result.error)throw result.error;
      if(view==='forgot')status.textContent='Check your email for a password reset link.';
      else if(view==='signup'&&!result.data.session)status.textContent='Check your email to confirm your account before signing in.';
      else enterAfterLogin(result.data.user);
    }catch(error){status.textContent=error.message;}
    finally{submit.disabled=false;}
  };
}
async function start(){
  const query=new URLSearchParams(location.search);
  const fragment=new URLSearchParams(location.hash.slice(1));
  if(query.get('code')){
    const {data,error}=await client.auth.exchangeCodeForSession(query.get('code'));
    if(error)throw error;
    if(data.redirectType==='recovery')history.replaceState(null,'','/sign-in.html#reset');
    else {enterAfterLogin(data.user);return;}
  }
  if(location.hash==='#logout'){
    const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;
    history.replaceState(null,'','/sign-in.html');
  }
  render();
  const errorMessage=query.get('error_description')||fragment.get('error_description');
  if(errorMessage)status.textContent=errorMessage;
}
window.addEventListener('hashchange',render);
start().catch(error=>{render();status.textContent=error.message;});
