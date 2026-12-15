import captureURL from './voice-capture.js?url&no-inline';

let audioContext;

function audio() {
  audioContext ??= new AudioContext();
  return audioContext;
}

export function gulp() {
  try {
    const ctx = audio();
    void ctx.resume().catch(() => {});
    [0, 0.10].forEach((time, i) => {
      const now = ctx.currentTime + time;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i ? 240 : 490, now);
      osc.frequency.exponentialRampToValueAtTime(i ? 82 : 140, now + 0.11);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.25, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    });
  } catch {
    // The animation still acknowledges the drop.
  }
}

function meter(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.min(1, Math.sqrt(sum / samples.length) * 7);
}

export function voice(invoke, state, level) {
  let current;
  let prepared;
  const ready = () => prepared ??= invoke('prepare_voice').catch((error) => {
    prepared = undefined;
    throw error;
  });

  function stop() {
    const job = current;
    if (!job) return;
    current = undefined;
    job.cleanup?.();
    job.resolve?.('');
    level(0);
    state('idle');
  }

  function finishOrStop() {
    if (current?.finish) current.finish();
    else stop();
  }

  async function listen(onReady) {
    stop();
    const job = current = {};
    let stream;
    let start;
    let processor;
    let source;
    let timer;
    let closed = false;
    const ctx = audio();
    job.cleanup = () => {
      closed = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      processor?.disconnect();
      source?.disconnect();
      start?.then(() => invoke('stop_voice', { id: job.id })).catch(() => {});
    };
    state('starting');
    try {
      await ctx.resume();
      await ready();
      if (closed) return '';
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (closed) {
        stream.getTracks().forEach((track) => track.stop());
        return '';
      }
      job.id = Math.floor(Math.random() * 2 ** 32);
      start = invoke('start_voice', { id: job.id });
      await start;
      if (closed) return '';
      await ctx.audioWorklet.addModule(captureURL);
      if (closed) return '';
      processor = new AudioWorkletNode(ctx, 'pocket-mic');
      source = ctx.createMediaStreamSource(stream);
      source.connect(processor).connect(ctx.destination);
      state('listening');
      onReady();
      return await new Promise((resolve, reject) => {
        job.resolve = resolve;
        let queue = Promise.resolve();
        let outstanding = 0;
        timer = setTimeout(() => resolve(''), 15000);
        job.finish = () => {
          job.finish = () => {};
          stream.getTracks().forEach((track) => track.stop());
          processor.port.postMessage('finish');
        };
        processor.port.onmessage = ({ data }) => {
          if (closed) return;
          if (data !== null) level(meter(data));
          if (++outstanding > 20) {
            reject(new Error('Voice input fell behind.'));
            return;
          }
          queue = queue.then(async () => {
            if (closed) return;
            const result = await invoke('voice_samples', { id: job.id, samples: data === null ? [] : Array.from(data) });
            outstanding--;
            if (result !== null) resolve(result);
          }).catch(reject);
        };
      });
    } finally {
      if (current === job) stop();
    }
  }

  async function say(text) {
    stop();
    const job = current = {};
    const ctx = audio();
    let node;
    let frame;
    job.cleanup = () => {
      cancelAnimationFrame(frame);
      if (node) node.stop();
    };
    state('starting');
    try {
      await ctx.resume();
      await ready();
      if (current !== job) return;
      const pcm = new Float32Array(await invoke('speak_voice', { text }));
      if (current !== job || !pcm.length) return;
      const buffer = ctx.createBuffer(1, pcm.length, 24000);
      buffer.copyToChannel(pcm, 0);
      node = ctx.createBufferSource();
      node.buffer = buffer;
      const analyser = ctx.createAnalyser();
      node.connect(analyser).connect(ctx.destination);
      const values = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(values);
        level(meter(values));
        frame = requestAnimationFrame(tick);
      };
      state('speaking');
      await new Promise((resolve) => {
        job.resolve = resolve;
        node.onended = () => { node = undefined; resolve(); };
        node.start();
        tick();
      });
    } finally {
      if (current === job) stop();
    }
  }

  return { listen, say, stop, finishOrStop, get active() { return !!current; } };
}
