import test from 'node:test';
import assert from 'node:assert/strict';
import {createDesktopPort} from '../src/desktop-v1.mjs';
import {detectKind, createDesktopModel, capabilities, rowsSignature} from '../src/shell-desktop-model.mjs';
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
test('shell compatibility model is descriptive only',()=>{
  assert.equal(detectKind({NIRI_SOCKET:'/test-only/sock'}),'niri');
  assert.equal(detectKind({XDG_CURRENT_DESKTOP:'GNOME'}),'unknown');
  assert.equal(capabilities('unknown').desktop,false);
  const model=createDesktopModel().sync({outputs:[],workspaces:[],windows:[]});
  assert.ok(Array.isArray(model.monitors));
});

// Rows are synthetic and use the normalizer's public plain-data shape, not compositor IPC.
function desktopRows(pid, patch={}) {
  return {
    outputs:[{name:'fixture-output',x:0,y:0,width:960,height:540,scale:2,transform:'Normal',focused:true}],
    workspaces:[{key:'one',id:1,name:'1',output:'fixture-output',active:true,focused:true},
      {key:'two',id:2,name:'2',output:'fixture-output'}],
    windows:[{id:22,pid,title:'Fixture',appId:'editor',workspace:'one',x:0,y:0,width:400,height:300,focused:true,...patch}],
  };
}

test('retain the same window and related monitor/workspace identity on title, move and missing PID',()=>{
  const model=createDesktopModel();
  const first=model.sync(desktopRows(40));
  const window=first.activeToplevel;
  assert.equal(first.monitors[0].width,1920);
  assert.equal(first.monitors[0].height,1080);
  const renamed=model.sync(desktopRows(40,{title:'Edited',workspace:'two'}));
  assert.equal(renamed.activeToplevel,window);
  assert.equal(renamed.monitors[0],first.monitors[0]);
  assert.equal(renamed.workspaces[1],first.workspaces[1]);
  assert.equal(window.title,'Edited');
  const unknown=model.sync(desktopRows(null,{title:'PID unavailable'}));
  assert.equal(unknown.activeToplevel,window);
  assert.equal(window.ownerPid,40);
  assert.equal(window.lastIpcObject.pid,-1);
  const returned=model.sync(desktopRows(40));
  assert.equal(returned.activeToplevel,window);
});

test('a different positive PID or an explicit close creates a new window lifetime',()=>{
  const model=createDesktopModel();
  const first=model.sync(desktopRows(40)).activeToplevel;
  const replacement=model.sync(desktopRows(942)).activeToplevel;
  assert.notEqual(replacement,first);
  assert.equal(replacement.address,first.address);
  assert.equal(first.lastIpcObject.pid,40);
  assert.equal(replacement.lastIpcObject.pid,942);
  assert.equal(model.forgetWindow('0x16'),true);
  assert.equal(model.forgetWindow('0x16'),false);
  const reopened=model.sync(desktopRows(942)).activeToplevel;
  assert.notEqual(reopened,replacement);
  assert.equal(reopened.lastIpcObject.pid,942);
  const empty=desktopRows(942);empty.windows=[];
  assert.equal(model.sync(empty).activeToplevel,null);
  assert.notEqual(model.sync(desktopRows(942)).activeToplevel,reopened);
});

test('normalized snapshot signatures and duplicate rows retain deterministic ordering',()=>{
  const model=createDesktopModel();
  const rows=desktopRows(40);rows.windows.push({...rows.windows[0],title:'Duplicate'});
  const same=JSON.parse(JSON.stringify(rows));
  assert.equal(rowsSignature(rows),rowsSignature(same));
  assert.notEqual(rowsSignature(rows),rowsSignature(desktopRows(942)));
  const result=model.sync(rows);
  assert.equal(result.toplevels.length,1);
  assert.equal(result.activeToplevel.title,'Fixture');
});
