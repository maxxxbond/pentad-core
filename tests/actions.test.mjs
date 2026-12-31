import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createActionRegistry, ACTION_API } from '../src/actions-v1.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixtures/action-providers-v1.json',import.meta.url)));
const absent = {probe:()=>{throw Error('query must not probe')},invoke:()=>{throw Error('query must not invoke')}};
const setup = (opts, adapter = absent) => {
  const registry = createActionRegistry(opts);
  for (const p of fixture.providers) registry.replaceProvider(p.providerId,p.manifest,adapter);
  return registry;
};
const pdf = {kind:'file',mimeType:'application/pdf'};
const actualPDF = {...pdf,ref:'opaque-fixture-file'};
const find = (registry,id,text='') => registry.query({text:text || id.split('/').pop().split('.').pop(),limit:100}).find(x=>x.id===id);
const id = 'pentad.tools/pdf.lock';

test('cross-app context filters all selected inputs, query never invokes or probes', () => {
  const registry=setup();
  const compatible=registry.query({surface:'context',selection:[pdf]});
  assert.deepEqual(compatible.map(x=>x.id).sort(),['pentad.tools/pdf.compress','pentad.tools/pdf.lock']);
  const mixed=registry.query({surface:'context',selection:[pdf,{kind:'file',mimeType:'image/png'}]});
  assert.deepEqual(mixed,[]);
  assert.deepEqual(registry.query({surface:'context',selection:[{kind:'file',mimeType:'image/png'}]}).map(x=>x.id),['pentad.capture/image.annotate']);
  const locked=registry.query({text:'protect pdf'})[0];
  assert.equal(locked.status,'needs-input');
  assert.equal(locked.id,id);
  assert.equal(registry.query({text:'куар'})[0].id,'pentad.tools/qr.create');
  assert.equal(registry.query({text:'СТИСНУТИ PDF'})[0].id,'pentad.tools/pdf.compress');
});

test('host-owned aliases, usage hints and pins rank empty and partial queries deterministically', () => {
  const registry=setup();
  const prefs=[{id:'desktop.apps/game.cs2',aliases:['my game','кска'],affinity:1000},
               {id:'desktop.apps/browser',affinity:10}];
  assert.equal(registry.query({preferences:prefs})[0].id,'desktop.apps/game.cs2');
  assert.equal(registry.query({text:'c',preferences:prefs})[0].id,'desktop.apps/game.cs2');
  assert.equal(registry.query({text:'кска',preferences:prefs})[0].matchTier,4);
  assert.equal(registry.query({text:'Chromium',preferences:prefs})[0].id,'desktop.apps/browser');
  prefs[1].pinOrder=0;
  assert.equal(registry.query({preferences:prefs})[0].id,'desktop.apps/browser');
  assert.equal(registry.query({preferences:prefs,availability:{'desktop.apps/browser':'unavailable'}})[0].id,'desktop.apps/game.cs2');
  assert.equal(registry.query({text:'Chromium',preferences:prefs,availability:{'desktop.apps/browser':'unavailable'}})[0].status,'unavailable');
  assert.equal(registry.query({surface:'shortcut',limit:1}).length,1);
});

test('atomic replace, stable identity, immutable metadata and stale dispatch denial', async () => {
  const registry=setup({authorize:()=>true});
  const old=registry.query({text:'protect pdf'})[0];
  assert.throws(()=>registry.replaceProvider('pentad.tools',{protocol:1,actions:[fixture.providers[0].manifest.actions[0],fixture.providers[0].manifest.actions[0]]},absent));
  assert.equal(registry.query({text:'protect pdf'})[0].revision,old.revision);
  assert.throws(()=>old.action.aliases.push('injected'));
  assert.throws(()=>registry.replaceProvider('pentad.tools',{protocol:2,actions:[]},absent));
  registry.replaceProvider('pentad.tools',fixture.providers[0].manifest,absent);
  assert.notEqual(registry.query({text:'protect pdf'})[0].revision,old.revision);
  assert.deepEqual(await registry.invoke({id:old.id,revision:old.revision,selection:[actualPDF],parameters:{password:'fixture'}}),{ok:false,reason:'conflict'});
  assert.equal(registry.removeProvider('pentad.tools'),true);
  assert.equal(registry.query({text:'protect pdf'}).length,0);
  assert.equal(registry.removeProvider('pentad.tools'),false);
});

test('manifest rejects unsafe properties, duplicate aliases, secret defaults and invalid cardinality', () => {
  const registry=createActionRegistry();
  const base=fixture.providers[0].manifest.actions[1];
  for (const bad of [
    {...base,exec:'sh -c anything'}, {...base,icon:'https://example.invalid/icon'},
    {...base,label:'trusted\u202eevil'}, {...base,aliases:['Foo','ＦＯＯ']},
    {...base,input:{kinds:['file'],minimum:2,maximum:1}},
    {...base,parameters:[{id:'constructor',label:'X',type:'text',required:false}]},
    {...base,parameters:[{id:'password',label:'Secret',type:'secret',required:true,default:'never'}]},
    {...base,parameters:[{id:'choice',label:'X',type:'choice',required:false,choices:['yes'],default:'no'}]},
    {...base,parameters:null}, {...base,input:{...base.input,mimeTypes:['*/*']}},
  ]) assert.throws(()=>registry.replaceProvider('pentad.tools',{protocol:1,actions:[bad]},absent));
  assert.equal(registry.query().length,0);
});

