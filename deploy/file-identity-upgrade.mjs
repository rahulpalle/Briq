// Called only with identities proven by cookies scoped to the verified Briq account.
// Upgrade the ACL in place so links remain valid and concurrent revocations win.
export async function upgradeFileIdentity(store,id,accountId,aliases){
  if(!aliases.length)return;
  const path='shared-files/'+id;
  for(let attempt=0;attempt<3;attempt++){
    const entry=await store.read(path);
    if(!entry)return;
    const file=entry.value;
    const matched=aliases.filter(alias=>file.owner===alias || Object.hasOwn(file.members,alias));
    if(!matched.length)return;
    const members={...file.members};
    const owner=matched.includes(file.owner)?accountId:file.owner;
    for(const alias of matched){
      if(owner!==accountId && members[alias] && members[accountId]!=='editor')members[accountId]=members[alias];
      delete members[alias];
    }
    if(owner===accountId)delete members[accountId];
    try{
      await store.write(path,{...file,owner,members,revision:file.revision+1},{ifMatch:entry.etag});
      return;
    }catch(error){
      if(attempt===2 || !(error.status===412 || error.statusCode===412 || error.name==='BlobPreconditionFailedError'))throw error;
    }
  }
}
