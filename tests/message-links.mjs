import assert from 'node:assert/strict';
import test from 'node:test';
import {messageLinkPreview} from '../server/integrations/message-links.mjs';

const html=body=>new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8'}});

test('uses the shared page title and only passes the domain to the icon lookup',async()=>{
  const calls=[];
  const fetchPage=async url=>{
    calls.push(url.href);
    return html('<head><title>Website</title><script>"<meta property=og:title content=Wrong>"</script>'+
      '<meta content="Designs &amp; wireframes" property="og:title"></head>');
  };
  const domains=[];
  const lookupIcon=async host=>{domains.push(host);return 'example-icon';};
  const link='https://example.com/design?id=32';
  const [first,second]=await Promise.all([
    messageLinkPreview(link+'#one',{fetchPage,icon:true,lookupIcon}),
    messageLinkPreview(link+'#two',{fetchPage})
  ]);
  assert.deepEqual(first,{title:'Designs & wireframes',icon:'example-icon'});
  assert.equal(first.title,second.title);
  assert.deepEqual(calls,[link]);
  assert.deepEqual(domains,['example.com']);
});

test('accepts a canonical redirect, decodes HTML titles, and ignores markup in the body',async()=>{
  const fetchPage=async url=>url.hostname==='example.org'?
    Response.redirect('https://www.example.org/news/'):
    html('<head><title>News &#8212;\n Today</title></head><body><meta property="og:title" content="Wrong">');
  const result=await messageLinkPreview('https://example.org/news',{fetchPage});
  assert.equal(result.title,'News — Today');
});

test('local addresses, credentials, account actions, non-links and invite URLs never load a page',async()=>{
  const requests=[];
  const fetchPage=async url=>{requests.push(url.href);return html('<title>Unexpected</title>');};
  for(const value of ['https://localhost/','https://127.0.0.1/','https://[::1]/','https://example.net:8181/',
    'https://user:pass@example.net/','https://example.net/activate/new','https://example.net/?access_token=x',
    'https://example.net/%75nsubscribe','https://example.net/%','https://meet.briq.sh/code','file:///tmp/report',
    'Look https://example.net/','https://example.org/ https://example.net/']){
    assert.ok(!(await messageLinkPreview(value,{fetchPage})).title);
  }
  assert.deepEqual(requests,[]);
});

test('unreadable, private or cross-site pages keep the domain fallback',async()=>{
  const replies=[
    ()=>Response.redirect('https://example.org/other'),
    ()=>Response.redirect('https://example.net/login/'),
    ()=>new Response('<title>Wrong</title>',{status:403}),
    ()=>new Response('<title>Wrong</title>',{headers:{'content-type':'application/pdf'}}),
    ()=>html('<title>Sign in - Google Accounts</title>'),
    ()=>{throw Error('offline');}
  ];
  for(const [i,reply] of replies.entries()){
    let count=0;
    const result=await messageLinkPreview('https://example.net/news/'+i,{fetchPage:async()=>{count++;return reply();}});
    assert.equal(result.title,'');
    assert.equal(count,1);
  }
});
