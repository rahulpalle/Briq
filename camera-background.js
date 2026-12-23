// Only the processed track enters the meeting stream when an effect is selected.
const palettes={slate:['#293449','#61768d'],forest:['#163332','#628172'],dusk:['#372147','#a36165']};
let loading;
async function loadSegmenter(){
  const {ImageSegmenter,FilesetResolver}=await import('./vendor/meeting/vision_bundle.mjs');
  return ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks('/vendor/meeting'),{
    baseOptions:{modelAssetPath:'/vendor/meeting/selfie.tflite'},runningMode:'VIDEO',
    outputConfidenceMasks:true,outputCategoryMask:false
  });
}
export async function replaceBackground(source,style,failed){
  const segmenter=await (loading??=loadSegmenter().catch(error=>{loading=null;throw error;}));
  const camera=document.createElement('video');
  camera.muted=true;camera.playsInline=true;
  camera.srcObject=new MediaStream([source]);
  await camera.play();
  const canvas=document.createElement('canvas'), mask=document.createElement('canvas');
  canvas.width=Math.min(1280,camera.videoWidth);
  canvas.height=Math.round(camera.videoHeight*canvas.width/camera.videoWidth);
  const ctx=canvas.getContext('2d'),alpha=mask.getContext('2d');
  let gradient,blur;
  if(style==='blur'){
    const reduced=document.createElement('canvas');
    reduced.width=Math.max(1,Math.round(canvas.width/20));
    reduced.height=Math.max(1,Math.round(canvas.height/20));
    blur=reduced.getContext('2d');
  }else{
    gradient=ctx.createLinearGradient(0,0,canvas.width,canvas.height);
    palettes[style].forEach((color,i)=>gradient.addColorStop(i,color));
  }
  let timer,track,pixels;
  function stop(){
    clearTimeout(timer);camera.srcObject=null;track?.stop();
  }
  function draw(){
    try{
      segmenter.segmentForVideo(camera,performance.now(),result=>{
        const person=result.confidenceMasks[0],values=person.getAsFloat32Array();
        if(!pixels){
          mask.width=person.width;mask.height=person.height;
          pixels=alpha.createImageData(mask.width,mask.height);
        }
        for(let i=0;i<values.length;i++)pixels.data[i*4+3]=(values[i]-.25)*510;
        alpha.putImageData(pixels,0,0);
        ctx.globalCompositeOperation='copy';
        ctx.drawImage(camera,0,0,canvas.width,canvas.height);
        ctx.globalCompositeOperation='destination-in';
        ctx.drawImage(mask,0,0,canvas.width,canvas.height);
        ctx.globalCompositeOperation='destination-over';
        if(blur){
          blur.drawImage(camera,0,0,blur.canvas.width,blur.canvas.height);
          ctx.drawImage(blur.canvas,0,0,canvas.width,canvas.height);
        }else{
          ctx.fillStyle=gradient;
          ctx.fillRect(0,0,canvas.width,canvas.height);
        }
      });
      timer=setTimeout(draw,50);
    }catch(error){stop();if(!track)throw error;failed();}
  }
  draw();
  track=canvas.captureStream(20).getVideoTracks()[0];
  return {track,stop};
}
