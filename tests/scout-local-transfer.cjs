// Small end-to-end screen with a real local model. Each second turn switches
// modality and uses the first answer actually stored by the app.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const bench=require('./scout-benchmark-model.cjs');
const examples=[
  ['recall','For this chat the project codename is Rowan. Reply only with the codename.','Rowan',
    'What was the codename? Return just the word.','Rowan'],
  ['correction','What is eight times five?','40','Actually, use twelve instead of eight.','60'],
  ['calendar','What is the date 1 day after 2028-02-27?','2028-02-28','And two days later?','2028-03-01'],
  ['calculation','What is 15% of 240?','36','Subtract nine from that.','27'],
  ['physics','The path is 90 meters and the elapsed time is 10 seconds. Average speed? Reply with the number only.','9',
    'Correction, the elapsed time is 15 seconds. Give the new speed in meters per second as a number only.','6'],
  ['code','Return the output of this Python expression, just the number: len([5, 4, 3])','3',
    'If I append two more elements, what does len return? Only the number.','5'],
  ['history','In which year was the United Nations founded? Reply with just the year.','1945',
    'What year was exactly ten years later? Give just the year.','1955'],
  ['evidence','A note says Kira led the review and Jules took notes. Who led it? Only the name.','Kira',
    'Who took the notes? Just the name.','Jules']
];
async function run(){
  if(bench.model!=='local'||!process.env.SCOUT_LOCAL_REASONING_PORT||!process.env.SCOUT_LOCAL_REASONING_KEY)
    throw Error('Use only an authenticated loopback reasoning server.');
  const rows=[];
  await browserTest(async open=>{
    for(const voice of [false,true])await open(async p=>{
      if(!await p.evaluate(()=>localReasoningAvailable))throw Error('Local reasoning is disabled');
      for(const [name,first,firstAnswer,follow,followAnswer] of examples){
        const row={name,firstMode:voice?'voice':'text',turns:[]};
        for(const [question,expected,channel,followUp] of [[first,firstAnswer,voice,false],[follow,followAnswer,!voice,true]]){
          const start=Date.now();
          const answer=await turn(p,question,channel,{followUp});
          const passed=answer?.trim().toLowerCase()===expected.toLowerCase();
          row.turns.push({passed,ms:Date.now()-start,...(passed?{}:{answer})});
        }
        rows.push(row);
        console.error(row.firstMode,name,row.turns.map(t=>t.passed?'pass':'miss').join(' '));
      }
    });
  });
  const calls=bench.measurement().providerCalls;
  if(calls)throw Error('Unexpected external model request');
  console.log(JSON.stringify({externalCalls:calls,rows},null,2));
  if(rows.some(row=>row.turns.some(t=>!t.passed)))process.exitCode=1;
}
run().catch(e=>{console.error(e);process.exitCode=1;});