test('invocation validates context and typed arguments, authorizes fresh and withholds secrets from policy', async () => {
  const calls=[];
  const adapter={
    probe(action){calls.push(['probe',action]);return {state:'ready'};},
    invoke(action,input,args){calls.push(['invoke',action,input,args]);return {ok:true,value:{created:true}};}
  };
  const registry=setup({authorize(context){calls.push(['authorize',context]);return true;}},adapter);
  const match=registry.query({text:'protect pdf'})[0];
  const req={id:match.id,revision:match.revision,selection:[actualPDF],parameters:{password:'  fixture 💙  '}};
  for (const bad of [
    {...req,selection:[{kind:'file',mimeType:'image/png',ref:'x'}]},
    {...req,parameters:{password:'',extra:'bad'}},
    {...req,parameters:{password:'я'.repeat(64)}},
    {...req,parameters:{password:'bad\0value'}},
    {...req,parameters:{}}
  ]) assert.deepEqual(await registry.invoke(bad),{ok:false,reason:'invalid-input'});
  assert.equal(calls.length,0);
  assert.deepEqual(await registry.invoke(req),{ok:true,value:{created:true}});
  assert.deepEqual(calls.map(x=>x[0]),['authorize','probe','invoke']);
  assert.deepEqual(calls[0][1].secretFields,['password']);
  assert.equal(Object.keys(calls[0][1].parameters).length,0);
  assert.equal(calls[2][3].password,req.parameters.password);
  assert.equal(calls[2][2][0].ref,actualPDF.ref);
  assert.equal(JSON.stringify(registry.query({text:'protect pdf'})).includes(req.parameters.password),false);
  assert.equal(ACTION_API,1);
});

test('no authority from discoverability, cached readiness or adapter claims; no retry on attempted action', async () => {
  let invocations=0,probes=0;
  const adapter={probe:()=>{probes++;return {state:'ready'}},invoke:()=>{invocations++;return {ok:false,reason:'unavailable',message:'private native diagnostic'}}};
  const noPolicy=setup({},adapter);
  let row=noPolicy.query({text:'Chromium',availability:{'desktop.apps/browser':'ready'}})[0];
  assert.deepEqual(await noPolicy.invoke({id:row.id,revision:row.revision}),{ok:false,reason:'denied'});
  assert.equal(probes,0);
  const granted=setup({authorize:()=>true},adapter);
  row=granted.query({text:'Chromium'})[0];
  assert.deepEqual(await granted.invoke({id:row.id,revision:row.revision}),{ok:false,reason:'unavailable'});
  assert.equal(invocations,1);
  assert.equal(probes,1);
});

test('fresh probe denial, cancel during authorization and replace during probe prevent effects', async () => {
  let invoked=0;
  let registry=setup({authorize:()=>true},{probe:()=>({state:'denied'}),invoke:()=>{invoked++;return {ok:true,value:{}}}});
  let row=registry.query({text:'Chromium',availability:{'desktop.apps/browser':'ready'}})[0];
  assert.deepEqual(await registry.invoke({id:row.id,revision:row.revision}),{ok:false,reason:'denied'});
  const controller=new AbortController();
  registry=setup({authorize:async()=>{controller.abort();return true;}},absent);
  row=registry.query({text:'Chromium'})[0];
  assert.deepEqual(await registry.invoke({id:row.id,revision:row.revision},{signal:controller.signal}),{ok:false,reason:'cancelled'});
  registry=setup({authorize:()=>true},{probe:()=>{registry.replaceProvider('desktop.apps',fixture.providers[3].manifest,absent);return {state:'ready'}},invoke:()=>{invoked++;return {ok:true,value:{}}}});
  row=registry.query({text:'Chromium'})[0];
  assert.deepEqual(await registry.invoke({id:row.id,revision:row.revision}),{ok:false,reason:'conflict'});
  assert.equal(invoked,0);
});

test('default parameters are literal and malformed readiness/results fail closed', async () => {
  const calls=[];
  const registry=setup({authorize:()=>true},{probe:()=>({state:'ready'}),invoke:(id,sel,params)=>{calls.push(params);return {ok:true,value:{}}}});
  const row=registry.query({text:'Compress PDF'})[0];
  assert.deepEqual(await registry.invoke({id:row.id,revision:row.revision,selection:[actualPDF]}),{ok:true,value:{}});
  assert.equal(calls[0].level,'ebook');
  const malformed=setup({authorize:()=>true},{probe:()=>({state:'ready'}),invoke:()=>({ok:true,value:'unexpected'})});
  const old=malformed.query({text:'Chromium'})[0];
  assert.deepEqual(await malformed.invoke({id:old.id,revision:old.revision}),{ok:false,reason:'invalid-response'});
});
