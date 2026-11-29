/**
 * Generative ambient score. The narration is pre-processed with ffmpeg
 * (scripts/narrate.ts) and plays through a plain <audio> element, which stays
 * glitch-free on phones. Construct only inside a user gesture so the
 * AudioContext is allowed to start, especially on iOS.
 */

const MUSIC_LEVEL = 0.6;
const DUCKED = 0.35;
const CHORD_SECONDS = 9;

/** D major, slow and open: Dmaj9 → Bm9 → Gmaj9(#11) → Asus2. MIDI note numbers. */
const CHORDS = [
  [50, 57, 61, 64, 66],
  [47, 54, 57, 61, 62],
  [43, 50, 54, 57, 61],
  [45, 52, 59, 61, 64],
];
const CHIMES = [74, 76, 78, 81, 83, 86];

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

function impulse(ctx: BaseAudioContext, seconds: number, decay: number, tone: number, channels: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(channels, length, ctx.sampleRate);
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      last += ((Math.random() * 2 - 1) - last) * tone;
      data[i] = last * (1 - i / length) ** decay;
    }
  }
  return buffer;
}

function brownNoise(ctx: BaseAudioContext, seconds: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    data[i] = last * 3.5;
  }
  return buffer;
}

type Music = {
  bus: GainNode;
  pad: BiquadFilterNode;
  reverbSend: GainNode;
};

export class SoundEngine {
  readonly ctx: AudioContext;
  private master: GainNode;
  private musicOut: GainNode;
  private duckGain: GainNode;
  private music: Music | null = null;
  private chordTimer = 0;
  private chimeTimer = 0;
  private chordIndex = 0;
  private playingMusic = false;
  private mood = 0;

  constructor() {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";

    this.ctx = new AudioContext({ latencyHint: "playback" });

    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(this.ctx.destination);

    this.master = this.gain(1, limiter);
    this.musicOut = this.gain(0, this.master);
    this.duckGain = this.gain(1, this.musicOut);
  }

  resume() {
    return this.ctx.resume();
  }

  suspend() {
    return this.ctx.suspend();
  }

  /** Lowers the music while the narrator speaks. */
  duck(on: boolean) {
    const t = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(t);
    this.duckGain.gain.setTargetAtTime(on ? DUCKED : 1, t, on ? 0.15 : 0.9);
  }

  // ───────────── Music ─────────────

  startMusic() {
    if (this.playingMusic) return;
    this.playingMusic = true;
    this.ensureMusic();
    this.fade(this.musicOut.gain, MUSIC_LEVEL, 1.2);
    this.nextChord();
    this.chimeTimer = window.setTimeout(this.chime, 2500);
  }

  stopMusic() {
    if (!this.playingMusic) return;
    this.playingMusic = false;
    clearTimeout(this.chordTimer);
    clearTimeout(this.chimeTimer);
    this.fade(this.musicOut.gain, 0, 0.5);
  }

  /** 0 = golden hour, 1 = night. Darkens the pad and brings out more chimes. */
  setMood(t: number) {
    this.mood = t;
    if (this.music) this.music.pad.frequency.setTargetAtTime(1100 - t * 600, this.ctx.currentTime, 2);
  }

  private ensureMusic() {
    if (this.music) return this.music;
    const { ctx } = this;

    const bus = this.gain(1, this.duckGain);

    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 3, 2.4, 0.25, 1);
    const reverbSend = this.gain(1, reverb);
    reverb.connect(this.gain(0.6, bus));

    const pad = this.filter("lowpass", 1100 - this.mood * 600, 0, 0.5);
    pad.connect(bus);
    pad.connect(this.gain(0.5, reverbSend));
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    lfo.connect(this.gain(220, pad.frequency));
    lfo.start();

    const sea = ctx.createBufferSource();
    sea.buffer = brownNoise(ctx, 6);
    sea.loop = true;
    const swell = this.gain(0.5);
    const swellLfo = ctx.createOscillator();
    swellLfo.frequency.value = 0.075;
    swellLfo.connect(this.gain(0.45, swell.gain));
    sea.connect(this.filter("lowpass", 420, 0, 0.6)).connect(swell).connect(this.gain(0.07, bus));
    sea.start();
    swellLfo.start();

    this.music = { bus, pad, reverbSend };
    return this.music;
  }

  private nextChord = () => {
    if (!this.playingMusic || !this.music) return;
    const notes = CHORDS[this.chordIndex++ % CHORDS.length];
    const at = this.ctx.currentTime + 0.05;
    const end = at + CHORD_SECONDS;
    const release = 5;

    const voices: [OscillatorType, number, number][] = [
      ["sawtooth", -6, 0.28],
      ["triangle", 6, 0.4],
    ];
    const tones = [...notes.map((n) => [n, voices] as const), [notes[0] - 12, [["sine", 0, 0.6]]] as const];

    for (const [note, layers] of tones) {
      const env = this.gain(0, this.music.pad);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(0.06, at + 3.5);
      env.gain.setValueAtTime(0.06, end);
      env.gain.linearRampToValueAtTime(0, end + release);
      for (const [type, detune, level] of layers) {
        const osc = this.ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = midiHz(note);
        osc.detune.value = detune;
        osc.connect(this.gain(level, env));
        osc.start(at);
        osc.stop(end + release + 0.1);
      }
    }
    this.chordTimer = window.setTimeout(this.nextChord, CHORD_SECONDS * 1000);
  };

  private chime = () => {
    if (!this.playingMusic || !this.music) return;
    const at = this.ctx.currentTime + 0.02;
    const osc = this.ctx.createOscillator();
    osc.frequency.value = midiHz(CHIMES[Math.floor(Math.random() * CHIMES.length)]);
    const env = this.gain(0);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.03, at + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 3.5);
    osc.connect(env);
    env.connect(this.gain(0.35, this.music.bus));
    env.connect(this.music.reverbSend);
    osc.start(at);
    osc.stop(at + 3.6);

    const wait = (6 - this.mood * 3.5) * (0.6 + Math.random() * 0.8);
    this.chimeTimer = window.setTimeout(this.chime, wait * 1000);
  };

  // ───────────── Helpers ─────────────

  private gain(value: number, to?: AudioNode | AudioParam) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (to instanceof AudioNode) g.connect(to);
    else if (to) g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, frequency: number, gain = 0, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.gain.value = gain;
    f.Q.value = q;
    return f;
  }

  private fade(param: AudioParam, to: number, timeConstant: number) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.setTargetAtTime(to, t, timeConstant);
  }
}
