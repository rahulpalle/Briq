import {transcribeMeetingAudio} from '../meetings/meeting-transcribe.mjs';

function invalid(){
  throw Object.assign(Error('Invalid voice clip.'),{status:400});
}

// One bounded clip of 16 kHz mono PCM. A spoken turn can span many clips.
function wavClip(audio){
  if(typeof audio!=='string'||audio.length>1152000||!/^[A-Za-z0-9+/]+={0,2}$/.test(audio))invalid();
  const samples=Buffer.from(audio,'base64');
  if(samples.length<3200||samples.length%2)invalid();
  const header=Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(36+samples.length,4);
  header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20);
  header.writeUInt16LE(1,22);
  header.writeUInt32LE(16000,24);
  header.writeUInt32LE(32000,28);
  header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);
  header.write('data',36);
  header.writeUInt32LE(samples.length,40);
  return Buffer.concat([header,samples]).toString('base64');
}

export async function scoutVoice(data,apiKey,fetchImpl=fetch){
  if(!apiKey)throw Object.assign(Error('Voice unavailable.'),{status:503});
  if(data.audio!==undefined){
    const audio=wavClip(data.audio);
    // Public vocabulary only. Never bias recognition with approval commands,
    // user names, prior drafts or a list of this account's actual connections.
    const keywords=['Briq','Scout','GitHub','Stripe','Shopify','HubSpot','Airtable','Instagram','Facebook'];
    return {text:await transcribeMeetingAudio({apiKey,fetchImpl,audio,mime:'audio/wav',keywords})};
  }
  if(typeof data.speak!=='string'||!data.speak.trim()||data.speak.length>1200)invalid();
  const response=await fetchImpl('https://api.openai.com/v1/audio/speech',{
    method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'alloy',input:data.speak,response_format:'mp3'}),
    signal:AbortSignal.timeout(30000)
  });
  if(!response.ok)throw Object.assign(Error('Speech unavailable.'),{status:502});
  return {sound:Buffer.from(await response.arrayBuffer()).toString('base64')};
}
