export type Result = { readonly ok: true } | {
  readonly ok: false;
  readonly reason: 'unavailable' | 'device-removed' | 'denied' | 'timeout' | 'unsupported' | 'conflict' | 'io'
    | 'safe-mode' | 'preview' | 'superseded' | 'invalid-response' | 'service-missing' | 'service-stopped'
    | 'cancelled' | 'busy' | 'invalid-input';
  readonly message?: string;
};
export type Failure = Exclude<Result, { readonly ok: true }>;
/** Commands and events of the existing resident worker v1, not Tools' one-shot CLI. */
export type JobResult<T extends object = Record<string, unknown>> = {ok:true; value:T; cached?:boolean} | (Failure & {detail?:string});
export type HostLine =
  | {type:'request'; id:number; op:string; payload:Record<string,unknown>; timeoutMs?:number}
  | {type:'cancel'; id:number} | {type:'shutdown'};
export type WorkerLine =
  | {type:'hello'; protocol:1; worker:string; ops:string[]}
  | {type:'progress'; id:number; data:Record<string,unknown>}
  | {type:'partial'; id:number; chunk:Record<string,unknown>}
  | {type:'result'; id:number; result:JobResult};
export type FileJob = {operation:string; inputs:string[]; options:Record<string,unknown>; text?:string};
export type Probe = {state:'ready'|'prompt'|'denied'|'unavailable'|'unsupported'};
export interface DesktopAdapter {
  readonly id: string;
  probe(capability:string): Promise<Probe> | Probe;
  invoke(capability:string, input:Record<string,unknown>, opts:{signal?:AbortSignal}): Promise<JobResult> | JobResult;
}
