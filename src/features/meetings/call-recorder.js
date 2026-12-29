function meetingTileGrid(count) {
  const columns=Math.max(1,Math.ceil(Math.sqrt(count)));
  return {columns,rows:Math.max(1,Math.ceil(count/columns))};
}

function usesCameraLayout(tiles) {
  return tiles.length>=1 && tiles.length<=4 && !tiles.some(tile=>tile.classList.contains('presenting'));
}

// Capture only meeting tiles and WebRTC audio tracks. Mixing track sources keeps later joiners audible.
async function captureMeeting(tiles,audioTracks,onStop) {
  const canvas = document.createElement('canvas');
  const initialTiles=tiles();
  const camera=initialTiles.length===1 ? initialTiles[0].querySelector('video.on') : null;
  const settings=camera?.srcObject?.getVideoTracks()[0]?.getSettings();
  const {width:cameraWidth,height:cameraHeight}=settings?.width && settings.height ? settings :
    {width:camera?.videoWidth,height:camera?.videoHeight};
  // Fix the frame size at the start so the encoded video survives joins and departures.
  const cameraLayout=usesCameraLayout(initialTiles);
  const keepCameraResolution=cameraLayout && cameraWidth>0 && cameraHeight>0 && cameraWidth*3===cameraHeight*4;
  canvas.width=keepCameraResolution ? cameraWidth : cameraLayout ? 960 : 1280;
  canvas.height=keepCameraResolution ? cameraHeight : 720;
  const ctx = canvas.getContext('2d');
  // The recording mix needs a clock even when the device has no available speaker.
  const ac = new AudioContext({sinkId:{type:'none'}});
  let stream,timer,recorder,hasPicture=false,hasGroup=false;
  let contentLeft=canvas.width,contentRight=0,contentTop=canvas.height,contentBottom=0;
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
      const cells=tiles();
      const {columns,rows}=meetingTileGrid(cells.length);
      const fillTiles=usesCameraLayout(cells);
      const featured=fillTiles && cells.length===3;
      if(cells.length>1)hasGroup=true;
      // The blank parts of a recording are encoded along with the video tiles.
      ctx.fillStyle='#000';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      const columnWidth=canvas.width/columns, maxRowHeight=canvas.height/rows;
      const featuredWidth=Math.round(canvas.width*2/3);
      const rowHeights=Array(rows).fill(0);
      const pictures=cells.map((tile,index)=>{
        const video = tile.querySelector('video');
        if(!video.classList.contains('on') || video.readyState<2 || !video.videoWidth)return null;
        const scale=Math.min(columnWidth/video.videoWidth,maxRowHeight/video.videoHeight);
        const picture={video,width:video.videoWidth*scale,height:video.videoHeight*scale};
        const row=Math.floor(index/columns);
        rowHeights[row]=Math.max(rowHeights[row],picture.height);
        return picture;
      });
      // Pack the fitted rows together. Any unused height stays above and below the grid.
      const heights=rowHeights.map(height=>height || maxRowHeight);
      const gridHeight=heights.reduce((total,height)=>total+height,0);
      let nextTop=(canvas.height-gridHeight)/2;
      const rowTops=heights.map(height=>{
        const top=nextTop;
        nextTop+=height;
        return top;
      });
      cells.forEach((tile,index) => {
        const row=featured ? Math.max(0,index-1) : Math.floor(index/columns);
        const column=featured ? Number(index>0) : index%columns;
        const y=fillTiles ? Math.round(row*maxRowHeight) : rowTops[row];
        const x=featured ? featuredWidth*column : columnWidth*column;
        const width=featured ? (column===0 ? featuredWidth : canvas.width-featuredWidth) : columnWidth;
        const height=featured && index===0 ? canvas.height : fillTiles ? Math.round((row+1)*maxRowHeight)-y : heights[row];
        const picture=pictures[index];
        let imageX=x, imageBottom=y+height, imageWidth=width, imageHeight=height;
        if(picture){
          hasPicture=true;
          if(fillTiles){
            const {video}=picture;
            const scale=Math.max(width/video.videoWidth,height/video.videoHeight);
            const sourceWidth=width/scale, sourceHeight=height/scale;
            ctx.drawImage(video,(video.videoWidth-sourceWidth)/2,(video.videoHeight-sourceHeight)/2,
              sourceWidth,sourceHeight,x,y,width,height);
            contentTop=Math.min(contentTop,y);
            contentBottom=Math.max(contentBottom,imageBottom);
          }else{
            imageWidth=picture.width;
            imageHeight=picture.height;
            imageX=x+(width-imageWidth)/2;
            const imageY=y+(height-imageHeight)/2;
            imageBottom=imageY+imageHeight;
            ctx.drawImage(picture.video,imageX,imageY,imageWidth,imageHeight);
            contentTop=Math.min(contentTop,imageY);
            contentBottom=Math.max(contentBottom,imageBottom);
          }
        }
        const soloPlaceholder=!picture && cells.length===1;
        if(!soloPlaceholder){
          contentLeft=Math.min(contentLeft,imageX);
          contentRight=Math.max(contentRight,imageX+imageWidth);
        }
        ctx.font='20px sans-serif';
        const caption=tile.querySelector('.badge').textContent;
        const badgeWidth=Math.min(imageWidth-16,ctx.measureText(caption).width+14);
        if(badgeWidth>14 && imageHeight>=36){
          // Center a solo camera-off label so only its actual footprint limits safe trimming.
          const badgeX=soloPlaceholder ? x+(width-badgeWidth)/2 : imageX+8;
          contentTop=Math.min(contentTop,imageBottom-36);
          contentBottom=Math.max(contentBottom,imageBottom-8);
          if(soloPlaceholder){
            contentLeft=Math.min(contentLeft,badgeX);
            contentRight=Math.max(contentRight,badgeX+badgeWidth);
          }
          ctx.fillStyle='#111d';
          ctx.beginPath();
          ctx.roundRect(badgeX,imageBottom-36,badgeWidth,28,6);
          ctx.fill();
          ctx.fillStyle='white';
          ctx.fillText(caption,badgeX+7,imageBottom-15,badgeWidth-14);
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
      const trimSides=hasPicture && !hasGroup;
      const left=trimSides ? Math.floor(contentLeft/canvas.width*1000) : 0;
      const right=trimSides ? Math.ceil(contentRight/canvas.width*1000) : 1000;
      const top=hasPicture ? Math.floor(contentTop/canvas.height*1000) : 0;
      const bottom=hasPicture ? Math.ceil(contentBottom/canvas.height*1000) : 1000;
      onStop(blob,right>left ? {left,right,top,bottom,audioOnly:!hasPicture} : undefined);
    };
    recorder.start(1000);paint();
    return recorder;
  } catch(error) {cleanup();throw error;}
}
