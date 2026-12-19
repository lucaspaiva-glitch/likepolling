import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('tap stops the microphone and finalizes queued audio into a question', async () => {
  let port;
  let stopped = false;
  const calls = [];
  const source = readFileSync(new URL('./voice.js', import.meta.url), 'utf8')
    .replace(/^import .+;\r?\n/gm, '').replaceAll('export ', '');
  const voice = runInNewContext(`${source}\nvoice`, {
    AudioContext: class {
      resume() {}
      audioWorklet = { addModule() {} };
      createMediaStreamSource() { return { connect: (node) => node, disconnect() {} }; }
    },
    AudioWorkletNode: class {
      constructor() {
        port = this.port = { postMessage: (message) => {
          assert.equal(message, 'finish');
          port.onmessage({ data: new Float32Array(2560) });
          port.onmessage({ data: null });
        } };
      }
      connect() {}
      disconnect() {}
    },
    navigator: { mediaDevices: { async getUserMedia() {
      return { getTracks: () => [{ stop: () => { stopped = true; } }] };
    } } },
    captureURL: '', setTimeout, clearTimeout,
  });
  const speech = voice(async (command, args) => {
    if (command === 'voice_samples') {
      calls.push(args.samples.length);
      return args.samples.length ? null : 'What grows here?';
    }
  }, () => {}, () => {});
  let ready;
  const listening = new Promise((resolve) => { ready = resolve; });
  const transcript = speech.listen(ready);
  await listening;
  port.onmessage({ data: new Float32Array(2560) });
  speech.finishOrStop();
  assert.equal(stopped, true);
  assert.equal(await transcript, 'What grows here?');
  assert.deepEqual(calls, [2560, 2560, 0]);
});
