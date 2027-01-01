const SOUND_KEY = 'achievers:booster-sound';

/** Le choix du joueur, retenu d'une ouverture à l'autre. */
export function savedSoundChoice() {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

interface Tone {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  to?: number;
  delay?: number;
}
interface Noise {
  to?: number;
  gain?: number;
  q?: number;
  attack?: number;
}
interface Hum {
  envelope: GainNode;
  filter: BiquadFilterNode;
  voices: OscillatorNode[];
}
const HUM = [55, 82.5, 110.6];

/**
 * Les sons de l'ouverture. Ils sont synthétisés : rien à charger, et rien ne joue avant un geste
 * du joueur. Seul le son propre au jeu d'une Mythique est un fichier.
 */
export function createBoosterSound() {
  let enabled = savedSoundChoice();
  let audio: AudioContext | undefined;
  let output: GainNode | undefined;
  let hum: Hum | null = null;
  let gameSound: HTMLAudioElement | undefined;

  function open() {
    if (!enabled) return null;
    try {
      if (!audio) {
        audio = new AudioContext();
        const compressor = audio.createDynamicsCompressor();
        output = audio.createGain();
        output.gain.value = 0.5;
        output.connect(compressor).connect(audio.destination);
      }
      if (audio.state === 'suspended') void audio.resume();
      return output ? { audio, output } : null;
    } catch {
      return null;
    }
  }

  /** L'enveloppe commune : une montée courte, puis une extinction. */
  function envelope(audio: AudioContext, at: number, gain: number, attack: number, end: number) {
    const node = audio.createGain();
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(gain, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + end);
    return node;
  }

  function tone(
    freq: number,
    duration: number,
    { type = 'sine', gain = 0.2, attack = 0.01, to, delay = 0 }: Tone = {},
  ) {
    const ready = open();
    if (!ready) return;
    const at = ready.audio.currentTime + delay;
    const voice = ready.audio.createOscillator();
    voice.type = type;
    voice.frequency.setValueAtTime(freq, at);
    if (to) voice.frequency.exponentialRampToValueAtTime(to, at + duration);
    voice.connect(envelope(ready.audio, at, gain, attack, duration)).connect(ready.output);
    voice.start(at);
    voice.stop(at + duration + 0.05);
  }

  function noise(
    freq: number,
    duration: number,
    { to = freq, gain = 0.3, q = 1, attack = 0.01 }: Noise = {},
  ) {
    const ready = open();
    if (!ready) return;
    const { audio, output } = ready;
    const at = audio.currentTime;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + duration);
    source
      .connect(filter)
      .connect(envelope(audio, at, gain, attack, duration))
      .connect(output);
    source.start(at);
  }

  const chord = (notes: number[], duration: number, gain: number) =>
    notes.forEach((freq, index) => {
      const delay = index * 0.05;
      tone(freq, duration, { type: 'triangle', gain, delay });
      tone(freq * 2.003, duration * 0.7, { gain: gain * 0.35, delay });
    });

  function silence() {
    if (!hum || !audio) return;
    const ending = hum;
    hum = null;
    ending.envelope.gain.setTargetAtTime(0, audio.currentTime, 0.05);
    setTimeout(() => ending.voices.forEach((voice) => voice.stop()), 400);
  }

  /** La nappe grave qui monte avec le logo, de 0 (0 %) à 3 (300 %). */
  function charge(level: number) {
    const ready = open();
    if (!ready) return;
    const { audio, output } = ready;
    if (!hum) {
      const envelope = audio.createGain();
      const filter = audio.createBiquadFilter();
      envelope.gain.value = 0;
      filter.type = 'lowpass';
      filter.connect(envelope).connect(output);
      const voices = HUM.map((freq) => {
        const voice = audio.createOscillator();
        voice.type = 'sawtooth';
        voice.frequency.value = freq;
        voice.connect(filter);
        voice.start();
        return voice;
      });
      hum = { envelope, filter, voices };
    }
    const at = audio.currentTime;
    hum.envelope.gain.setTargetAtTime(0.05 + level * 0.05, at, 0.08);
    hum.filter.frequency.setTargetAtTime(160 + level * 900, at, 0.08);
    hum.voices.forEach((voice, index) =>
      voice.frequency.setTargetAtTime(HUM[index]! * (1 + level * 0.5), at, 0.08),
    );
  }

  return {
    get enabled() {
      return enabled;
    },
    setEnabled(value: boolean) {
      enabled = value;
      if (!value) {
        silence();
        gameSound?.pause();
      }
      try {
        localStorage.setItem(SOUND_KEY, value ? 'on' : 'off');
      } catch {
        // Stockage refusé : le choix vaut pour cette ouverture.
      }
    },
    charge,
    silence,
    /** Un cran du logo qui se remplit. */
    tick: (step: number) => tone(420 + step * 9, 0.05, { type: 'square', gain: 0.025 }),
    /** 100, 200 ou 300 % atteints. */
    milestone(rank: number) {
      tone(70, 0.7, { gain: 0.6, to: 32 });
      noise(1800, 0.5, { to: 300, gain: 0.25 });
      chord(rank > 1 ? [392, 587, 784, 1175] : [330, 494, 659], 1, 0.07);
    },
    crash() {
      tone(90, 0.9, { gain: 0.7, to: 28 });
      noise(3200, 0.9, { to: 200, gain: 0.35, q: 0.6 });
    },
    whoosh: () => noise(500, 0.8, { to: 2600, gain: 0.14, q: 2, attack: 0.3 }),
    slit(index: number) {
      tone(180 + index * 40, 0.18, { type: 'triangle', gain: 0.16, to: 90 });
      noise(2400, 0.09, { gain: 0.14 });
    },
    unfold: () => noise(300, 0.35, { to: 3000, gain: 0.18, q: 1.4, attack: 0.12 }),
    /** La lumière prend la couleur d'une Vivante (1) ou d'une Mythique (2). */
    turn(rank: number) {
      chord(rank > 1 ? [587, 880, 1175, 1480] : [494, 659, 988], 1.3, 0.08);
      tone(90, 0.6, { gain: 0.4, to: 40 });
    },
    heartbeat() {
      tone(58, 0.22, { gain: 0.8, to: 36 });
      tone(50, 0.24, { gain: 0.6, to: 32, delay: 0.2 });
    },
    clue(index: number) {
      tone([147, 175, 220][index] ?? 220, 1.3, { type: 'triangle', gain: 0.16 });
      tone(44, 0.7, { gain: 0.4, to: 30 });
    },
    reveal(rank: number) {
      if (rank === 0) {
        noise(2600, 0.16, { gain: 0.2 });
        tone(110, 0.3, { gain: 0.35, to: 50 });
        chord([523, 784], 0.5, 0.06);
      } else if (rank === 1) {
        tone(80, 0.8, { gain: 0.6, to: 32 });
        noise(3000, 0.5, { to: 500, gain: 0.25 });
        chord([440, 554, 659, 880], 1.5, 0.08);
      } else {
        tone(70, 1.6, { gain: 0.8, to: 26 });
        noise(4200, 1.4, { to: 250, gain: 0.35, q: 0.5 });
        chord([294, 440, 587, 740, 880, 1175], 3.4, 0.09);
      }
    },
    /** Le son propre au jeu, pendant l'intro de sa carte. */
    playGame(url: string) {
      if (!enabled) return;
      gameSound = new Audio(url);
      gameSound.volume = 0.6;
      void gameSound.play().catch(() => {});
    },
    close() {
      hum = null;
      gameSound?.pause();
      void audio?.close();
      audio = undefined;
    },
  };
}
export type BoosterSound = ReturnType<typeof createBoosterSound>;
