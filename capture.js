class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.history = new Float32Array(64)
    this.filters = Array.from({length:128}, (_, phase) => {
      const cutoff = 0.915 * Math.min(1, 16000 / sampleRate)
      const taps = Array.from({length:64}, (_, index) => {
        const position = index - 32 + phase / 128
        const angle = Math.PI * position
        return (position ? Math.sin(cutoff * angle) / angle : cutoff) * (0.5 + 0.5 * Math.cos(angle / 32))
      })
      const sum = taps.reduce((total, value) => total + value, 0)
      return Float32Array.from(taps, value => value / sum)
    })
    this.port.onmessage = ({data}) => {
      this.turn = data.turn
      this.raw = data.raw
      this.history.fill(0)
      this.phase = this.head = this.offset = 0
      this.output = new Float32Array(this.raw ? Math.round(sampleRate / 25) : 640)
    }
  }
  emit(value) {
    this.output[this.offset++] = value
    if (this.offset === this.output.length) {
      const length = this.offset
      this.port.postMessage({turn:this.turn, pcm:this.output}, [this.output.buffer])
      this.output = new Float32Array(length)
      this.offset = 0
    }
  }
  process(inputs) {
    const channels = inputs[0]
    if (!this.turn || !channels.length) return true
    for (let index = 0; index < channels[0].length; index++) {
      let mono = 0
      for (const channel of channels) mono += channel[index] / channels.length
      if (this.raw) { this.emit(mono); continue }
      this.head = (this.head - 1) & 63
      this.history[this.head] = mono
      while (this.phase < 16000) {
        const filter = this.filters[Math.floor(this.phase * 128 / 16000)]
        let sample = 0
        for (let tap = 0; tap < 64; tap++) sample += filter[tap] * this.history[(this.head + tap) & 63]
        this.emit(sample)
        this.phase += sampleRate
      }
      this.phase -= 16000
    }
    return true
  }
}
registerProcessor('capture', Capture)
