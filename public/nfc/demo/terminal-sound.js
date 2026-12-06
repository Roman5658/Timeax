// Short cues for the NFC terminal. Audio never controls attendance state.
export function createTerminalSound(makeContext = () => {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  return Audio ? new Audio() : null;
}) {
  let context;
  const patterns = {
    recognized: [[620, 0, 0.155, 0.17]],
    saved: [[660, 0, 0.105], [880, 0.11, 0.13]],
    error: [[440, 0, 0.115], [290, 0.105, 0.19]],
  };

  function unlock() {
    try {
      context ??= makeContext();
      if (context?.state === 'suspended' || context?.state === 'interrupted') {
        return Promise.resolve(context.resume()).then(() => context.state === 'running', () => false);
      }
      return Promise.resolve(context?.state === 'running');
    } catch {
      return Promise.resolve(false);
    }
  }

  function play(name) {
    if (context?.state !== 'running' || !Object.hasOwn(patterns, name)) return false;
    try {
      const now = context.currentTime + 0.012;
      for (const [frequency, offset, length, peak = 0.11] of patterns[name]) {
        const start = now + offset, end = start + length;
        const tone = context.createOscillator(), gain = context.createGain();
        tone.type = 'sine';
        tone.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, end);
        tone.connect(gain); gain.connect(context.destination);
        tone.onended = () => { tone.disconnect(); gain.disconnect(); };
        tone.start(start); tone.stop(end);
      }
      return true;
    } catch {
      return false;
    }
  }
  return { unlock, play };
}
