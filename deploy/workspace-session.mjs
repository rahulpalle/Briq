import {createBrowserClient} from '@supabase/ssr';
import {projectUrl,publishableKey} from './auth-project.mjs';

const client=createBrowserClient(projectUrl,publishableKey);
client.auth.onAuthStateChange((_event,session)=>{
  if(session?.user.id!==window.briqIdentity.id)location.replace('/');
});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
