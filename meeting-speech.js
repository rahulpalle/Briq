(function (root) {
  function recorderType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    return types.find(type => root.MediaRecorder?.isTypeSupported?.(type)) || '';
  }

  function createOpenAICaptionCapture({track, transcribe, onText, onError}) {
    const mime = recorderType();
    if (!root.MediaRecorder || !mime || !root.AudioContext) {
      throw Error('This browser cannot capture meeting audio for transcription.');
    }
    const stream = new MediaStream([track]);
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let recorder, chunks, startedAt, firstVoice, lastVoice, lastInterim;
    let timer, stopped = false, pending = 0, sending = Promise.resolve();

    function energy() {
      analyser.getFloatTimeDomainData(samples);
      return samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
    }

    function startRecorder() {
      const parts = chunks = [];
      startedAt = performance.now();
      firstVoice = lastVoice = lastInterim = null;
      recorder = new MediaRecorder(stream, {mimeType: mime});
      recorder.ondataavailable = event => {
        if (event.data?.size) parts.push(event.data);
      };
      recorder.onerror = () => {
        if (!stopped) onError(Error('The microphone recording stopped unexpectedly.'));
      };
      recorder.start(400);
    }

    // Serialize requests, but keep recording the next sentence while the server responds.
    function send(clip, final) {
      if (pending >= 3) {
        onError(Error('Transcription fell behind. Try sharing captions again.'));
        return;
      }
      pending++;
      sending = sending.then(async () => {
        const blob = await clip;
        if (stopped) return;
        const text = blob.size >= 64 ? await transcribe(blob) : '';
        if (!stopped && (text || final)) onText(text, final);
      }).catch(error => {
        if (!stopped) onError(error);
      }).finally(() => { pending--; });
    }

    function rotate() {
      const current = recorder, parts = chunks;
      if (firstVoice !== null) {
        send(new Promise(resolve => {
          current.onstop = () => resolve(new Blob(parts, {type: mime}));
        }), true);
      }
      if (stopped) return;
      if (current.state !== 'inactive') current.stop();
      if (track.readyState === 'live') startRecorder();
      else clearInterval(timer);
    }

    function tick() {
      if (stopped || recorder.state === 'inactive') return;
      const now = performance.now();
      if (energy() > 0.000225) {
        firstVoice ??= now;
        lastVoice = now;
      }
      // Never retain a whole meeting's silence in the next audio request.
      if (firstVoice === null) {
        if (now - startedAt >= 2000) rotate();
      } else if (now - lastVoice >= 800 || now - firstVoice >= 12000) {
        rotate();
      } else if (!pending && chunks.length && now - (lastInterim ?? firstVoice) >= 1800) {
        lastInterim = now;
        send(new Blob(chunks, {type: mime}), false);
      }
    }

    return {
      start() {
        context.resume().catch(error => { if (!stopped) onError(error); });
        startRecorder();
        timer = setInterval(tick, 100);
      },
      flush() {
        if (!stopped && firstVoice !== null && recorder.state !== 'inactive') rotate();
        return sending;
      },
      abort() {
        stopped = true;
        clearInterval(timer);
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        source.disconnect();
        context.close().catch(() => {});
      }
    };
  }

  if (root.AudioContext && recorderType()) root.createOpenAICaptionCapture = createOpenAICaptionCapture;
})(window);
