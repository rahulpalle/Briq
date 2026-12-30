const mimeTypes = new Map([
  ['audio/webm', 'webm'],
  ['audio/webm;codecs=opus', 'webm'],
  ['audio/mp4', 'mp4'],
  ['audio/ogg', 'ogg'],
  ['audio/ogg;codecs=opus', 'ogg'],
  ['audio/wav', 'wav'],
  ['audio/wave', 'wav'],
  ['audio/mpeg', 'mp3']
]);

export function meetingAudioExtension(mime) {
  return mimeTypes.get(String(mime || '').toLowerCase()) || '';
}

export async function transcribeMeetingAudio({
  apiKey,
  fetchImpl = fetch,
  audio,
  mime,
  language,
  keywords=[]
} = {}) {
  if (!apiKey) throw Object.assign(Error('Meeting transcription is unavailable.'), {status: 503});
  const extension = meetingAudioExtension(mime);
  if (!extension) throw Object.assign(Error('Send a supported meeting audio clip.'), {status: 400});
  if (typeof audio !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio) || audio.length > 1800000) {
    throw Object.assign(Error('Send a short meeting audio clip.'), {status: 400});
  }
  const bytes = Buffer.from(audio, 'base64');
  if (bytes.length < 64 || bytes.length > 1200000) {
    throw Object.assign(Error('Send a short meeting audio clip.'), {status: 400});
  }
  const form = new FormData();
  form.append('model', 'gpt-transcribe');
  form.append('file', new Blob([bytes], {type: mime.split(';')[0]}), 'speech.' + extension);
  if (typeof language === 'string' && /^[a-z]{2}$/.test(language)) form.append('languages[]', language);
  for(const term of keywords)form.append('keywords[]',term);
  const response = await fetchImpl('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + apiKey},
    body: form,
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403
      ? 'Meeting transcription is unavailable.'
      : 'Could not transcribe that speech. Try again.';
    throw Object.assign(Error(message), {status: response.status === 429 ? 429 : 502});
  }
  return String(result.text || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
}
