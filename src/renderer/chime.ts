// Settings › Sound's chime, made with Web Audio so no sound file ships: two soft sine notes, a fifth apart.

let audio: AudioContext | null = null;

/** Plays the chime once. Main sends it only for a new card, outside quiet hours, with Sound set to Chime. */
export function chime(): void {
  audio ??= new AudioContext();
  const start = audio.currentTime;
  for (const [i, hz] of [660, 990].entries()) {
    const at = start + i * 0.12;
    const tone = audio.createOscillator();
    const level = audio.createGain();
    tone.type = "sine";
    tone.frequency.value = hz;
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    tone.connect(level).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.5);
  }
}
