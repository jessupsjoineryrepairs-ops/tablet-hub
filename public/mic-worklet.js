// Collects the microphone into blocks for "Hey Nova" (see voice.js), on the browser's audio thread.
// Unlike the old ScriptProcessor, audio here keeps coming even while the page is busy (photos changing, cameras
// opening): blocks queue up and are handled a moment later instead of being lost, so a wake word isn't missed.
class HubMic extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = (options && options.processorOptions && options.processorOptions.size) || 2048;
    this.buf = new Float32Array(this.size);
    this.fill = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const n = Math.min(ch.length - i, this.size - this.fill);
        this.buf.set(ch.subarray(i, i + n), this.fill);
        this.fill += n; i += n;
        if (this.fill === this.size) {
          this.port.postMessage(this.buf, [this.buf.buffer]); // hand the block over without copying
          this.buf = new Float32Array(this.size);
          this.fill = 0;
        }
      }
    }
    return true; // keep running
  }
}
registerProcessor('hub-mic', HubMic);
