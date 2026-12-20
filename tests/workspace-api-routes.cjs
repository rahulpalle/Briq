// Run against the actual Vercel build output to catch workspace rewrites
// that shadow Messages or other existing functions.
const assert = require('node:assert/strict');
// Usage: node tests/workspace-api-routes.cjs "$(node deploy/vercel-preview.mjs)"
const {existsSync,readFileSync} = require('node:fs');
const {join} = require('node:path');

const output = join(process.argv[2] || process.cwd(),'.vercel','output');
const {routes} = JSON.parse(readFileSync(join(output,'config.json'),'utf8'));

function destination(path){
  for(const rule of routes){
    if(rule.handle==='filesystem'){
      if(existsSync(join(output,'functions',path+'.func','.vc-config.json')))return path;
      if(existsSync(join(output,'static',path)))return path;
    }else if(rule.dest && new RegExp(rule.src).test(path)){
      return rule.dest;
    }
  }
}
for(const path of ['/api/collab','/api/sheet-refresh','/workspace-search.js']){
  assert.equal(destination(path),path,path+' must reach the deployed file or function');
}
for(const page of ['/','/messages','/mail/inbox','/calendar']){
  assert.equal(destination(page),'/api/workspace-entry?page=index.html');
}
assert.equal(destination('/office/frame.html'),'/api/workspace-entry?page=office/frame.html');
