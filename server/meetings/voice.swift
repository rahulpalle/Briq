import AVFoundation

// Process one utterance at a time. Audio goes only to the parent process.
let speaker = AVSpeechSynthesizer()
let voice = AVSpeechSynthesisVoice(language: "en-US")
var queue = [String]()
var active = false
func next() {
    guard !active, !queue.isEmpty else { return }
    active = true
    let phrase = AVSpeechUtterance(string: queue.removeFirst())
    phrase.voice = voice
    var samples = Data()
    var finished = false
    speaker.write(phrase) { buffer in
        guard !finished, let pcm = buffer as? AVAudioPCMBuffer else { return }
        if pcm.frameLength > 0, let channel = pcm.floatChannelData?[0] {
            let converted = UnsafeBufferPointer(start: channel, count: Int(pcm.frameLength)).map {
                Int16(max(-1, min(1, $0)) * 32767).littleEndian
            }
            converted.withUnsafeBytes { samples.append(contentsOf: $0) }
            return
        }
        finished = true
        let line = "\(Int(pcm.format.sampleRate)) " + samples.base64EncodedString() + "\n"
        FileHandle.standardOutput.write(Data(line.utf8))
        DispatchQueue.main.async { active = false; next() }
    }
}
DispatchQueue.global().async {
    while let line = readLine() {
        DispatchQueue.main.async { queue.append(line); next() }
    }
    exit(0)
}
RunLoop.main.run()
