import {BlobPreconditionFailedError} from '@vercel/blob';

// Blob's management API provides the token accepted by conditional writes.
// The HTTP download can wrap the same token in quotes.
function strongTag(tag){
  if(typeof tag!=='string'||!tag||tag.startsWith('W/'))return null;
  return (tag.startsWith('"')&&tag.endsWith('"')?tag.slice(1,-1):tag)||null;
}

export function simulationBlobCas(store){
  return {
    ...store,
    async readForUpdate(path){
      const metadata=await store.head(path);
      if(!metadata)return null;
      const revision=strongTag(metadata.etag);
      if(!revision)throw Error('Simulation storage did not return a strong version token.');
      const entry=await store.read(path);
      if(!entry)return null;
      const originRevision=strongTag(entry.etag);
      if(originRevision&&originRevision!==revision)throw new BlobPreconditionFailedError();
      if(!originRevision){
        // When the uncached origin read omits a strong tag, verify that the
        // management version did not change across the read.
        const current=await store.head(path);
        if(!current)return null;
        if(strongTag(current.etag)!==revision)throw new BlobPreconditionFailedError();
      }
      return {value:entry.value,etag:metadata.etag};
    }
  };
}
