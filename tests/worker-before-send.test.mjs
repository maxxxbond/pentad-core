import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerClient, canFallbackFileRun } from '../src/worker-v1.mjs';

const hello = JSON.stringify({ type:'hello',protocol:1,worker:'synthetic',ops:['llm.chat','file.run'] });
const payload = Object.freeze({ provider:'synthetic',messages:[] });
const terminal = (id,result) => JSON.stringify({type:'result',id,result});
function make(write) {
  const frames=[],results=[],c=new WorkerClient({write:line=>{
    const frame=JSON.parse(line);frames.push(frame);if(write)return write(frame);
  }});
  return {c,frames,results,requests:()=>frames.filter(f=>f.type==='request'),
    request:(guard,op='llm.chat')=>c.request(op,payload,{beforeSend:guard,onResult:r=>results.push(r)})};
}
const ready=s=>{s.c.started();s.c.receive(hello);};
function denied(s,reason) {
  assert.equal(s.requests().length,0);
  assert.equal(s.results.length,1);
  assert.equal(s.results[0].ok,false);
  assert.equal(s.results[0].reason,reason);
  assert.equal(Object.hasOwn(s.results[0],'notDispatched'),false);
  assert.equal(canFallbackFileRun(s.results[0]),false);
  assert.equal(s.c.busyCount,0);
}

