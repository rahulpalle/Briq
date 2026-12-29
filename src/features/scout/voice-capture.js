// Capture one utterance at a time. Transport boundaries never submit a turn.
class ScoutCapture extends AudioWorkletProcessor {
  constructor(){
    super()
    this.reset()
    this.noise=.003
    this.port.onmessage=({data})=>{
      if(typeof data==='boolean'){
        this.reset()
        this.enabled=data
      }else this.playback=data.playback
    }
  }
  reset(){
    this.parts=[]
    this.size=this.hot=this.silent=0
    this.started=this.overlap=false
    this.sent=0
  }
  emit(final){
    if(final && this.sent && this.sent===this.hot){
      this.port.postMessage({type:'end'})
      this.reset()
      return
    }
    const audio=new Int16Array(this.size)
    let i=0
    for(const part of this.parts){audio.set(part,i);i+=part.length}
    this.port.postMessage({type:final?'end':'chunk',audio,overlap:this.overlap},[audio.buffer])
    if(final)this.reset()
    else {
      // Keep a little overlap only when forced to split in the middle of a word.
      const tail=this.silent<sampleRate*.08?this.parts.slice(-Math.ceil(sampleRate*.4/this.parts.at(-1).length)):[]
      this.parts=tail
      this.sent=this.hot
      this.overlap=!!tail.length
      this.size=tail.reduce((n,p)=>n+p.length,0)
    }
  }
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
    const rms=Math.sqrt(sum/samples.length)
    // Require a stronger onset over speaker leakage, then follow quiet syllables.
    const overSpeech=this.playback&&!this.started
    const loud=rms>Math.max(overSpeech?.032:this.started?.009:.014,this.noise*(overSpeech?4:2.5))
    if(!this.started&&!loud)this.noise+=.015*(Math.min(.012,rms)-this.noise)
    this.parts.push(pcm);this.size+=pcm.length
    if(loud){this.hot+=pcm.length;this.silent=0}
    else this.silent+=pcm.length
    if(!this.started && this.hot>sampleRate*(overSpeech?.14:.105)){
      this.started=true
      this.port.postMessage({type:'start'})
    }
    if(!this.started){
      if(this.silent>sampleRate*.09)this.hot=0
      while(this.size>sampleRate*.32)this.size-=this.parts.shift().length
    }else if(this.silent>sampleRate*.78){
      if(this.hot>sampleRate*.15)this.emit(true)
      else {this.port.postMessage({type:'discard'});this.reset()}
    }else if(this.size>=sampleRate*18 || (this.size>sampleRate*10 && this.silent>sampleRate*.16)){
      this.emit(false)
    }
    return true
  }
}
registerProcessor('scout-capture',ScoutCapture)
