import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerminalSound } from '../public/nfc/demo/terminal-sound.js';

function fakeAudio({ reject = false } = {}) {
  const emitted = [];
  return {
    emitted, state: 'suspended', currentTime: 9, destination: {},
    async resume() { if (reject) throw Error('Blocked'); this.state = 'running'; },
    createOscillator() {
      const tone = {};
      tone.frequency = { setValueAtTime: v => { tone.hz = v; } };
      tone.connect = tone.disconnect = tone.stop = () => {};
      tone.start = start => emitted.push({ hz: tone.hz, start });
      return tone;
    },
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    },
  };
}

test('recognized and saved have distinct cues; nothing plays before unlock', async () => {
  const audio = fakeAudio(), sound = createTerminalSound(() => audio);
  assert.equal(sound.play('recognized'), false);
  assert.equal(await sound.unlock(), true);
  assert.equal(sound.play('recognized'), true);
  assert.deepEqual(audio.emitted.map(t => t.hz), [620]);
  assert.equal(sound.play('saved'), true);
  assert.deepEqual(audio.emitted.map(t => t.hz), [620, 660, 880]);
  assert.ok(audio.emitted[2].start > audio.emitted[1].start);
  assert.equal(sound.play('error'), true);
  assert.deepEqual(audio.emitted.map(t => t.hz), [620, 660, 880, 440, 290]);
  assert.ok(audio.emitted[4].start > audio.emitted[3].start);
  assert.equal(sound.play('unknown'), false);
});

test('missing audio and browser rejection are silent, non-blocking failures', async () => {
  for (const make of [() => null, () => fakeAudio({ reject: true }), () => { throw Error('No audio'); }]) {
    const sound = createTerminalSound(make);
    assert.equal(await sound.unlock(), false);
    assert.equal(sound.play('saved'), false);
  }
});
