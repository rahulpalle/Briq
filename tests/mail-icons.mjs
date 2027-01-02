import assert from 'node:assert/strict';
import {mailIcon} from '../server/integrations/mail-icons.mjs';

const urls=[];
const request=async url=>{
  urls.push(url);
  if(url.includes('logo.dev'))return new Response(null,{status:404});
  const png=Buffer.alloc(24);
  png.write('89504e470d0a1a0a','hex');
  png.writeUInt32BE(64,16);
  png.writeUInt32BE(64,20);
  return new Response(png,{headers:{'Content-Type':'image/png'}});
};
for(const domain of ['gmail.com','news.outlook.com','abc.substack.com','name@example.com','localhost','127.0.0.1','bad..example.com','co.uk','x.github.io']){
  assert.equal(await mailIcon(domain,'test',request),null,domain);
}
assert.equal(urls.length,0);
const icons=await Promise.all(['news.shop.co.uk','shop.co.uk'].map(host=>mailIcon(host,'test',request)));
assert.match(icons[0],/^data:image\/png;base64,/);
assert.equal(icons[0],icons[1]);
assert.equal(urls.length,5);
assert.ok(urls[0].startsWith('https://img.logo.dev/shop.co.uk?'));
assert.ok(urls[1].includes('url=https://shop.co.uk&'));
assert.equal(await mailIcon('badimage.com','',async()=>new Response('broken')),null);
const attempts=[];
const jpeg=Buffer.alloc(32);
jpeg.write('ffd8ffc000110800400040','hex');
jpeg.writeUInt16BE(0xffd9,30);
const result=await mailIcon('email.example.org','',async url=>{
  attempts.push(url);
  if(!url.includes('www.'))return new Response(null,{status:404});
  return new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}});
});
assert.match(result,/^data:image\/jpeg;base64,/);
assert.equal(attempts.length,4);
assert.ok(attempts[1].includes('https://www.example.org&'));

async function compare(host,sizes){
  const seen=[];
  const result=await mailIcon(host,'',async url=>{
    seen.push(url);
    const width=sizes[seen.length-1];
    if(!width)throw Error('unavailable');
    const png=Buffer.alloc(24);
    png.write('89504e470d0a1a0a','hex');
    png.writeUInt32BE(width,16);
    png.writeUInt32BE(width,20);
    return new Response(png,{headers:{'content-type':'image/png','x-icon-fallback':'false'}});
  });
  assert.equal(Buffer.from(result.split(',')[1],'base64').readUInt32BE(16),Math.max(...sizes));
  return seen;
}
assert.equal((await compare('small.example.net',[16,128,64])).length,3);
assert.equal((await compare('working.org',[48,0,16])).length,4);
assert.match((await compare('gtalumni.org',[256]))[0],/ramblinwreck\.com&size=256/);
assert.equal((await compare('better.org',[16,32,16,180])).length,4);
