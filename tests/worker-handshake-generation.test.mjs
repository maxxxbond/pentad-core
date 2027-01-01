import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerClient, canFallbackFileRun } from '../src/worker-v1.mjs';

const hello=(ops=['file.run'], protocol=1)=>JSON.stringify({type:'hello',protocol,worker:'synthetic',ops});
const terminal=(id)=>JSON.stringify({type:'result',id,result:{ok:true,value:{synthetic:true}}});
function setup(){
  const frames=[],c=new WorkerClient({write:line=>frames.push(JSON.parse(line))});
  const ready=()=>{c.started();c.receive(hello());};
  const requests=()=>frames.filter(frame=>frame.type==='request').map(frame=>frame.id);
  ready();return {c,ready,requests};
}
for(const guarded of [false,true]){
  test('stale hello during restart backoff never dispatches '+(guarded?'guarded':'unguarded')+' queued request',()=>{
    const s=setup(),results=[];let second,checks=0;
    const first=s.c.request('file.run',{}, {onResult:r=>{
      results.push(r);
      second=s.c.request('file.run',{}, {
        beforeSend:guarded?()=>{checks++;return {ok:true};}:undefined,
        onResult:r=>results.push(r)
      });
    }});
    const d=s.c.stopped(5000);
    assert.deepEqual(d,{restart:true,delayMs:1000,state:'starting'});
    assert.deepEqual(s.requests(),[first]);
    assert.deepEqual(s.c.receive(hello()),{kill:false}); // old pipe's delayed frame, no started
    assert.deepEqual(s.requests(),[first]);assert.equal(checks,0);
    assert.equal(s.c.state,'starting');assert.equal(s.c.entries.get(second).sent,false);
    s.ready();
    assert.deepEqual(s.requests(),[first,second]);assert.equal(checks,guarded?1:0);
    s.c.receive(terminal(second));assert.equal(results.length,2);
    assert.equal(results[0].reason,'service-stopped');assert.equal(results[1].ok,true);
  });
}
test('stale incompatible or unsupported hello during backoff cannot settle queued work or grant fallback',()=>{
  const s=setup(),results=[];
  const first=s.c.request('file.run',{}, {onResult:()=>{}});
  s.c.started(); // keep first sent; a later request queues behind a current handshake
  const second=s.c.request('file.run',{}, {onResult:r=>results.push(r)});
  const d=s.c.stopped(5000);assert.equal(d.restart,true);
  assert.deepEqual(s.c.receive(hello([],2)),{kill:false});
  assert.deepEqual(s.c.receive(hello([])),{kill:false});
  assert.equal(s.c.state,'starting');assert.deepEqual(results,[]);
  assert.equal(s.c.entries.get(second).sent,false);
  s.ready();assert.deepEqual(s.requests(),[first,second]);
  s.c.receive(terminal(second));assert.equal(results.length,1);assert.equal(results[0].ok,true);
});
test('stale hello timeout during backoff cannot fail outstanding work or kill an unstarted process',()=>{
  const s=setup(),results=[];
  s.c.request('file.run',{}, {onResult:()=>{}});
  s.c.started();s.c.request('file.run',{}, {onResult:r=>results.push(r)});
  const d=s.c.stopped(5000);assert.equal(d.restart,true);
  const stale=s.c.helloTimedOut();assert.equal(stale.kill,undefined);
  assert.equal(stale.state,'starting');assert.equal(results.length,0);
  // An actual replacement starts; its own real timeout remains a legitimate preflight refusal.
  s.c.started();const current=s.c.helloTimedOut();assert.equal(current.kill,true);
  assert.equal(results.length,1);assert.equal(results[0].reason,'unavailable');
  assert.equal(canFallbackFileRun(results[0]),true);
});
test('replacement started from a lost callback retains its actual handshake after outer stop returns',()=>{
  const s=setup(),results=[];let second;
  const first=s.c.request('file.run',{}, {onResult:()=>{
    second=s.c.request('file.run',{}, {onResult:r=>results.push(r)});
    s.c.started(); // explicit replacement, but actual hello has not arrived yet
  }});
  const d=s.c.stopped(5000);
  assert.deepEqual(d,{restart:false,delayMs:0,state:'starting'});
  assert.deepEqual(s.requests(),[first]);
  s.c.receive(hello());assert.deepEqual(s.requests(),[first,second]);
  s.c.receive(terminal(second));assert.equal(results.length,1);assert.equal(results[0].ok,true);
});
test('nested replacement stop consumes its handshake; backoff rejects its delayed hello',()=>{
  const s=setup(),results=[];let second,nested,duplicate;
  const first=s.c.request('file.run',{}, {onResult:()=>{
    second=s.c.request('file.run',{}, {onResult:r=>results.push(r)});
    s.c.started(); // replacement starts but dies before hello
    nested=s.c.stopped(6000);
    duplicate=s.c.stopped(6000); // no third actual started event
  }});
  const d=s.c.stopped(5000);
  assert.equal(nested.restart,true);assert.equal(nested.state,'starting');assert.equal(d.restart,false);
  assert.equal(duplicate.restart,false);assert.equal(s.c.crashes.length,2);
  assert.deepEqual(s.requests(),[first]);
  assert.deepEqual(s.c.receive(hello()),{kill:false});
  assert.deepEqual(s.requests(),[first]);assert.equal(s.c.entries.get(second).sent,false);
  s.ready();assert.deepEqual(s.requests(),[first,second]);
  s.c.receive(terminal(second));assert.equal(results.length,1);assert.equal(results[0].ok,true);
});
test('retirement during a truly started handshake still holds jobs for the next process',()=>{
  const s=setup(),results=[];
  s.c.stopped(5000);s.c.started();
  const id=s.c.request('file.run',{}, {onResult:r=>results.push(r)});
  s.c.retire();
  s.c.receive(hello());assert.equal(s.c.state,'ready');assert.deepEqual(s.requests(),[]);
  const d=s.c.stopped(6000);assert.equal(d.restart,true);
  s.ready();assert.deepEqual(s.requests(),[id]);
  s.c.receive(terminal(id));assert.equal(results.length,1);assert.equal(results[0].ok,true);
});
