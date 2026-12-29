const {chromium}=require('playwright');
const {build}=require('esbuild');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');

(async()=>{
  const {assetPath}=await import('../server/assets.mjs');
  const {outputFiles}=await build({entryPoints:[path.join(root,'src/features/auth/onboarding.js')],bundle:true,format:'esm',write:false,
    plugins:[{name:'test-session',setup(api){
      api.onResolve({filter:/^@supabase\/ssr$/},()=>({path:'session',namespace:'fixture'}));
      api.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const createBrowserClient=()=>({auth:{onAuthStateChange(){}}})'}));
    }}]});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const mode of ['dark','light']){
      const page=await browser.newPage({colorScheme:mode,viewport:{width:760,height:800}});
      await page.addInitScript(theme=>{
        window.briqIdentity={id:'welcome-test'};
        localStorage.setItem('synchronous.theme',theme);
      },mode);
      await page.route('**/*',route=>{
        const {pathname,origin}=new URL(route.request().url());
        if(origin!=='http://localhost')return route.abort();
        if(pathname==='/onboarding.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
        if(!/^\/(onboarding.html|onboarding.css|sign-in.css|theme.css|theme.js|vendor\/.*)$/.test(pathname))return route.abort();
        return route.fulfill({path:path.join(root,assetPath(pathname.slice(1)))});
      });
      await page.goto('http://localhost/onboarding.html');
      const colors=await page.locator('.swatches button').evaluateAll(rows=>rows.map(row=>row.ariaLabel));
      assert.equal(colors.length,8);
      let baseline;
      const marks=new Set();
      for(const color of colors){
        await page.getByRole('button',{name:color,exact:true}).click();
        await page.mouse.move(0,0);
        await page.waitForTimeout(360);
        const [mark,...controls]=await page.evaluate(()=>[document.querySelector('.accent-mark'),document.querySelector('.nav .primary'),...document.querySelectorAll('#dots i')].map(node=>{
          const style=getComputedStyle(node);
          return [style.backgroundColor,style.color,style.borderColor].join(' ');
        }));
        marks.add(mark);
        baseline??=controls;
        assert.deepEqual(controls,baseline);
        if(process.env.PROOF && ['White','Red','Blue'].includes(color))await page.screenshot({path:path.join(process.env.PROOF,'welcome-'+mode+'-'+color+'.png')});
      }
      assert.equal(marks.size,8);
      console.log(mode,baseline[0],baseline[1]);
      await page.close();
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
