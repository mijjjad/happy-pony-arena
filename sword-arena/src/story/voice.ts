/** A single voice channel: no overlapping dialogue, and skip always stops it. */
export class StoryVoice {
  private audio: HTMLAudioElement | null = null;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private samples: Uint8Array<ArrayBuffer> | null = null;
  private isBrother = false;
  private serial = 0;

  /** Must be called directly from the Start button gesture. */
  unlock(): void {
    try {
      this.context ??= new AudioContext();
      void this.context.resume().catch(() => {});
    } catch { /* Playback can still use the HTML audio element. */ }
  }

  play(url: string, brother: boolean): void {
    this.stop();
    const serial = this.serial;
    const element = new Audio(url);
    element.preload = 'auto';
    this.audio = element;
    this.isBrother = brother;
    if (this.context) {
      try {
        this.source = this.context.createMediaElementSource(element);
        const analyser = this.context.createAnalyser();
        analyser.fftSize = 256;
        this.source.connect(analyser);
        analyser.connect(this.context.destination);
        this.analyser = analyser;
        this.samples = new Uint8Array(analyser.fftSize);
      } catch { this.analyser = null; this.samples = null; }
    }
    void element.play().catch(() => {
      if (serial === this.serial) this.stop();
    });
  }

  /** Amplitude, not phoneme lip sync; null indicates no usable audio. */
  mouthLevel(): number | null {
    if (!this.isBrother || !this.audio || this.audio.paused || this.audio.ended || !this.analyser || !this.samples || this.context?.state !== 'running') return null;
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const value of this.samples) sum += ((value - 128) / 128) ** 2;
    return Math.min(1, Math.max(0, (Math.sqrt(sum / this.samples.length) - 0.012) * 8));
  }

  stop(): void {
    this.serial++;
    if (this.audio) { this.audio.pause(); this.audio.src = ''; this.audio = null; }
    this.source?.disconnect();
    this.source = null;
    this.analyser?.disconnect();
    this.analyser = null;
    this.samples = null;
    this.isBrother = false;
  }
}
