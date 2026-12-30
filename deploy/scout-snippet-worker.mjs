// One disposable worker per suite and a fresh QuickJS runtime per case.
// Do not expose host objects, a module loader, network or storage to the guest.
import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';

// Capture the guest's built-ins before loading a snippet. Only a bounded
// string crosses the VM boundary. Don't call getters or custom toJSON hooks.
const encodeResult='('+function(){
  const isArray=Array.isArray,keys=Reflect.ownKeys,proto=Object.getPrototypeOf,
    descriptor=Object.getOwnPropertyDescriptor,plain=Object.prototype,
    stringify=JSON.stringify,finite=Number.isFinite,own=Object.hasOwn;
  return value=>{
    let remaining=128;
    function encode(v,depth){
      if(--remaining<0 || depth>8)throw 0;
      if(v===null || typeof v==='boolean' || (typeof v==='number' && finite(v)) ||
          (typeof v==='string' && v.length<=400))return stringify(v);
      if(typeof v!=='object')throw 0;
      const array=isArray(v);
      if(!array && proto(v)!==plain && proto(v)!==null)throw 0;
      const names=keys(v);
      if(names.length>128 || (array && (v.length>127 || names.length!==v.length+1)))throw 0;
      let json=array?'[':'{';
      for(let i=0;i<names.length;i++){
        const name=names[i];
        if(array && name==='length')continue;
        if(typeof name!=='string' || name.length>160 || (array && name!==''+i))throw 0;
        const item=descriptor(v,name);
        if(!item.enumerable || !own(item,'value'))throw 0;
        if(i)json+=',';
        if(!array)json+=stringify(name)+':';
        json+=encode(item.value,depth+1);
        if(json.length>2000)throw 0;
      }
      return json+(array?']':'}');
    }
    return encode(value,0);
  };
}.toString()+')()';

function equalJSON(actual,expected){
  if(actual===expected)return true;
  if(!actual || !expected || typeof actual!=='object' || typeof expected!=='object' ||
      Array.isArray(actual)!==Array.isArray(expected))return false;
  const keys=Object.keys(actual);
  return keys.length===Object.keys(expected).length &&
    keys.every(k=>Object.hasOwn(expected,k) && equalJSON(actual[k],expected[k]));
}

self.onmessage=async({data:{source,entry,cases}})=>{
  try{
    const engine=await newQuickJSWASMModuleFromVariant(variant);
    const deadline=performance.now()+1000;
    const results=cases.map(({args,expected})=>{
      if(performance.now()>deadline)return {pass:false,error:'Time limit'};
      const vm=engine.newContext();
      let encode;
      try{
        vm.runtime.setMemoryLimit(8*1024*1024);
        vm.runtime.setMaxStackSize(256*1024);
        vm.runtime.setInterruptHandler(()=>performance.now()>deadline);
        encode=vm.unwrapResult(vm.evalCode(encodeResult));
        // Serialize arguments as data. Never put the expected result in the guest.
        const init=vm.evalCode('"use strict";\n'+source,'snippet.js',{type:'global'});
        if(init.error){init.error.dispose();return {pass:false,error:'Source failed to load'};}
        init.value.dispose();
        const outcome=vm.evalCode(entry+'(...JSON.parse('+JSON.stringify(JSON.stringify(args))+'))','test.js',{type:'global'});
        if(outcome.error){outcome.error.dispose();return {pass:false,error:'Call failed or exceeded limits'};}
        const result=outcome.value;
        try{
          const encoded=vm.callFunction(encode,vm.undefined,result);
          if(encoded.error){encoded.error.dispose();return {pass:false,error:'Return a small plain JSON value'};}
          try{
            const actual=JSON.parse(vm.getString(encoded.value));
            return {pass:equalJSON(actual,expected),actual};
          }finally{encoded.value.dispose();}
        }finally{result.dispose();}
      }finally{encode?.dispose();vm.dispose();}
    });
    self.postMessage({results,passed:results.filter(r=>r.pass).length,total:results.length});
  }catch{self.postMessage({error:'Snippet checks could not complete.'});}
};
