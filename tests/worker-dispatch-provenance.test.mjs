import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerClient, canFallbackFileRun } from '../src/worker-v1.mjs';

const hello = (ops = ['file.run']) => JSON.stringify({ type: 'hello', protocol: 1, worker: 'synthetic', ops });
const payload = Object.freeze({ operation: 'synthetic.write', inputs: [], options: {} });
const terminal = (id, result) => JSON.stringify({ type: 'result', id, result });

// Every transport below is an inert in-memory observer. No request launches a process or file job.
for (const failure of ['throw', 'false']) {
  test('an ambiguous '+failure+' after enqueue settles once and never allows fallback or replay', () => {
    for (const queued of [true, false]) {
      const frames = [], results = [];
      const c = new WorkerClient({ write(line) {
        const frame = JSON.parse(line); frames.push(frame);
        if (frame.type === 'request') {
          if (failure === 'throw') throw new Error('injected write failure after enqueue');
          return false;
        }
      } });
      if (!queued) { c.started(); c.receive(hello()); }
      const id = c.request('file.run', payload, { onResult: r => results.push(r) });
      if (queued) { c.started(); c.receive(hello()); }
      assert.equal(frames.filter(f => f.type === 'request').length, 1);
      assert.equal(results.length, 1);
      assert.equal(results[0].reason, 'service-stopped');
      assert.equal(canFallbackFileRun(results[0]), false);
      assert.equal(Object.hasOwn(results[0], 'notDispatched'), false);
      assert.equal(c.entries.has(id), false);
      c.receive(terminal(id, { ok: false, reason: 'unsupported', notDispatched: true }));
      c.stopped(5000); c.started(); c.receive(hello());
      assert.equal(results.length, 1);
      assert.equal(frames.filter(f => f.type === 'request').length, 1);
      assert.equal(c.busyCount, 0);
    }
  });
}

test('repeated started cannot erase attempted dispatch provenance', () => {
  const frames = [], results = [];
  const c = new WorkerClient({ write: line => frames.push(JSON.parse(line)) });
  c.started(); c.receive(hello());
  const id = c.request('file.run', payload, { onResult: r => results.push(r) });
  c.started(); c.receive(hello([])); // spurious lifecycle signal after the first attempted write
  assert.equal(results.some(canFallbackFileRun), false);
  assert.equal(frames.filter(f => f.type === 'request').length, 1);
  c.stopped(5000);
  assert.equal(results.length, 1);
  assert.equal(results[0].reason, 'service-stopped');
  assert.equal(c.cancel(id), false);
});

test('one hello callback can cancel a later queued request without sending the stale snapshot', () => {
  const frames = [], results = [];
  const c = new WorkerClient({ write: line => frames.push(JSON.parse(line)) });
  let later;
  c.request('pdf.text', {}, { onResult: () => c.cancel(later) });
  later = c.request('file.run', payload, { onResult: r => results.push(r) });
  c.started(); c.receive(hello());
  assert.equal(frames.filter(f => f.type === 'request').length, 0);
  assert.equal(results.length, 1);
  assert.equal(results[0].reason, 'cancelled');
  assert.equal(canFallbackFileRun(results[0]), false);
  assert.equal(c.busyCount, 0);
});

test('a reentrant stop while draining hello never sends remaining queued work on the old transport', () => {
  const frames = [], results = [];
  let interrupted = false;
  const c = new WorkerClient({ write(line) {
    const frame = JSON.parse(line); frames.push(frame);
    if (!interrupted && frame.type === 'request') {
      interrupted = true; c.stopped(5000);
      return false;
    }
  } });
  const first = c.request('file.run', payload, { onResult: r => results.push(['first', r]) });
  const second = c.request('file.run', payload, { onResult: r => results.push(['second', r]) });
  c.started(); c.receive(hello());
  assert.deepEqual(frames.map(f => f.id), [first]);
  assert.equal(results.length, 1);
  assert.equal(results[0][0], 'first'); assert.equal(results[0][1].reason, 'service-stopped');
  assert.equal(canFallbackFileRun(results[0][1]), false);
  assert.equal(c.busyCount, 1);
  c.started(); c.receive(hello());
  assert.deepEqual(frames.map(f => f.id), [first, second]);
  c.receive(terminal(second,{ ok:true, value:{ synthetic:true } }));
  assert.equal(results.length, 2);
});

test('a terminal callback reentrant within write is not settled again if write then throws', () => {
  const results = [];
  const c = new WorkerClient({ write(line) {
    const { id } = JSON.parse(line);
    c.receive(terminal(id, { ok:true, value:{ synthetic:true } }));
    throw new Error('injected late error');
  } });
  c.started(); c.receive(hello()); c.request('file.run', payload, { onResult: r => results.push(r) });
  assert.deepEqual(results,[{ok:true,value:{synthetic:true}}]);
  assert.equal(c.busyCount, 0);
});

test('the fallback marker must be an own property; worker responses cannot supply it', () => {
  const inherited = Object.create({notDispatched:true});
  inherited.ok = false; inherited.reason = 'unsupported';
  assert.equal(canFallbackFileRun(inherited), false);
  const c = new WorkerClient(), results = [];
  c.started(); c.receive(hello());
  const id = c.request('file.run',payload,{onResult:r=>results.push(r)});
  c.receive(terminal(id,{ok:false,reason:'unsupported',notDispatched:true}));
  assert.equal(canFallbackFileRun(results[0]),false);
  assert.equal(Object.hasOwn(results[0],'notDispatched'),false);
});

test('local pre-dispatch unavailable/unsupported still carry the existing marker on all offered v1 ops', () => {
  const c = new WorkerClient(), results=[];
  c.request('image.ocr', {}, {onResult:r=>results.push(r)});
  c.started();c.receive(hello([]));
  assert.deepEqual(results[0],{ok:false,reason:'unsupported',message:'image.ocr',notDispatched:true});
  const missing=new WorkerClient();
  missing.started();missing.helloTimedOut();
  missing.request('llm.chat',{}, {onResult:r=>results.push(r)});
  assert.deepEqual(results[1],{ok:false,reason:'unavailable',message:'unavailable',notDispatched:true});
});
