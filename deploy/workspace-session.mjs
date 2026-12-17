import {createBrowserClient} from '@supabase/ssr';
import {projectUrl,publishableKey} from './auth-project.mjs';

const client=createBrowserClient(projectUrl,publishableKey);
client.auth.onAuthStateChange((_event,session)=>{
  const user=session?.user;
  if(!user || (window.briqIdentity && user.id!==window.briqIdentity.id)){
    location.replace('/');
    return;
  }
  if(!window.briqIdentity){
    window.briqIdentity={id:user.id,email:user.email,name:user.user_metadata?.full_name || user.user_metadata?.name};
  }
});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
