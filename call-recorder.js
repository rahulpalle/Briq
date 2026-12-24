// Capture only meeting tiles and WebRTC audio tracks. Mixing track sources keeps later joiners audible.
async function captureMeeting(tiles,audioTracks,onStop) {
  const canvas = document.createElement('canvas');
  const initialTiles=tiles();
  const camera=initialTiles.length===1 ? initialTiles[0].querySelector('video.on') : null;
  const settings=camera?.srcObject?.getVideoTracks()[0]?.getSettings();
  const cameraWidth=camera?.videoWidth || settings?.width;
  const cameraHeight=camera?.videoHeight || settings?.height;
  // A recording keeps one frame size so a camera change cannot resize the saved file.
  canvas.width=cameraWidth && cameraHeight ? cameraWidth : 1280;
  canvas.height=cameraWidth && cameraHeight ? cameraHeight : 720;
  const ctx = canvas.getContext('2d');
  // The recording mix needs a clock even when the device has no available speaker.
  const ac = new AudioContext({sinkId:{type:'none'}});
  let stream,timer,recorder,contentLeft=canvas.width,contentRight=0;
  const sources = new Map();
  function cleanup() {
    clearInterval(timer);
    for (const source of sources.values()) source.disconnect();
    stream?.getTracks().forEach(track => track.stop());
    ac.close().catch(() => {});
  }
  try {
    await ac.resume();
    const destination = ac.createMediaStreamDestination();
    function paint() {
      const cells = tiles(), columns = Math.ceil(Math.sqrt(cells.length)), rows = Math.ceil(cells.length/columns);
      // The blank parts of a recording are encoded along with the video tiles.
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--hover').trim() || '#202020';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      const width = canvas.width / columns, height = canvas.height / rows;
      cells.forEach((tile,index) => {
        const x = width*(index%columns), y = height*Math.floor(index/columns);
        const video = tile.querySelector('video');
        let imageX=x, imageBottom=y+height, imageWidth=width;
        if (video.classList.contains('on') && video.readyState >= 2 && video.videoWidth) {
          ctx.fillStyle='#000';
          ctx.fillRect(x,y,width,height);
          const scale = Math.min(width/video.videoWidth,height/video.videoHeight);
          const w = video.videoWidth*scale, h = video.videoHeight*scale;
          imageX=x+(width-w)/2;
          const imageY=y+(height-h)/2;
          imageBottom=imageY+h;
          imageWidth=w;
          ctx.drawImage(video,imageX,imageY,w,h);
        }
        // A camera-off tile and its name badge can use the entire tile.
        contentLeft=Math.min(contentLeft,imageX);
        contentRight=Math.max(contentRight,imageX+imageWidth);
        ctx.font='20px sans-serif';
        const caption=tile.querySelector('.badge').textContent;
        const badgeWidth=Math.min(imageWidth-16,ctx.measureText(caption).width+14);
        if(badgeWidth>14){
          ctx.fillStyle='#111d';
          ctx.beginPath();
          ctx.roundRect(imageX+8,imageBottom-36,badgeWidth,28,6);
          ctx.fill();
          ctx.fillStyle='white';
          ctx.fillText(caption,imageX+15,imageBottom-15,badgeWidth-14);
        }
      });
      const tracks = audioTracks().filter(track => track.readyState === 'live');
      for (const track of tracks) {
        if (sources.has(track)) continue;
        const source = ac.createMediaStreamSource(new MediaStream([track]));source.connect(destination);sources.set(track,source);
      }
      for (const [track,source] of sources) if (!tracks.includes(track)) {source.disconnect();sources.delete(track);}
      stream?.getVideoTracks()[0]?.requestFrame?.();
    }
    stream = canvas.captureStream(10);
    paint(); timer = setInterval(paint,100);
    stream.addTrack(destination.stream.getAudioTracks()[0]);
    const mime = ['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream,mime ? {mimeType:mime} : undefined);
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      cleanup();
      const blob=chunks.length?new Blob(chunks,{type:recorder.mimeType}):null;
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href=url; a.download='Meeting ' + new Date().toISOString().replace(/[:.]/g,'-') +
          (recorder.mimeType.includes('mp4') ? '.mp4' : '.webm');a.textContent = 'Download recording'; document.getElementById('downloads').append(a);
      }
      // Only the area outside every frame's content can be hidden in playback.
      const left=Math.floor(contentLeft/canvas.width*1000);
      const right=Math.ceil(contentRight/canvas.width*1000);
      onStop(blob,right>left ? {left,right} : undefined);
    };
    recorder.start(1000);paint();
    return recorder;
  } catch(error) {cleanup();throw error;}
}
