// Local CLI only. One socket per utterance, no shared conversation, account
// context, tools, generated answers or client-supplied provider options.
import WebSocket,{WebSocketServer} from 'ws';
import {scoutVoice} from './scout-voice.mjs';

const model='gpt-live-transcribe';
const endpoint='wss://api.openai.com/v1/realtime?intent=transcription';
const local=req=>/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host || '') &&
  req.headers.origin==='http://'+req.headers.host && req.headers['sec-fetch-site']!=='cross-site';

export async function speakLocally(req,reply,key,query){
  if(!local(req))return reply(403,{error:'Open the local workspace.'});
  if(req.method!=='POST' || !/^application\/json\b/i.test(req.headers['content-type']||''))return reply(405,{error:'Expected JSON POST.'});
  try{
    const chunks=[];
    let n=0;
    for await(const part of req){
      if((n+=part.length)>10000)return reply(413,{error:'Shorten the speech.'});
      chunks.push(part);
    }
    const {speak}=JSON.parse(Buffer.concat(chunks).toString());
    return reply(200,await scoutVoice({speak},key,query));
  }catch(e){return reply(e instanceof SyntaxError?400:e.status||502,{error:'Unable to play speech.'});}
}

// 16 kHz signed little-endian PCM to 24 kHz. The worklet submits even
// sample counts. Carry the last sample across boundaries for interpolation.
function resample(bytes,previous){
  const pcm=Buffer.alloc(bytes.length/2*3);
  for(let i=0,j=0;i<bytes.length;i+=4,j+=6){
    const a=bytes.readInt16LE(i),b=bytes.readInt16LE(i+2);
    pcm.writeInt16LE(previous??a,j);
    pcm.writeInt16LE(Math.round(((previous??a)+2*a)/3),j+2);
    pcm.writeInt16LE(Math.round((2*a+b)/3),j+4);
    previous=b;
  }
  return {pcm,previous};
}

export function attachTranscription(server,key,connect=(url,init)=>new WebSocket(url,init)){
  if(!key)throw Error('Realtime voice requires an API key on the local server.');
  const listener=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:65536});
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/api/scout-live' || !local(req) || listener.clients.size>=3)return socket.destroy();
    listener.handleUpgrade(req,socket,head,client=>{
      let ready=false,ended=false,committed=false,item,previous,total=0,done=false;
      const buffer=[];
      const remote=connect(endpoint,{headers:{Authorization:'Bearer '+key},handshakeTimeout:10000,maxPayload:1024*1024});
      const timer=setTimeout(()=>finish(),130000);
      let finalTimer;
      function finish(text){
        if(done)return;
        done=true;
        clearTimeout(timer);
        clearTimeout(finalTimer);
        if(remote.readyState!==WebSocket.CLOSED)remote.terminate();
        if(client.readyState===WebSocket.OPEN){
          if(text)client.send(JSON.stringify({text}));
          client.close(text?1000:1011);
        }
      }
      function send(event){remote.send(JSON.stringify(event));}
      function flush(){
        if(!ready || done || committed)return;
        while(buffer.length){
          if(remote.bufferedAmount>2000000)return finish();
          const converted=resample(buffer.shift(),previous);
          previous=converted.previous;
          send({type:'input_audio_buffer.append',audio:converted.pcm.toString('base64')});
        }
        if(ended){
          committed=true;
          send({type:'input_audio_buffer.commit'});
        }
      }
      for(const peer of [client,remote]){
        peer.on('close',()=>finish());
        peer.on('error',()=>finish());
      }
      client.on('message',(bytes,binary)=>{
        if(done || ended)return finish();
        if(binary){
          total+=bytes.length;
          if(!bytes.length || bytes.length%4 || total>32000*110 || (!ready && total>320000))return finish();
          buffer.push(bytes);
        }else if(bytes.toString()==='end' && total>=3200){
          // The long deadline accommodates speech, not a stuck final
          // transcript. A timeout must never submit a partial utterance.
          ended=true;
          finalTimer=setTimeout(()=>finish(),20000);
        }else return finish();
        flush();
      });
      remote.on('open',()=>send({type:'session.update',session:{type:'transcription',
        audio:{input:{format:{type:'audio/pcm',rate:24000},transcription:{model},turn_detection:null}}}}));
      remote.on('message',bytes=>{
        if(done)return;
        let e;
        try{e=JSON.parse(bytes.toString());}catch{return finish();}
        if(e?.type==='session.updated'){
          if(e.session?.type!=='transcription' || e.session.audio?.input?.transcription?.model!==model ||
            e.session.audio.input.turn_detection!=null)return finish();
          ready=true;
          flush();
        }else if(e?.type==='input_audio_buffer.committed'){
          if(!committed || item || typeof e.item_id!=='string' || !e.item_id)return finish();
          item=e.item_id;
        }else if(e?.type==='conversation.item.input_audio_transcription.completed'){
          if(!item || e.item_id!==item || typeof e.transcript!=='string' || e.transcript.length>64000)return finish();
          finish(e.transcript.trim());
        }else if(e?.type==='error'||e?.type==='conversation.item.input_audio_transcription.failed')finish();
      });
    });
  });
}
