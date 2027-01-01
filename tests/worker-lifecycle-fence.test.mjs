import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerClient, canFallbackFileRun } from '../src/worker-v1.mjs';

const hello=JSON.stringify({type:'hello',protocol:1,worker:'synthetic',ops:['file.run']});
const result=(id,value)=>JSON.stringify({type:'result',id,result:value});
const progress=id=>JSON.stringify({type:'progress',id,data:{synthetic:true}});
const partial=id=>JSON.stringify({type:'partial',id,chunk:{synthetic:true}});
const success={ok:true,value:{synthetic:true}};
function setup(){
  const frames=[],c=new WorkerClient({write:line=>frames.push(JSON.parse(line))});
  const requests=()=>frames.filter(frame=>frame.type==='request').map(frame=>frame.id);
  const ready=()=>{c.started();c.receive(hello);};
  ready();
  return {c,frames,requests,ready};
}

for(const guarded of [false,true])for(const intentional of [false,true]){
  test('stopped callback queues new '+(guarded?'guarded':'unguarded')+' work; '+(intentional?'intentional':'unexpected')+' stop',()=>{
    const s=setup(),results=[];let checks=0,second,callbackNeedsStart;
    const first=s.c.request('file.run',{}, {onResult:r=>{
      results.push(['first',r]);
      second=s.c.request('file.run',{},{
        beforeSend:guarded?()=>{checks++;return {ok:true};}:undefined,
        onResult:r=>results.push(['second',r])
      });
      // Worker.qml checks this synchronously after request(): it must not start a child while
      // the outer stop transaction is still deciding the normal restart/backoff.
      callbackNeedsStart=s.c.needsStart;
    }});
    if(intentional)s.c.retire();
    const d=s.c.stopped(5000);
    assert.deepEqual(s.requests(),[first]);
    assert.equal(callbackNeedsStart,false);assert.equal(checks,0);
    assert.equal(results.length,1);assert.equal(results[0][1].reason,'service-stopped');
    assert.equal(canFallbackFileRun(results[0][1]),false);
    assert.equal(s.c.entries.get(second).sent,false);
    assert.deepEqual(d,{restart:true,delayMs:intentional?0:1000,state:intentional?'idle':'starting'});
    s.ready();assert.deepEqual(s.requests(),[first,second]);assert.equal(checks,guarded?1:0);
    s.c.receive(result(second,success));
    assert.deepEqual(results,[['first',{ok:false,reason:'service-stopped',message:'worker stopped'}],['second',success]]);
  });
}

test('unsent queued id cannot receive progress, partial or terminal while the old ready worker retires',()=>{
  const s=setup(),events=[];
  s.c.retire();
  const id=s.c.request('file.run',{}, {onProgress:p=>events.push(p),onPartial:p=>events.push(p),onResult:r=>events.push(r)});
  assert.equal(s.c.entries.get(id).sent,false);
  s.c.receive(progress(id));s.c.receive(partial(id));s.c.receive(result(id,success));
  assert.deepEqual(events,[]);assert.equal(s.c.entries.has(id),true);
  assert.equal(s.c.stopped(1000).restart,true);s.ready();assert.deepEqual(s.requests(),[id]);
  s.c.receive(progress(id));s.c.receive(partial(id));s.c.receive(result(id,success));
  assert.deepEqual(events,[{synthetic:true},{synthetic:true},success]);
});

test('wire frames cannot settle an entry while its beforeSend guard is checking',()=>{
  const s=setup(),events=[];
  const id=s.c.nextId;
  s.c.request('file.run',{}, {
    beforeSend:()=>{
      s.c.receive(progress(id));s.c.receive(partial(id));s.c.receive(result(id,success));
      return {ok:true};
    },
    onProgress:p=>events.push(p),onPartial:p=>events.push(p),onResult:r=>events.push(r)
  });
  assert.deepEqual(events,[]);assert.deepEqual(s.requests(),[id]);
  s.c.receive(result(id,success));assert.deepEqual(events,[success]);
});

test('stale hello during stopped callback cannot dispatch until a replacement starts',()=>{
  const s=setup();let second,canStart;
  const first=s.c.request('file.run',{}, {onResult:()=>{
    second=s.c.request('file.run',{},{});
    canStart=s.c.needsStart;
    s.c.receive(hello); // same stopped transport, no replacement started signal
  }});
  const d=s.c.stopped(5000);
  assert.equal(canStart,false);assert.deepEqual(s.requests(),[first]);assert.equal(d.restart,true);
  s.ready();assert.deepEqual(s.requests(),[first,second]);
});

test('explicit replacement lifecycle from a lost callback is retained, no duplicate restart',()=>{
  const s=setup(),received=[];let second;
  const first=s.c.request('file.run',{}, {onResult:()=>{
    second=s.c.request('file.run',{}, {onResult:r=>received.push(r)});
    s.ready(); // explicit replacement generation, not merely a late frame
  }});
  const d=s.c.stopped(5000);
  assert.deepEqual(s.requests(),[first,second]);
  assert.deepEqual(d,{restart:false,delayMs:0,state:'ready'});
  s.c.receive(result(second,success));assert.deepEqual(received,[success]);
});

test('a duplicate stopped call during the same fence cannot steal restart decision',()=>{
  const s=setup();let second,nested;
  const first=s.c.request('file.run',{}, {onResult:()=>{
    second=s.c.request('file.run',{},{});
    nested=s.c.stopped(5000); // no new started generation
  }});
  const d=s.c.stopped(5000);
  assert.deepEqual(s.requests(),[first]);assert.equal(nested.restart,false);
  assert.equal(s.c.crashes.length,1);assert.equal(d.restart,true);
  s.ready();assert.deepEqual(s.requests(),[first,second]);
});

test('crash-loop fence refuses new queued work rather than stale dispatching it',()=>{
  const s=setup(),results=[];s.c.crashes=[1000,2000,3000,4000];
  const first=s.c.request('file.run',{}, {onResult:r=>{
    results.push(r);
    s.c.request('file.run',{}, {onResult:r=>results.push(r)});
  }});
  const d=s.c.stopped(5000);
  assert.deepEqual(s.requests(),[first]);assert.deepEqual(d,{restart:false,delayMs:0,state:'crash-loop'});
  assert.equal(results.length,2);assert.equal(results[0].reason,'service-stopped');
  assert.equal(results[1].reason,'unavailable');assert.equal(canFallbackFileRun(results[1]),true);
  assert.equal(s.c.busyCount,0);
});

test('duplicate stop during crash-loop notification cannot strand older unsent requests',()=>{
  const s=setup(),results=[];s.c.crashes=[1000,2000,3000,4000];
  const first=s.c.request('file.run',{}, {onResult:r=>{results.push(r);s.c.stopped(5000);}});
  s.c.started(); // this sent entry remains marked; a subsequent request queues behind hello
  s.c.request('file.run',{}, {onResult:r=>results.push(r)});
  const d=s.c.stopped(5000);
  assert.deepEqual(s.requests(),[first]);assert.deepEqual(d,{restart:false,delayMs:0,state:'crash-loop'});
  assert.equal(results.length,2);assert.equal(results[0].reason,'service-stopped');
  assert.equal(results[1].reason,'unavailable');assert.equal(canFallbackFileRun(results[1]),true);
  assert.equal(s.c.busyCount,0);
});