test('cold guard rechecks authorization after queueing and before hello dispatch',()=>{
  const s=make();let allowed=true,checks=0;
  s.request(()=>{checks++;return allowed?{ok:true}:{ok:false,reason:'denied'};});
  assert.equal(checks,0);assert.equal(s.c.needsStart,true);assert.equal(s.requests().length,0);
  allowed=false;ready(s);
  assert.equal(checks,1);denied(s,'denied');
});
for(const reason of ['safe-mode','preview','service-missing','conflict','cancelled','unavailable','unsupported']){
  test('policy denial '+reason+' is terminal and never grants file.run fallback',()=>{
    for(const warm of [false,true]){
      const s=make();let checks=0;if(warm)ready(s);
      s.request(()=>{checks++;return {ok:false,reason};},'file.run');
      if(!warm)ready(s);
      assert.equal(checks,1);denied(s,reason);
    }
  });
}
test('allowed warm and cold requests serialize exactly the original v1 payload, once',()=>{
  for(const warm of [false,true]){
    const s=make();let checks=0;if(warm)ready(s);
    const id=s.request(()=>{checks++;return {ok:true};});if(!warm)ready(s);
    assert.equal(checks,1);
    assert.deepEqual(s.requests(),[{type:'request',id,op:'llm.chat',payload,timeoutMs:600000}]);
    assert.equal(s.c.entries.get(id).beforeSend,null);
    s.c.receive(terminal(id,{ok:true,value:{synthetic:true}}));
    s.c.receive(terminal(id,{ok:true,value:{late:true}}));
    assert.deepEqual(s.results,[{ok:true,value:{synthetic:true}}]);assert.equal(s.c.busyCount,0);
  }
});
test('queued cancellation drops guard without evaluating or dispatching it',()=>{
  const s=make();let checks=0;
  const id=s.request(()=>{checks++;return {ok:true};});
  assert.equal(s.c.cancel(id),true);ready(s);
  assert.equal(checks,0);denied(s,'cancelled');
});
test('guard cancelling its own queued entry cannot dispatch or deliver a second result',()=>{
  const s=make();let checks=0,id;
  id=s.request(()=>{checks++;s.c.cancel(id);return {ok:true};});
  ready(s);assert.equal(checks,1);denied(s,'cancelled');
});
test('guard reentrant send of same entry is ignored; exactly one wire dispatch remains',()=>{
  const s=make();let id,checks=0;
  id=s.request(()=>{
    checks++;
    if(checks===1)s.c.send(id,s.c.entries.get(id));
    return {ok:true};
  });
  ready(s);
  assert.equal(checks,1);assert.equal(s.requests().length,1);assert.equal(s.requests()[0].id,id);
  s.c.receive(terminal(id,{ok:true,value:{}}));assert.equal(s.results.length,1);
});
test('malformed, throwing, nonfunction and thenable policies fail closed without leaking a marker or thrown message',async()=>{
  let invoked=false;
  const inherited=Object.create({ok:true});
  const decorated=Object.assign(Promise.resolve(),{ok:true});
  const invalid=[
    null,'not a function',()=>null,()=>undefined,()=>true,()=>[],()=>({ok:true,reason:'denied'}),
    ()=>({ok:false}),()=>({ok:false,reason:'unexpected-secret'}),
    ()=>({ok:false,reason:'unsupported',notDispatched:true}),()=>inherited,
    ()=>({ok:true,then(){invoked=true;}}),()=>Promise.resolve({ok:true}),
    ()=>Promise.reject(new Error('private-error')),()=>decorated,()=>{throw new Error('private-error');}
  ];
  for(const hook of invalid){
    const s=make();ready(s);s.request(hook,'file.run');
    denied(s,'denied');assert.equal(s.results[0].message,'request authorization check failed');
    assert.doesNotMatch(JSON.stringify(s.results),/private-error|unexpected-secret/);
  }
  await new Promise(resolve=>setImmediate(resolve));assert.equal(invoked,false);
});
test('invalid optional hook fails closed even when transport cannot start',()=>{
  const s=make();s.c.started();s.c.helloTimedOut();
  s.request('not a function','file.run');denied(s,'denied');
});
test('a guard retiring the process defers unsent work and rechecks on fresh hello',()=>{
  const s=make();let checks=0;
  s.request(()=>{
    checks++;
    if(checks===1){s.c.retire();return {ok:true};}
    return {ok:false,reason:'denied'};
  });
  ready(s);
  assert.equal(checks,1);assert.equal(s.requests().length,0);
  assert.equal(s.c.busyCount,1);assert.equal(s.results.length,0);
  assert.equal(s.frames[0].type,'shutdown');
  const stop=s.c.stopped(1000);assert.equal(stop.restart,true);
  ready(s);assert.equal(checks,2);denied(s,'denied');
});
test('a guard stopping/resetting the transport defers unsent work and rechecks on restart',()=>{
  const s=make();let checks=0;
  s.request(()=>{
    checks++;
    if(checks===1){s.c.stopped(1000);s.c.reset();return {ok:true};}
    return {ok:false,reason:'conflict'};
  });
  ready(s);assert.equal(s.requests().length,0);assert.equal(s.c.busyCount,1);
  ready(s);assert.equal(checks,2);denied(s,'conflict');
});
test('reentrant replacement already ready cannot use stale guard result or recursively dispatch',()=>{
  const s=make();let checks=0;
  s.request(()=>{
    checks++;
    if(checks===1){s.c.stopped(1000);s.c.started();s.c.receive(hello);}
    return {ok:true};
  });
  ready(s);assert.equal(checks,1);denied(s,'service-stopped');
});
test('healthy reset is not a new process generation; guard is still evaluated exactly once',()=>{
  const s=make();let checks=0;
  const id=s.request(()=>{checks++;s.c.reset();return {ok:true};});
  ready(s);assert.equal(checks,1);assert.equal(s.requests().length,1);
  s.c.receive(terminal(id,{ok:true,value:{}}));assert.equal(s.results.length,1);
});
test('an allowed guard cannot turn ambiguous transport failure into fallback or replay',()=>{
  for(const failure of ['throw','false']){
    const s=make(()=>{if(failure==='throw')throw new Error('synthetic');return false;});let checks=0;
    const id=s.request(()=>{checks++;return {ok:true};},'file.run');ready(s);
    assert.equal(checks,1);assert.equal(s.requests().length,1);
    assert.equal(s.results.length,1);assert.equal(s.results[0].reason,'service-stopped');
    assert.equal(canFallbackFileRun(s.results[0]),false);
    s.c.receive(terminal(id,{ok:false,reason:'unsupported',notDispatched:true}));
    s.c.stopped(1000);ready(s);assert.equal(s.requests().length,1);assert.equal(s.results.length,1);
  }
});
test('absent hook retains ordinary v1 lazy startup and all-op preflight marker semantics',()=>{
  const s=make();s.c.started();s.c.helloTimedOut();
  s.request(undefined);assert.equal(s.results[0].notDispatched,true);
  const t=make(),id=t.request(undefined);ready(t);assert.equal(t.requests().length,1);
  t.c.receive(terminal(id,{ok:true,value:{}}));assert.equal(t.results[0].ok,true);
});
test('a guard making transport unavailable mid-check cannot mint a pre-dispatch fallback marker',()=>{
  const s=make();let checks=0;
  s.request(()=>{checks++;s.c.makeUnavailable();return {ok:false,reason:'denied'};},'file.run');
  ready(s);assert.equal(checks,1);denied(s,'unavailable');
});
test('reentrant hello with missing op cannot preflight-mark a guard still evaluating',()=>{
  const s=make();let checks=0;
  s.request(()=>{
    checks++;s.c.stopped(1000);s.c.started();
    s.c.receive(JSON.stringify({type:'hello',protocol:1,worker:'replacement',ops:[]}));
    return {ok:false,reason:'denied'};
  },'file.run');
  ready(s);assert.equal(checks,1);denied(s,'denied');
});
test('guard result must be plain own data, never an accessor that changes a decision',()=>{
  const s=make();let getterCalled=false;
  s.request(()=>Object.defineProperty({},'ok',{enumerable:true,get(){getterCalled=true;return true;}}));
  ready(s);denied(s,'denied');assert.equal(getterCalled,false);
});
