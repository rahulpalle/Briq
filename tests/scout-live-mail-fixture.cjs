module.exports=function sampleMail(){
  const connectionId='scout_mail_fixture_123';
  const data=[
    ['Avery Brooks','Launch checklist','Can you review the last three items before the release?'],
    ['Noah Park','Design review','The revised mobile screens are ready for a second look.'],
    ['Priya Shah','Quarterly planning','I added the headcount assumptions to the operating plan.'],
    ['Jordan Kim','Customer interviews','Six interviews are confirmed for next week.'],
    ['Elena Cruz','Team offsite','Can we pick a date for the team workshop?'],
    ['Theo Grant','Weekly metrics','Activation is up 8% since the onboarding update.'],
    ['Lena Ortiz','Partner kickoff','Let’s walk through the agenda before Thursday.'],
    ['Sam Rivera','Forecast update','The new supplier estimates are in the base case.'],
    ['Morgan Lee','Hiring plan','Can we open the product designer role this month?'],
    ['Owen West','Research notes','I grouped the feedback by customer segment.'],
    ['Rae Khan','Pricing review','The comparison includes monthly and annual options.'],
    ['Nina Watts','Support rotation','Please check the shifts for next week.']
  ].map(([from,subject,body],i)=>({id:'mail'+i,from:from+' <'+from.split(' ')[0].toLowerCase()+'@example.test>',to:'maya@example.test',
    subject,body:'Hi Maya, '+body,preview:body,unread:i<7,starred:[0,3,6].includes(i),date:new Date(Date.now()-i*1500000).toISOString()}));
  const status={gmail:{connected:true,configured:true,email:'maya@example.test',connectionId},outlook:{connected:false,configured:false}};
  return {connectionId,data,status};
};
