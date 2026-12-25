import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WorkerClient} from '../src/worker-v1.mjs';
const frames=JSON.parse(readFileSync(new URL('./fixtures/session.json',import.meta.url)));
test('reference v1 session: one effect, one cancel, one completion',()=>{
  const out=[],progress=[],settled=[];
  const c=new WorkerClient({write:line=>out.push(JSON.parse(line))});
  const id=c.request('file.run',frames[1].payload,{onProgress:x=>progress.push(x),onResult:x=>settled.push(x)});
  c.started();c.receive(JSON.stringify(frames[0]));
  assert.deepEqual(out,[frames[1]]);c.receive(JSON.stringify(frames[2]));
  assert.deepEqual(progress,[frames[2].data]);assert.ok(c.cancel(id));
  assert.deepEqual(out,[frames[1],frames[3]]);
  for (let i=0;i<2;i++) c.receive(JSON.stringify(frames[4]));
  assert.equal(c.busyCount,0);assert.deepEqual(settled,[frames[4].result]);
});
