import test from 'node:test';
import assert from 'node:assert/strict';
import {createDesktopPort} from '../src/desktop-v1.mjs';
import {detectKind, createDesktopModel, capabilities} from '../src/shell-desktop-model.mjs';
const a = (id, state, result, c) => ({
  id, probe(){c.push('probe:'+id); return {state};},
  invoke(){c.push('invoke:'+id); return result;}
});
const result = {ok:true,value:{receipt:'local-test'}};
const action='capture.screenshot';
test('no probes by guessing a compositor and no operations if no providers', async () => {
  const x = createDesktopPort([]);
  assert.deepEqual(await x.inspect(action),{ok:false,reason:'unsupported'});
  assert.equal((await x.invoke(action,{})).reason,'unsupported');
});
test('discovery may prompt at execution; inspecting cannot execute', async () => {
  const c=[],x=createDesktopPort([a('portal','prompt',result,c)]);
  assert.deepEqual(await x.inspect(action),{ok:true,value:{adapter:'portal',state:'prompt'}});
  assert.deepEqual(c,['probe:portal']);
  assert.deepEqual(await x.invoke(action,{}),result);
  assert.deepEqual(c,['probe:portal','probe:portal','invoke:portal']);
});
test('only unsupported falls through; no double invocation', async () => {
  const c=[],x=createDesktopPort([a('first','unsupported',result,c),a('native','ready',result,c)]);
  assert.deepEqual(await x.invoke(action,{}),result);
  assert.deepEqual(c,['probe:first','probe:native','invoke:native']);
});
for (const state of ['denied','unavailable','unknown']) test('probe '+state+' stops all fallback',async()=>{
  const c=[],x=createDesktopPort([a('portal',state,result,c),a('native','ready',result,c)]);
  assert.equal((await x.invoke(action,{})).reason,state==='denied' ? 'denied':'unavailable');
  assert.deepEqual(c,['probe:portal']);
});
for (const reason of ['denied','cancelled','timeout','unsupported']) test('execution '+reason+' never retries',async()=>{
  const c=[],x=createDesktopPort([a('portal','prompt',{ok:false,reason},c),a('native','ready',result,c)]);
  assert.deepEqual(await x.invoke(action,{}),{ok:false,reason});
  assert.deepEqual(c,['probe:portal','invoke:portal']);
});
test('permission changed after drawing a button', async()=>{
  let state='prompt',executed=0;
  const x=createDesktopPort([{id:'portal',probe(){return {state};},invoke(){executed++;return result;}}]);
  assert.ok((await x.inspect(action)).ok);state='denied';
  assert.equal((await x.invoke(action,{})).reason,'denied');assert.equal(executed,0);
});
test('already aborted or aborted during probe has no execution side effects',async()=>{
  const c=new AbortController();let invoked=0;
  const x=createDesktopPort([{id:'mock',probe(){c.abort();return {state:'ready'};},invoke(){invoked++;return result;}}]);
  assert.equal((await x.invoke(action,{},{signal:c.signal})).reason,'cancelled');
  assert.equal((await x.invoke(action,{},{signal:c.signal})).reason,'cancelled');assert.equal(invoked,0);
});
test('adapter receives signal after dispatch and can settle once',async()=>{
  const c=new AbortController();let start;
  const started=new Promise(resolve=>{start=resolve;});
  let invoked=0;
  const x=createDesktopPort([{id:'mock',probe:()=>({state:'ready'}),invoke(_name,_input,{signal}){
    invoked++;return new Promise(resolve=>{signal.addEventListener('abort',()=>resolve({ok:false,reason:'cancelled'}),{once:true});start();});
  }}]);
  const pending=x.invoke(action,{},{signal:c.signal});await started;c.abort();
  assert.equal((await pending).reason,'cancelled');assert.equal(invoked,1);
});
test('invalid input, broken provider or malformed reply cannot become success',async()=>{
  assert.throws(()=>createDesktopPort([{},{}]), TypeError);
  const c=[], x=createDesktopPort([a('id','ready',{},c)]);
  assert.equal((await x.invoke(action,[])).reason,'invalid-input');
  assert.equal((await x.inspect('not an action')).reason,'invalid-input');
  assert.equal((await x.invoke(action,{})).reason,'invalid-response');
  assert.equal((await createDesktopPort([{id:'a',probe(){throw Error();},invoke(){}}]).inspect(action)).reason,'unavailable');
  assert.equal((await createDesktopPort([{id:'a',probe:()=>({state:'ready'}),invoke(){throw Error();}}]).invoke(action,{})).reason,'io');
});
test('unaltered shell compatibility model is descriptive only',()=>{
  assert.equal(detectKind({NIRI_SOCKET:'/test-only/sock'}),'niri');
  assert.equal(detectKind({XDG_CURRENT_DESKTOP:'GNOME'}),'unknown');
  assert.equal(capabilities('unknown').desktop,false);
  const model=createDesktopModel().sync({monitors:[],workspaces:[],toplevels:[]});
  assert.ok(Array.isArray(model.monitors));
});
