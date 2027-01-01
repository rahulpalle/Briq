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
      }else {
        if(typeof data.playback==='boolean')this.playback=data.playback
        if(typeof data.live==='boolean')this.live=data.live
        if(typeof data.earlyClip==='boolean')this.earlyClip=data.earlyClip
      }
    }
  }
  reset(){
    this.parts=[]
    this.size=this.hot=this.silent=0
    this.started=this.overlap=false
    this.sent=0
    this.voiced=0
    this.quiet=Infinity
    this.envelope=null
    this.peak=0
    this.strong=0
    this.floorFrames=0
    this.edgeMin=Infinity
    this.edgeMax=0
    this.lastSample=0
    this.window=new Float32Array(384)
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
  // A vowel has repeating periods even when its volume is low. Check
  // 24 ms of 16 kHz audio for a pitch between 80 and 400 Hz before
  // interrupting playback. Subsample the correlation to bound work.
  periodic(samples,loud){
    const w=this.window
    w.copyWithin(0,Math.min(samples.length,w.length))
    w.set(samples.subarray(-w.length),Math.max(0,w.length-samples.length))
    if(!loud)return false
    let energy=0
    for(let i=200;i<w.length;i+=2)energy+=w[i]*w[i]
    if(energy<.0001)return false
    let voiced=false
    for(let lag=40;lag<=200;lag+=2){
      let dot=0,power=0
      for(let i=200;i<w.length;i+=2){
        const x=w[i-lag]
        dot+=w[i]*x
        power+=x*x
      }
      if(dot>0 && dot*dot>(this.peak>8*this.quiet ? .28 : .36)*energy*power){
        voiced=true
        if(dot*dot>.90*energy*power)return 2
      }
    }
    return voiced?1:0
  }
  process(inputs){
    const samples=inputs[0]?.[0]
    if(!samples||!this.enabled)return true
    const pcm=new Int16Array(samples.length)
    let sum=0,edge=0
    for(let i=0;i<samples.length;i++){
      const v=samples[i]
      pcm[i]=Math.max(-32768,Math.min(32767,v*32768))
      sum+=v*v
      if(!this.started){
        const change=v-this.lastSample
        edge+=change*change
        this.lastSample=v
      }
    }
    const rms=Math.sqrt(sum/samples.length)
    // Keep the stronger onset over speaker leakage, relaxing it in a quiet room.
    const overSpeech=this.playback&&!this.started
    const lowFloor=this.quiet<.0065 || this.peak>this.quiet*2.3
    const threshold=overSpeech ? (lowFloor ? .006 : .021) : .004
    // In a noisy room a softer syllable can trail a clear rise in level.
    const rising=this.peak>this.quiet*2 && this.noise>.004
    const margin=overSpeech && !lowFloor ? 3 : rising ? 1.72 : 2
    const loud=rms>Math.max(threshold,this.noise*margin)
    if(!this.started){
      // A steady hum can also have a pitch. Require a rise from the recent
      // floor, or a sustained strong periodic signal for speech already underway.
      // A sudden switch to a louder ambient source can look like the
      // start of a vowel. Establish a new local floor on a large step.
      if(this.floorFrames>=sampleRate*.12 && rms>Math.max(.16,this.envelope*8)){
        this.quiet=rms*.66
        this.envelope=rms
        this.peak=rms
      }
      // Track the variation in sample-to-sample changes across loud frames.
      // A steady fan can get loud without the changes typical of speech.
      if(loud){
        const slope=Math.sqrt(edge/samples.length)
        this.edgeMin=Math.min(slope,this.edgeMin*1.003)
        this.edgeMax=Math.max(slope,this.edgeMax*.997)
      }
      this.floorFrames=loud?0:this.floorFrames+samples.length
      this.envelope=this.envelope===null?rms:this.envelope*.6+rms*.4
      this.quiet=Math.min(this.envelope,this.quiet*1.01+.00002)
      this.peak=Math.max(this.envelope,this.peak*.98)
      // Retain the beginning of quiet vowels even across sub-threshold frames.
      const voice=this.periodic(samples,loud)
      this.strong=voice===2 && rms>.07?this.strong+pcm.length:0
      if(voice)this.voiced+=pcm.length
      else {
        this.voiced=Math.max(0,this.voiced-pcm.length*.5)
        if(!loud){
          this.noise+=.025*(Math.min(.012,rms)-this.noise)
        }
      }
    }
    this.parts.push(pcm);this.size+=pcm.length
    if(loud){this.hot+=pcm.length;this.silent=0}
    else this.silent+=pcm.length
    // Short commands may have only a few periodic frames. Accept a short
    // vowel only after a distinct onset, not against a steady background.
    const onset=this.peak>8*this.quiet || (this.edgeMax>this.edgeMin*3.5 && this.noise>.004)
    const voiced=this.voiced>=sampleRate*(onset ? .016 : .040)
    const changing=this.edgeMax>this.edgeMin*1.85 ||
      (this.edgeMax>this.edgeMin*1.48 && this.edgeMax<.021)
    const speechLike=changing || this.edgeMax<.005 || this.strong>=sampleRate*.024
    const shortCommand=onset && this.noise>.004 && this.edgeMax>this.edgeMin*1.8
    // Soft speech may never reach the peak level of a loud interruption.
    // Require both a clear pitch and a change of spectral energy before
    // relaxing the peak check. This is independent of the command spoken.
    const softVoice=this.noise>.004 && this.quiet<.012 && this.peak>this.quiet*2.2 &&
      this.voiced>=sampleRate*.032 && this.edgeMax>this.edgeMin*2.2
    // An abrupt broadband impact can briefly look periodic. Ask for one
    // extra voiced frame on very sharp transients. A sustained, quiet vowel
    // with changing energy is useful even if it never reaches the peak gate.
    const impact=this.edgeMax>=.20 && this.voiced<sampleRate*.024
    const quietVowel=this.noise>.004 && this.quiet<.012 && this.peak>2*this.quiet &&
      this.edgeMax<.014 && this.edgeMax>=this.edgeMin*1.65 &&
      this.hot>=sampleRate*.064 && this.voiced>=sampleRate*.056
    const minimum=shortCommand ? .040 : overSpeech && !lowFloor ? .072 : .056
    const distinct=speechLike && this.hot>=sampleRate*minimum && voiced &&
      (softVoice || this.peak>this.quiet*2.8 || this.strong>=sampleRate*.048)
    if(!this.started && loud && !impact && (quietVowel || distinct)){
      this.started=true
      this.port.postMessage({type:'start'})
    }
    if(!this.started){
      if(this.silent>sampleRate*.09){
        this.hot=this.voiced=0
        this.edgeMin=Infinity
        this.edgeMax=0
      }
      while(this.size>sampleRate*.32)this.size-=this.parts.shift().length
    }else if(this.live){
      // Realtime frames go through the same onset/interrupt detector. Keep
      // all pre-roll and send every sample once, with no split-word overlap.
      const end=this.silent>sampleRate*.96
      // Deliver short frames during live dictation without submitting a
      // partial command or reducing the correction window.
      if(end || this.size>=sampleRate*.08){
        const audio=new Int16Array(this.size)
        let at=0
        for(const part of this.parts){audio.set(part,at);at+=part.length}
        this.port.postMessage({type:end?'end':'chunk',audio},[audio.buffer])
        this.parts=[]
        this.size=0
        if(end)this.reset()
      }
    }else if(this.silent>sampleRate*.96){
      if(this.hot>=sampleRate*.040)this.emit(true)
      else {this.port.postMessage({type:'discard'});this.reset()}
    }else if(this.earlyClip && !this.sent && this.silent>sampleRate*.48){
      // Start transcription in the second half of a pause. The user may
      // continue or correct themselves until the original end boundary.
      this.emit(false)
    }else if(this.size>=sampleRate*18 || (this.size>sampleRate*3 && this.silent>sampleRate*.22)){
      this.emit(false)
    }
    return true
  }
}
registerProcessor('scout-capture',ScoutCapture)
