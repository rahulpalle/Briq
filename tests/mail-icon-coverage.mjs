// Optional live smoke test. Uses only public example domains, never inbox data.
import {chromium} from 'playwright';
import {mailIcon} from '../server/integrations/mail-icons.mjs';
const domains=`
gtalumni.org gatech.edu cvs.com godaddy.com austintexas.gov slashy.com studocu.com mercor.com affirm.com
walgreens.com riteaid.com goodrx.com unitedhealthcare.com aetna.com cigna.com
southwest.com aa.com jetblue.com alaskaair.com expedia.com booking.com hotels.com tripadvisor.com marriott.com hilton.com hyatt.com hertz.com avis.com enterprise.com
wellsfargo.com citi.com discover.com usbank.com pnc.com truist.com sofi.com chime.com synchrony.com venmo.com wise.com revolut.com klarna.com afterpay.com coinbase.com intuit.com creditkarma.com
walmart.com samsclub.com kroger.com heb.com publix.com wholefoodsmarket.com sprouts.com aldi.us etsy.com wayfair.com ikea.com lowes.com kohls.com sephora.com ulta.com lululemon.com uniqlo.com zara.com hm.com ae.com asos.com shein.com temu.com aliexpress.com
starbucks.com dunkindonuts.com mcdonalds.com chipotle.com chick-fil-a.com dominos.com pizzahut.com panerabread.com grubhub.com postmates.com
hulu.com disneyplus.com hbomax.com peacocktv.com paramountplus.com twitch.tv soundcloud.com audible.com ticketmaster.com eventbrite.com
t-mobile.com verizon.com att.com xfinity.com spectrum.com dhl.com
pinterest.com snapchat.com threads.com medium.com quora.com nextdoor.com yelp.com patreon.com
handshake.com joinhandshake.com ziprecruiter.com monster.com dice.com greenhouse.io lever.co workday.com myworkdayjobs.com coursera.org edx.org udemy.com duolingo.com chegg.com quizlet.com canvas.instructure.com utexas.edu
adobe.com salesforce.com hubspot.com oracle.com ibm.com nvidia.com intel.com amd.com samsung.com dell.com hp.com lenovo.com cloudflare.com digitalocean.com render.com railway.com netlify.com mongodb.com docker.com npmjs.com stackoverflow.com cursor.com perplexity.ai mistral.ai x.ai deepmind.google huggingface.co replit.com lovable.dev bolt.new briq.sh
`.trim().split(/\s+/);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
const page=await browser.newPage();
const queue=[...new Set(domains)],total=queue.length,missing=[],sizes={};
await Promise.all(Array.from({length:4},async()=>{
  while(queue.length){
    const domain=queue.shift();
    const icon=await mailIcon(domain,'');
    const usable=icon && await page.evaluate(async src=>{
      const image=new Image();
      image.src=src;
      try{await image.decode();}catch{return false;}
      return Math.min(image.naturalWidth,image.naturalHeight);
    },icon);
    if(!usable || usable<12)missing.push(domain);
    else sizes[domain]=usable;
  }
}));
await browser.close();
console.log({total,found:total-missing.length,missing,gt:sizes['gtalumni.org'],
  atLeast128:Object.values(sizes).filter(n=>n>=128).length,
  below48:Object.entries(sizes).filter(([,n])=>n<48)});
if(missing.length || sizes['gtalumni.org']<128)process.exitCode=1;
