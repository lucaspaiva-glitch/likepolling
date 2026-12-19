class PocketMic extends AudioWorkletProcessor {
  rate = sampleRate / 16000;
  phase = 0;
  sum = 0;
  count = 0;
  buffer = new Float32Array(2560);
  offset = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data !== 'finish') return;
      if (this.offset) this.port.postMessage(this.buffer, [this.buffer.buffer]);
      this.port.postMessage(null);
      this.finished = true;
    };
  }

  process(inputs) {
    if (this.finished) return false;
    for (const sample of inputs[0]?.[0] ?? []) {
      this.sum += sample;
      this.count++;
      this.phase++;
      if (this.phase >= this.rate) {
        this.phase -= this.rate;
        this.buffer[this.offset++] = this.sum / this.count;
        this.sum = this.count = 0;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(2560);
          this.offset = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pocket-mic', PocketMic);
