export type BoosterEffect =
  'tear' | 'deal' | 'flip' | 'swell' | 'vivante' | 'charge' | 'clue' | 'mythique';

/** Ce dont les sons dépendent au moment où ils jouent : leur rythme suit celui de la scène. */
export interface SoundTiming {
  reduced: boolean;
  autoReveal: boolean;
  /** Le nombre d'indices déjà donnés : chacun monte d'un ton. */
  teased: number;
  vivanteCharge: number;
  charge: number;
}

const SOUND_KEY = 'achievers:booster-sound';

/** Le choix du joueur, retenu d'une ouverture à l'autre. */
export function savedSoundChoice() {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Les sons de l'ouverture. Ils sont synthétisés : rien à charger, et rien ne joue avant un geste
 * du joueur. Seul le son propre au jeu d'une Mythique est un fichier.
 */
export function createBoosterSound(timing: () => SoundTiming) {
  let enabled = true;
  let audio: AudioContext | undefined;
  let output: GainNode | undefined;
  let gameSound: HTMLAudioElement | undefined;

  function tone(freq: number, at: number, duration: number, type: OscillatorType, gain: number) {
    if (!audio || !output) return;
    const osc = audio.createOscillator();
    const env = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(gain, at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(output);
    osc.start(at);
    osc.stop(at + duration + 0.05);
  }

  function rustle(at: number, duration: number, frequency: number, volume: number) {
    if (!audio || !output) return;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const envelope = audio.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.5, at + duration);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(volume, at + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(envelope).connect(output);
    source.start(at);
  }

  /** Une note qui glisse vers l'aigu en s'amplifiant, puis s'éteint. */
  function rise(type: OscillatorType, from: number, to: number, seconds: number, peak: number) {
    if (!audio || !output) return;
    const at = audio.currentTime;
    const end = at + seconds;
    const osc = audio.createOscillator();
    const env = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, end);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(peak, end);
    env.gain.exponentialRampToValueAtTime(0.0001, end + (type === 'triangle' ? 0.08 : 0.1));
    osc.connect(env).connect(output);
    osc.start(at);
    osc.stop(end + (type === 'triangle' ? 0.1 : 0.15));
  }

  function play(effect: BoosterEffect) {
    if (!enabled) return;
    try {
      audio ??= new AudioContext();
      if (!output) {
        output = audio.createGain();
        output.connect(audio.destination);
      }
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
    } catch {
      return;
    }
    const { reduced, autoReveal, teased, vivanteCharge, charge } = timing();
    const at = audio.currentTime;
    if (effect === 'tear') {
      const pitch = 0.92 + Math.random() * 0.16;
      rustle(at, 0.19, 1700 * pitch, 0.16);
      rustle(at + 0.09, 0.38, 3100 * pitch, 0.26);
      rustle(at + 0.37, 0.28, 2250 * pitch, 0.15);
    } else if (effect === 'deal') {
      rustle(at, 0.14, 1400 + Math.random() * 500, 0.16);
      tone(180 + Math.random() * 45, at + 0.045, 0.07, 'sine', 0.035);
    } else if (effect === 'flip') {
      const strike = at + (reduced ? 0 : autoReveal ? 0.16 : 0.3);
      tone(880, strike, 0.22, 'sine', 0.075);
      tone(2137, strike, 0.13, 'sine', 0.032);
      tone(3461, strike, 0.08, 'sine', 0.017);
    } else if (effect === 'clue') {
      // Chaque indice monte d'un ton : la tension grimpe avec eux.
      tone(392 * 2 ** (teased / 6), at, 0.5, 'sine', 0.07);
      tone(784 * 2 ** (teased / 6), at + 0.04, 0.35, 'triangle', 0.03);
    } else if (effect === 'swell') {
      // Une montée courte qui annonce la Vivante.
      rise('triangle', 220, 520, vivanteCharge / 1000, 0.05);
    } else if (effect === 'vivante') {
      const awake = at + (reduced ? 0 : autoReveal ? 0.13 : 0.22);
      [392, 587, 784, 988].forEach((freq, i) => tone(freq, awake + i * 0.19, 0.9, 'sine', 0.046));
    } else if (effect === 'charge') {
      rise('sawtooth', 110, 660, charge / 1000, 0.04);
    } else {
      [523, 659, 784, 1047, 1319, 1568].forEach((freq, i) =>
        tone(freq, at + i * 0.07, 1.8, 'triangle', 0.07),
      );
      tone(130, at, 1.6, 'sine', 0.12);
    }
  }

  function stopGameSound() {
    gameSound?.pause();
    gameSound = undefined;
  }

  /** Le son propre au jeu, s'il en a un ; sinon, ou s'il ne joue pas, la fanfare de la Mythique. */
  function playReveal(clipUrl: string | null) {
    if (!enabled) return;
    if (!clipUrl) {
      play('mythique');
      return;
    }
    const clip = new Audio(clipUrl);
    gameSound = clip;
    clip.volume = 0.65;
    clip.play().catch(() => {
      if (gameSound !== clip) return;
      stopGameSound();
      play('mythique');
    });
  }

  return {
    play,
    playReveal,
    stopGameSound,
    get enabled() {
      return enabled;
    },
    /** Coupe ou rétablit le son, et retient le choix si le navigateur le permet. */
    setEnabled(on: boolean, remember = true) {
      enabled = on;
      if (output) output.gain.value = Number(on);
      if (!on) stopGameSound();
      if (!remember) return;
      try {
        localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
      } catch {
        // Sans stockage, le choix vaut pour cette ouverture.
      }
    },
    close() {
      stopGameSound();
      void audio?.close();
    },
  };
}
