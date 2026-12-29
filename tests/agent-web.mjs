import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPublicUrl,publicAddress,pageParagraphs,pageText,readPublicPage} from '../server/agents/agent-web.mjs';

test('Public page reads reject private and non-https addresses',async()=>{
  await assert.rejects(()=>assertPublicUrl('http://example.com'),/https/);
  await assert.rejects(()=>assertPublicUrl('https://127.0.0.1/secret'),/not allowed/);
  await assert.rejects(()=>assertPublicUrl('https://localhost/admin'),/not allowed/);
  await assert.rejects(()=>assertPublicUrl('https://192.168.1.9/wiki'),/not allowed/);
});

test('Page text keeps readable paragraphs',()=>{
  const html='<html><title>Swimmer</title><script>ignore()</script><p>First paragraph about the athlete and the early career years.</p><p>Second paragraph with more biography and the later public record.</p><p>Third paragraph names the medals and the records that followed.</p></html>';
  const text=pageText(html);
  assert.match(text,/Third paragraph names the medals/);
  assert.doesNotMatch(text,/ignore/);
  assert.equal(pageParagraphs(text)[2],'Third paragraph names the medals and the records that followed.');
});

test('Page reader follows only public redirects',async()=>{
  const page=await readPublicPage('https://example.com/phelps',{fetchPage:async url=>{
    if(String(url).includes('/phelps'))return new Response(null,{status:302,headers:{location:'https://example.com/wiki'}});
    return new Response('<title>Wiki</title><p>One paragraph that is long enough to keep as readable page text here.</p>',
      {status:200,headers:{'content-type':'text/html'}});
  }});
  assert.equal(page.title,'Wiki');
  assert.match(page.url,/\/wiki$/);
  await assert.rejects(()=>readPublicPage('https://example.com/private',{fetchPage:async()=>
    new Response(null,{status:302,headers:{location:'https://127.0.0.1/secret'}})}),/not allowed/);
});

test('Private IPv6 and encoded addresses are refused',async()=>{
  for(const ip of ['::1','::ffff:127.0.0.1','::ffff:7f00:1','fd00::1','fe80::1','64:ff9b::a00:1','2002:7f00:1::','100.64.0.1','169.254.169.254'])assert.equal(publicAddress(ip),false,ip);
  for(const ip of ['8.8.8.8','2606:4700::1111'])assert.equal(publicAddress(ip),true,ip);
  for(const url of ['https://[::ffff:127.0.0.1]/','https://0x7f000001/','https://example.com:8443/','https://user@example.com/','https://metadata.google.internal/'])
    await assert.rejects(()=>assertPublicUrl(url),/not allowed/,url);
});

test('Large articles return numbered paragraphs without footnotes or page chrome',async()=>{
  const para=n=>'Paragraph number '+n+' of this very long article about a swimmer and the many races won.';
  const html='<html><head><title>Swimmer</title><script>'+'x'.repeat(3e6)+'</script></head><body><nav><p>Navigation text that should never count as a paragraph.</p></nav><main>'+
    '<table class="infobox"><tr><td><p>Infobox text that should never count as a paragraph either.</p></td></tr></table>'+
    '<p>'+para(1)+'<sup class="reference">[1]</sup></p><p>'+para(2)+'</p><h2>Career</h2>'+Array.from({length:40},(_,i)=>'<p>'+para(i+3)+'</p>').join('')+'</main></body></html>';
  const fetchPage=async()=>new Response(html,{headers:{'content-type':'text/html'}});
  const page=await readPublicPage('https://example.com/a',{fetchPage});
  assert.equal(page.paragraphCount,42);
  assert.equal(page.paragraphs[0].text,para(1));
  assert.deepEqual(page.paragraphs[2],{n:3,heading:'Career',text:para(3)});
  const more=await readPublicPage('https://example.com/a',{fetchPage,from:page.nextParagraph});
  assert.equal(more.paragraphs.at(-1).n,42);
  assert.equal((await readPublicPage('https://example.com/a',{fetchPage,find:'number 37'})).matches[0].paragraph,37);
});
