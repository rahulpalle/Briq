// Local 16 kHz mono capture. Keep a short lead-in so the first syllable survives.
class ScoutCapture extends AudioWorkletProcessor {
  constructor(){
    super()
    this.reset()
    this.port.onmessage=({data})=>{this.reset();this.enabled=data}
  }
  reset(){this.parts=[];this.size=0;this.hot=0;this.silent=0;this.started=false}
  process(inputs){
    const samples=inputs[0]?.[0]
    if(!samples||!this.enabled)return true
    const pcm=new Int16Array(samples.length)
    let sum=0
    for(let i=0;i<samples.length;i++){
      const v=samples[i]
      pcm[i]=Math.max(-32768,Math.min(32767,v*32768))
      sum+=v*v
    }
    const loud=Math.sqrt(sum/samples.length)>.014
    this.parts.push(pcm);this.size+=pcm.length
    if(loud){this.hot+=pcm.length;this.silent=0}
    else this.silent+=pcm.length
    if(this.hot>sampleRate*.09)this.started=true
    if(!this.started){
      if(this.silent>sampleRate*.12)this.hot=0
      while(this.size>sampleRate*.36)this.size-=this.parts.shift().length
    }else if(this.silent>sampleRate*.82||this.size>=sampleRate*26){
      if(this.hot>sampleRate*.16){
        const audio=new Int16Array(this.size)
        let i=0
        for(const part of this.parts){audio.set(part,i);i+=part.length}
        this.enabled=false
        this.port.postMessage(audio,[audio.buffer])
      }
      this.reset()
    }
    return true
  }
}
registerProcessor('scout-capture',ScoutCapture)
