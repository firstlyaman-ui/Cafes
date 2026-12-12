/**
 * Short chimes made with the Web Audio API (no sound files), merged in from
 * the CafeQR AI Studio app. Web only; does nothing on native or if the
 * browser blocks audio before the first tap.
 */
import { Platform } from "react-native";

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function tone(c: AudioContext, freq: number, start: number, dur: number, vol = 0.16, type: OscillatorType = "sine") {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(vol, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(start);
  osc.stop(start + dur);
}

/** Rising three-note chime: a new order arrived. */
export function playNewOrder() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;
  tone(c, 523.25, t, 0.2);
  tone(c, 659.25, t + 0.14, 0.2);
  tone(c, 783.99, t + 0.28, 0.3, 0.16, "triangle");
}

/** Bright double chime: cash taken. */
export function playCashTaken() {
  const c = getCtx();
  if (!c) return;
  const t = c.currentTime;
  tone(c, 587.33, t, 0.18);
  tone(c, 880, t + 0.12, 0.28);
}

/** Call from any tap so later chimes are allowed by the browser. */
export function unlockSound() {
  getCtx();
}
