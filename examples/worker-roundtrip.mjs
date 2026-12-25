// Portability check: no Qt, no desktop and no FFmpeg needed. Spawn *only* a trusted,
// installed Pentad v1 worker path supplied by the caller. Never replay a failed job.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {WorkerClient} from '../src/worker-v1.mjs';

const worker=process.argv[2];if (!worker) throw Error('usage: node examples/worker-roundtrip.mjs /path/to/pentad_worker.py');
const scratch=await mkdtemp(join(tmpdir(),'pentad-core-interop-'));
const sample=join(scratch,'sample.txt');await writeFile(sample,'Pentad');
const proc=spawn('python3',['-I',resolve(worker),'--serve','--cache-root',scratch,'--cache-mib','0'],
  {stdio:['pipe','pipe','inherit'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',HOME:scratch,
    XDG_CACHE_HOME:scratch,XDG_CONFIG_HOME:scratch,XDG_STATE_HOME:scratch}});
const ended=once(proc,'exit');ended.catch(()=>{});
const client=new WorkerClient({write:line=>proc.stdin.write(line)});
client.started();
const lines=createInterface({input:proc.stdout});
lines.on('line',line=>{if(client.receive(line).kill)proc.kill();});
proc.on('exit',()=>client.stopped());proc.on('error',()=>client.stopped());
proc.stdin.on('error',()=>client.stopped());
const watchdog=setTimeout(()=>proc.kill('SIGKILL'),15000);
try {
  const value=await new Promise(resolve=>client.request('file.run',
    {operation:'checksum',inputs:[pathToFileURL(sample).href],options:{algorithm:'sha256'}},
    {timeoutMs:8000,onResult:resolve}));
  assert.equal(value.ok,true,JSON.stringify(value));
  assert.equal(value.value.ok,true);
  assert.equal(value.value.text,createHash('sha256').update('Pentad').digest('hex')+'  sample.txt');
  console.log('real worker protocol=1 file.run -> checksum: verified');
  client.retire();proc.stdin.end();const [code]=await ended;assert.equal(code,0);
} finally {
  proc.kill();clearTimeout(watchdog);lines.close();proc.stdin.destroy();
  await rm(scratch,{recursive:true,force:true});
}
