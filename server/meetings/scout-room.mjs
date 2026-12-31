import {EventEmitter} from 'node:events';
import {meetingAskContext} from './meeting-ask.mjs';
import {modelReasoningLevels} from '../scout/scout-server.mjs';
import scoutUtilities from '../../src/features/scout/scout-utilities.js';

// Only a participant's own addressed, complete turn reaches this parser.
// An intent proposes a local review. It carries no permission to execute.
export function presentationIntent(question){
  const q=question.trim().replace(/^(?:(?:can|would|could|will) you |please |hey scout[, ]+)+/i,'').replace(/[.?!]+$/,'');
  if(!/^(?:show|share|present|pull up|display|bring up|walk (?:us|everyone) through|put|turn|convert|make|build|create|prepare|generate|give us|go through)\b/i.test(q)||
    /\b(?:don't|do not|never|privately|just me|send|delete|publish|upload|email|do we|maybe|no need)\b/i.test(q))return;
  const deck=/\b(?:slide deck|slides|presentation|deck|powerpoint)\b/i.test(q);
  const sheet=/\b(?:workbook|sheet|spreadsheet)\b/i.test(q.replace(/\bbalance sheets?\b/gi,''));
  const doc=/\b(?:doc|document|memo)\b/i.test(q);
  const useVisual=deck&&/\b(?:this|that|it|these|the current|the shared|the results|the dashboard|the graph|the visual|the chart|those)\b/i.test(q)&&!doc&&!sheet;
  const meeting=deck&&/\b(?:meeting (?:recap|notes|summary)|discussion|decisions|action items|what we (?:said|discussed))\b/i.test(q);
  if(!useVisual&&!meeting&&!sheet&&!doc&&!deck)return;
  if(sheet&&/\b(?:spreadsheet|sheet) (?:formula|function|errors?|help|syntax)\b/i.test(q))return;
  if(!useVisual&&!meeting&&!/^(?:show|share|present|pull up|display|bring up|walk|go through|put)\b/i.test(q)&&!(deck&&(sheet||doc)))return;
  if(!useVisual&&!meeting&&!(deck&&(sheet||doc))&&!/^(?:present|share|walk|go through)\b/i.test(q)&&
    !/\b(?:everyone|the room|us|the team|on (?:the )?(?:stage|screen)|to the meeting|to the group|my|our|from|named|called|deck)\b|["“]/i.test(q)&&
    !/^(?:show|display|pull up|bring up) (?:the )?.+ (?:doc|document|sheet|spreadsheet|workbook|slides)$/i.test(q))return;
  const kind=deck?'slides':sheet&&!/\b(?:dashboard|chart|graph)\b/i.test(q)?'sheet':doc?'document':'dashboard';
  return {kind:'present',host:true,command:q,deck,format:kind,useVisual:useVisual&&!meeting,meeting};
}

export function roomIntent(text) {
  const original=text.trim().replace(/^(?:(?:hey )?(?:scout|briq)[, ]+)?(?:(?:can|could|would|will) you )?(?:please )?/i,'').trim();
  const q=original.replace(/[.!?]+$/,'');
  let match;
  const projection=presentationIntent(q);
  if(projection)return projection;
  // Preserve private workspace navigation and ordinary screen sharing.
  const workspaceView=/^(?:show (?:everyone|the room)|present) (?:my |the )?(?:home |workspace )?dashboard$/i.test(q);
  if(!workspaceView&&/^(?:present|share|show us|show everyone|show the room|put on stage|show .+ (?:to everyone|on (?:the )?stage)$|show (?:a |the )?dashboard (?:of|for))\b/i.test(q)&&
    /\b(?:dashboard|graph|chart|slides?|deck|presentation)\b/i.test(q))
    return {kind:'present',host:true,deck:/\b(?:slides?|deck|presentation)\b/i.test(q),command:q};
  if(/^(?:open|show|launch) (?:my |a )?(?:private )?(?:scout|workspace) chat$/i.test(q))
    return {kind:'chat',prompt:''};
  if((match=/^(?:privately[,: ]+|in (?:my )?(?:workspace|private chat)[,: ]+|(?:ask|use|open) (?:private )?scout(?: chat)?[,: ]+)(.+)$/is.exec(original)))
    return {kind:'chat',prompt:match[1]};
  if(/^(?:analy[sz]e|describe|explain|read|look at|review|inspect|summari[sz]e) (?:what(?:'s| is) on )?(?:my |the |this )?(?:shared )?(?:screen|window|tab|slide|camera|video|camera feed)(?:[ ,].*)?$|^what (?:can you see|is (?:shown |visible )?on (?:the |my )(?:shared )?screen)$/i.test(q))
    return {kind:'vision',prompt:q,camera:/\b(?:camera|video)\b/i.test(q)};
  if((match=/^(start|stop|pause|resume) (?:the )?(recording|transcription|transcript|recording the meeting)$/i.exec(q)))
    return {kind:/^record/i.test(match[2])?'record':'transcribe',enabled:/^(start|resume)$/i.test(match[1]),host:true};
  if((match=/^(lock|unlock) (?:the |this )?(?:room|meeting|call)$/i.exec(q)))
    return {kind:'lock',enabled:match[1].toLowerCase()==='lock',host:true};
  if((match=/^(enable|disable|turn on|turn off) (?:the )?(?:waiting room|lobby)$/i.exec(q)))
    return {kind:'waiting',enabled:/^(enable|turn on)$/i.test(match[1]),host:true};
  if(/^(?:end|finish) (?:the |this )?(?:meeting|call)(?: for everyone)?$/i.test(q))return {kind:'end',host:true};
  if(/^(?:mute (?:everyone|all|all participants|everybody)(?: else| except me)?)$/i.test(q))
    return {kind:'muteAll',host:true};
  if(/^(?:share (?:my |the )?(?:screen|tab|window)|start (?:screen sharing|presenting))$/i.test(q))return {kind:'screen',enabled:true};
  if(/^(?:stop (?:screen sharing|sharing(?: my screen)?|presenting))$/i.test(q))return {kind:'screen',enabled:false};
  if(/^(?:mute|unmute) (?:me|my (?:mic|microphone))$/i.test(q))return {kind:'mic',enabled:/^unmute/i.test(q)};
  if((match=/^(?:turn|switch) (on|off) (?:my |the )?(?:camera|video)$/i.exec(q)))return {kind:'camera',enabled:match[1].toLowerCase()==='on'};
  if((match=/^(?:mute|remove|admit|decline) (?!yourself$|scout$|me$|(?:this|the|my) (?:message|task|draft|file)\b)([\p{L}\p{M}\d .'’-]{1,80}?)(?: (?:from|to|into) (?:the |this )?(?:call|meeting|room))?$/iu.exec(q)))
    return {kind:q.split(' ')[0].toLowerCase(),name:match[1],host:true};
  if(/^(?:start|create|open) (?:a |an )?(?:new |instant )?(?:meeting|video meeting|group call)(?: now)?$/i.test(q))return {kind:'newMeeting'};
  if((match=/^(?:join|open) (?:the )?(?:meeting|call) (?:named |called )?(.{1,140})$/i.exec(q)))
    return {kind:'join',name:match[1]};
  if((match=/^(?:(?:start|make|place) (?:a )?)?(?:(video|audio|voice) )?call (?:with )?(?!me$|this |that )([\p{L}\p{M}\d .'’_-]{1,80})$/iu.exec(q)))
    return {kind:'call',media:match[1]?.toLowerCase()==='video'?'video':'audio',name:match[2],host:true};
  if((match=/^invite (.{1,80}?) (?:to|into) (?:this |the )?(?:call|room|meeting)$/i.exec(q)))
    return {kind:'invite',name:match[1],host:true};
  if(/^invite (?:people|participants|someone)$|^(?:show|copy|share) (?:the )?(?:meeting |call )?(?:link|invite)$/i.test(q))return {kind:'link'};
  if(/^(?:scroll|page (?:up|down)|highlight|point to|clear (?:the )?(?:search|filter)|(?:select|open) (?:the )?(?:first|second|third|last)|(?:search|filter) (?:in )?(?:crm|meetings|tasks|calls|calendar|docs|sheets|files|messages|notes)|(?:show|read|list) (?:me )?(?:the )?(?:visible|results)|(?:show|open) (?:my |the )?calendar (?:today|tomorrow|yesterday|next|last))\b/i.test(q))
    return {kind:'navigate',command:q};
  if(/^(?:research|search (?:the )?web|look up|run|automate|build|debug|search my|find my|check my)\b/i.test(q)||
    (/\b(?:and then|then|after that)\b/i.test(q)&&/^(?:create|make|schedule|send|write|draft|prepare|find|generate|open)\b/i.test(q)))
    return {kind:'chat',prompt:original};
  if(/^(?:show|open|display|present|pull up|bring up|go to|switch to|take me to)\b/i.test(q) &&
      !/\b(?:decisions?|action items?|next steps|recap|who|what|when|discussion|meeting notes|transcript|participants|attendees)\b/i.test(q)){
    const share=/^present |^show (?:everyone|the room) | (?:for|to) (?:everyone|the room|the meeting|all participants)$/i.test(q);
    const command=q.replace(/^(?:present|display|show everyone|show the room) /i,'show ')
      .replace(/ (?:for|to) (?:everyone|the room|the meeting|all participants)$/i,'');
    if(/\b(?:home|dashboards?|meetings?|calls|calendar|schedule|tasks?|mail|email|inbox|crm|messages|bots?|agents?|automations|skills|docs|documents|sheets|spreadsheets|slides|files|folders|notes|charts|databases|code|simulations|contacts|activity|shared|starred|trash|plugins|organizations|forms|drawings|snippets|pdfs|space|chats|triggers)\b/i.test(command))
      return {kind:'views',command,share};
  }
  if(/\b(?:my (?:inbox|e-?mails?|mail|calendar|files|contacts|usage|drive|storage)|connected (?:accounts|apps))\b/i.test(q))
    return {kind:'chat',prompt:original};
  return null;
}

// Use the native Scout handler and response verification, without forwarding
// any workspace session, private provider grant or ability to invoke tools.
export function sharedMeetingAnswer(handler,models,{apiKey,anthropicKey,geminiKey}){
  const allowed=models.filter(m=>m&&m!=='local'&&(m.startsWith('claude-')?anthropicKey:m.startsWith('gemini-')?geminiKey:apiKey));
  if(!handler||!allowed.length)return;
  const levels=Object.fromEntries(allowed.map(m=>[m,modelReasoningLevels(m)]));
  const answerMeeting=async({question,entries,history,signal,spoken,preferred},webQuery)=>{
    signal.throwIfAborted();
    const {complex,reasoningEffort}=scoutUtilities.turnRoute(question,0,history.at(-2)?.content);
    const model=allowed.includes(preferred)?preferred:scoutUtilities.routeOptions(allowed[0],allowed,complex,levels)[0];
    if(webQuery)return runWebSearch(handler,model,webQuery,signal);
    const context={page:{name:'Shared meeting',text:meetingAskContext({transcript:entries})},files:[],attachments:[]};
    const body={sharedReply:true,voiceCall:!!spoken,suiteAgent:false,allowRead:false,allowFileEdit:false,allowActions:false,
      connectedApps:[],model,reasoningEffort,messages:[...history,{role:'user',content:question}],context:JSON.stringify(context)};
    const response=new EventEmitter(),cancel=()=>response.emit('close');
    signal.addEventListener('abort',cancel,{once:true});
    try{
      let answer;
      await handler({headers:{'content-type':'application/json'},method:'POST',body,sharedMeeting:true},
        response,'/api/assistant',(status,data)=>{if(status===200 && typeof data.text==='string')answer=data.text.trim();});
      signal.throwIfAborted();
      return answer;
    }finally{signal.removeEventListener('abort',cancel);}
  };
  // Web requests have no access to the transcript, prior turns or tools
  // beyond the configured provider's existing public web search.
  answerMeeting.search=(query,signal,preferred,question=query)=>answerMeeting({question,entries:[],history:[],signal,preferred},query);
  return answerMeeting;
}

// Mirror Scout Chat's isolated web turn. A web query has no transcript,
// attachments, workspace grants, custom prompt, or write permissions.
async function runWebSearch(handler,model,query,signal,cookie){
  signal.throwIfAborted();
  const response=new EventEmitter(),cancel=()=>response.emit('close');
  signal.addEventListener('abort',cancel,{once:true});
  try{
    let answer;
    const body={model,webQuery:query,sharedReply:true,context:'',messages:[{role:'user',content:query}]};
    const headers={'content-type':'application/json'};
    if(cookie)headers.cookie=cookie;
    await handler({headers,method:'POST',body,sharedMeeting:true},response,'/api/assistant',(status,data)=>{
      if(status===200&&data.text&&data.webCitations?.length)answer={text:data.text,citations:data.webCitations};
    });
    signal.throwIfAborted();
    return answer;
  }finally{signal.removeEventListener('abort',cancel);}
}

// Loopback only. The host explicitly authorizes searches in one current room.
// The existing Chat handler validates its revocable session on every request.
// Never give the room an API key, the browser's cookie jar or a general chat function.
export async function personalMeetingSearch(handler,headers){
  const token=headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('sync_ai='));
  if(!token)return;
  let personal;
  await handler({headers:{cookie:token},method:'GET'},new EventEmitter(),'/api/assistant/models',
    (status,data)=>{if(status===200)personal=data.personalModel;});
  if(personal)return (query,signal)=>runWebSearch(handler,'personal:'+personal,query,signal,token);
}
