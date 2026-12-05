// NEM-027 C/D-4 — sample-accurate capture of the media element's decoded output (AudioWorklet).
// Every block carries the context frame index of its first sample (currentFrame), so gaps are detectable and
// capture timing does not depend on main-thread callback jitter.
class Cap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false; this.buf = new Float32Array(8192); this.n = 0; this.f0 = 0;
    this.port.onmessage = (e) => {
      if (e.data === 'start') { this.n = 0; this.on = true; }
      else if (e.data === 'stop') { this.flush(); this.on = false; this.port.postMessage({ stopped: true }); }
    };
  }
  flush() { if (this.n) { this.port.postMessage({ f0: this.f0, d: this.buf.slice(0, this.n) }); this.n = 0; } }
  process(inputs) {
    if (this.on) {
      const ch = inputs[0] && inputs[0][0];
      const x = ch && ch.length ? ch : new Float32Array(128);
      if (this.n && this.f0 + this.n !== currentFrame) this.flush();            // discontinuity: new block
      if (this.n === 0) this.f0 = currentFrame;
      if (this.n + x.length > this.buf.length) { this.flush(); this.f0 = currentFrame; }
      this.buf.set(x, this.n); this.n += x.length;
      if (this.n >= 4096) this.flush();
    }
    return true;
  }
}
registerProcessor('nem027-cap', Cap);
