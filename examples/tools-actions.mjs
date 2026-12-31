// Synthetic smoke demo: real installed Tools catalog -> action registry ->
// explicit fixture checksum and ZIP. No host paths other than this fixture.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createActionRegistry} from '../src/actions-v1.mjs';

const cli = resolve(process.argv[2] || '/usr/bin/pentad-tools');
const work = mkdtempSync(join(tmpdir(),'pentad-actions-'));
try {
  const file = join(work,'fixture.txt'), bytes = 'local action fixture';
  writeFileSync(file,bytes);
  const ref = 'fixture-source';
  function call(args,payload) {
    const cmd = spawnSync(cli,args,{input:payload === undefined ? undefined : JSON.stringify(payload),
      cwd:work,encoding:'utf8',timeout:10000,maxBuffer:2*1024*1024});
    if (cmd.error || cmd.status !== 0) throw new Error('Tools unavailable');
    return JSON.parse(cmd.stdout);
  }
  const catalog = call(['list']);
  assert.equal(catalog.protocol,1);
  // This example maps only two owner operations accepting arbitrary files.
  // Production adapters own MIME metadata; don't infer compatibility from
  // a filename or pretend that every catalog item accepts every file.
  const allowed = ['checksum','archive.create'];
  const actions = catalog.operations.filter(op=>allowed.includes(op.id)).map(op=>({
    id:op.id,label:op.label,surfaces:['spotlight','context'],
    input:{kinds:['file'],minimum:op.minimum,maximum:op.maximum},
    parameters:op.optionFields.map(field=>({
      id:field.id,label:field.label,type:field.kind==='choice'?'choice':'text',required:field.required,
      ...(field.kind==='choice'?{choices:field.choices}:{}),
      ...(field.default!==undefined?{default:field.default}:{})
    })),
    effects:op.readOnly?['read']:['read','write-copy']
  }));
  assert.equal(actions.length,2);
  const registry=createActionRegistry({authorize:context=>
    context.providerId==='pentad.tools' && allowed.includes(context.actionId) &&
    context.selection.length===1 && context.selection[0].ref===ref});
  registry.replaceProvider('pentad.tools',{protocol:1,actions},{
    probe(id) {
      const current=call(['list']).operations.find(op=>op.id===id);
      return {state:current && current.missing.length===0?'ready':'unavailable'};
    },
    invoke(id,input,options) {
      const result=call(['run','--protocol','1'],{operation:id,inputs:[pathToFileURL(file).href],options});
      return result.ok?{ok:true,value:result}:{ok:false,reason:'io'};
    }
  });
  const selected=[{kind:'file',mimeType:'text/plain',ref}];
  const rows=registry.query({surface:'context',selection:selected});
  assert.equal(rows.length,2);
  for(const row of rows) {
    const result=await registry.invoke({id:row.id,revision:row.revision,selection:selected});
    assert.equal(result.ok,true);
    if(row.action.id==='checksum')
      assert.equal(result.value.text,createHash('sha256').update(bytes).digest('hex')+'  fixture.txt');
    else assert.equal(result.value.outputs[0].name,'fixture.zip');
    console.log(row.id,'OK');
  }
  assert.equal(readFileSync(file,'utf8'),bytes);
  console.log('Both explicit actions used the installed canonical Tools owner.');
} finally {rmSync(work,{recursive:true,force:true});}
