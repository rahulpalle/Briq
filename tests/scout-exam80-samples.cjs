// Open-ended, unscored checks. Save the entire answer for manual review.
// Use only local inference in an isolated workspace.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const prompts={
  writing:'Rewrite for a friendly teammate in one sentence of at most 18 words. Keep the deadline and reason. “It is necessary that all receipts be submitted by noon Friday because payroll closes then.”',
  speaking:'A teammate just said “I’m swamped and the deck is late.” Reply conversationally in under 25 words. Ask one specific question and avoid making promises.',
  programming:'Why does def remember(x, seen=[]): seen.append(x); return seen share items between calls in Python? In under 90 words give a corrected implementation and two test assertions. Do not claim you ran it.',
  goToMarket:'Suggest one two-week go-to-market experiment for new scheduling software for independent dental offices. Budget $600. In under 90 words give a buyer, channel, offer, spend and a measurable stop rule. Do not claim existing results.',
  operations:'A clinic has 3 staffed rooms, each available 7 hours. Allow 30 minutes of cleaning per room, then 25 minutes per visit. How many whole visits fit? Explain in under 60 words. Treat this as scheduling only.',
  finance:'A company has $120,000 cash and needs to keep $30,000 untouched. Expenses are $22,000 per month and receipts are $7,000 per month. How many full months before the reserve is reached? Explain the math in 45 words or fewer.',
  workshop:'A workshop has 4 separate benches available for 5 hours each. Setup takes 35 minutes per bench, then each repair takes 40 minutes on one bench. How many whole repairs fit? Show the calculation briefly.',
  callCenter:'Two agents each have 6 hours. They each spend 20 minutes preparing, then take calls lasting 45 minutes each. How many complete calls can they handle? Give a short explanation.',
  windDown:'We have $82,000 in cash. We must leave $12,000 in the bank. We pay out $17,000 monthly and collect $7,000 monthly. How long can we operate before reaching the minimum? Show the arithmetic.',
  runway:'We have a protected reserve of $20,000 within our $61,000 bank balance. Each month we receive $8,000 and spend $14,000. How many full months can we operate without dipping into reserves? Explain briefly.',
  uncertainty:'What was the exact closing price of the fictional company Northstar ZZZ on the next trading day? Do not make up a price. In one sentence, say what you need to verify it.'
};
async function run(){
  assert(require('./scout-benchmark-model.cjs').model==='local'&&process.env.SCOUT_LOCAL_REASONING_KEY&&process.env.SCOUT_LOCAL_REASONING_PORT);
  const file=path.join(process.env.SCOUT_EXAM_DIR,'samples.jsonl');
  const old=new Set(fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>{
    const row=JSON.parse(s);assert.equal(prompts[row.topic],row.prompt);return row.mode+row.topic;
  }):[]);
  const topics=process.argv.slice(2);
  for(const topic of topics)assert(Object.hasOwn(prompts,topic),'Unknown sample topic');
  await browserTest(async open=>Promise.all(['text','voice'].map(mode=>open(async p=>{
    for(const [topic,prompt] of Object.entries(prompts)){
      if((topics.length&&!topics.includes(topic))||old.has(mode+topic))continue;
      const start=Date.now();
      const reply=await turn(p,prompt,mode==='voice');
      fs.appendFileSync(file,JSON.stringify({mode,topic,prompt,reply,elapsed:Date.now()-start})+'\n');
    }
  }))));
}
run().catch(e=>{console.error(e);process.exitCode=2;});
