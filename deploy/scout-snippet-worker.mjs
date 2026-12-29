// One disposable worker per suite and a fresh QuickJS runtime per case.
// Do not expose host objects, a module loader, network or storage to the guest.
import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';

self.onmessage=async({data:{source,entry,cases}})=>{
  try{
    const engine=await newQuickJSWASMModuleFromVariant(variant);
    const deadline=performance.now()+1000;
    const results=cases.map(({args,expected})=>{
      if(performance.now()>deadline)return {pass:false,error:'Time limit'};
      const vm=engine.newContext();
      try{
        vm.runtime.setMemoryLimit(8*1024*1024);
        vm.runtime.setMaxStackSize(256*1024);
        vm.runtime.setInterruptHandler(()=>performance.now()>deadline);
        // Serialize arguments as data. Never put the expected result in the guest.
        const init=vm.evalCode('"use strict";\n'+source,'snippet.js',{type:'global'});
        if(init.error){init.error.dispose();return {pass:false,error:'Source failed to load'};}
        init.value.dispose();
        const outcome=vm.evalCode(entry+'(...JSON.parse('+JSON.stringify(JSON.stringify(args))+'))','test.js',{type:'global'});
        if(outcome.error){outcome.error.dispose();return {pass:false,error:'Call failed or exceeded limits'};}
        const result=outcome.value;
        try{
          if(!['string','number','boolean'].includes(vm.typeof(result))&&!vm.eq(result,vm.null))
            return {pass:false,error:'Return a primitive JSON value'};
          const actual=vm.dump(result);
          if(typeof actual==='number'&&!Number.isFinite(actual))return {pass:false,error:'Nonfinite result'};
          if(typeof actual==='string'&&actual.length>400)return {pass:false,error:'Result too long'};
          return {pass:actual===expected,actual};
        }finally{result.dispose();}
      }finally{vm.dispose();}
    });
    self.postMessage({results,passed:results.filter(r=>r.pass).length,total:results.length});
  }catch{self.postMessage({error:'Snippet checks could not complete.'});}
};
