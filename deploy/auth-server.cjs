const {createServerClient, parseCookieHeader, serializeCookieHeader} = require('@supabase/ssr');
const {projectUrl,publishableKey} = require('./auth-project.mjs');

exports.user = async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  const cookies = parseCookieHeader(req.headers.cookie || '');
  if (!cookies.some(c => c.name.startsWith('sb-pnbgbvgrcdzfdoluhozs-auth-token'))) return null;
  const client = createServerClient(projectUrl,publishableKey,{cookies:{
    getAll:()=>cookies,
    setAll:entries=>res.setHeader('Set-Cookie',entries.map(c=>serializeCookieHeader(c.name,c.value,{...c.options,secure:true})))
  }});
  const {data,error} = await client.auth.getUser();
  if (error && error.status >= 500) throw error;
  if(data.user?.is_anonymous)return null;
  if(data.user){
    req.briqAccountId=data.user.id;
    req.briqAccountEmail=data.user.email || '';
    req.briqAccountName=data.user.user_metadata?.full_name || data.user.user_metadata?.name || data.user.email || data.user.id;
    req.resolveBriqEmail=async email=>{
      const {data:id,error}=await client.rpc('briq_sharing_recipient',{recipient_email:email});
      if(error)throw Object.assign(Error('Account lookup is unavailable.'),{status:503});
      if(!id)throw Object.assign(Error('No confirmed Briq account has that email.'),{status:404});
      return id;
    };
  }
  return data.user;
};
exports.protectedApi = handler => async (req,res) => {
  const account=await exports.user(req,res);
  if (!account) {res.statusCode=401;return res.end('Sign in required');}
  // Existing collaboration cookies must only apply to their owning Briq session.
  const prefix='__Host-briq-'+account.id+'-';
  req.headers.cookie=(req.headers.cookie || '').split(';').map(value=>value.trim())
    .filter(value=>value.startsWith(prefix)).map(value=>value.replace(prefix,'__Host-synchronous-')).join('; ');
  const setHeader=res.setHeader.bind(res);
  const refreshed=res.getHeader('Set-Cookie') || [];
  res.setHeader=(name,value)=>{
    if(name.toLowerCase()==='set-cookie'){
      const scoped=[value].flat().map(cookie=>cookie.replace(/^__Host-synchronous-/,prefix));
      return setHeader(name,[...refreshed,...scoped]);
    }
    return setHeader(name,value);
  };
  return handler(req,res);
};
