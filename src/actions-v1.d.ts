import type { JobResult } from './wire.js';
export const ACTION_API: 1;
export const MAX_ACTION_MANIFEST_BYTES: number;
export type Surface = 'spotlight' | 'context' | 'command' | 'shortcut';
export type InputKind = 'file' | 'text' | 'url' | 'app' | 'event' | 'clip' | 'window';
export type Effect = 'read' | 'write-copy' | 'launch' | 'clipboard' | 'network' | 'settings' | 'destructive';
export type Availability = 'ready' | 'prompt' | 'denied' | 'unavailable' | 'unsupported' | 'unknown';
export interface SelectionMetadata { readonly kind: InputKind; readonly mimeType?: string }
export interface SelectionReference extends SelectionMetadata { readonly ref: string }
export type ActionParameter =
  | {readonly id:string; readonly label:string; readonly type:'text'; readonly required:boolean; readonly default?:string; readonly maxLength?:number; readonly maxBytes?:number}
  | {readonly id:string; readonly label:string; readonly type:'secret'; readonly required:boolean; readonly maxLength?:number; readonly maxBytes?:number}
  | {readonly id:string; readonly label:string; readonly type:'boolean'; readonly required:boolean; readonly default?:boolean}
  | {readonly id:string; readonly label:string; readonly type:'integer'; readonly required:boolean; readonly default?:number; readonly min?:number; readonly max?:number}
  | {readonly id:string; readonly label:string; readonly type:'choice'; readonly required:boolean; readonly choices:readonly string[]; readonly default?:string};
export interface ActionDescriptor {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly aliases?: readonly string[];
  readonly icon?: string;
  readonly surfaces: readonly Surface[];
  readonly input: {readonly kinds:readonly InputKind[]; readonly mimeTypes?:readonly string[]; readonly minimum:number; readonly maximum:number};
  readonly parameters?: readonly ActionParameter[];
  readonly effects: readonly Effect[];
}
export interface ActionManifest { readonly protocol:1; readonly actions:readonly ActionDescriptor[] }
export interface ActionPreference { readonly id:string; readonly aliases?:readonly string[]; readonly pinOrder?:number|null; readonly affinity?:number }
export interface ActionMatch {
  readonly id:string; readonly providerId:string; readonly revision:number; readonly action:ActionDescriptor;
  readonly matchTier:number; readonly status:Availability|'needs-input';
}
export interface ActionInvocation {
  readonly id:string; readonly revision:number; readonly selection?:readonly SelectionReference[];
  readonly parameters?:Readonly<Record<string,string|number|boolean>>;
}
export interface AuthorizationContext {
  readonly id:string; readonly providerId:string; readonly actionId:string;
  readonly effects:readonly Effect[]; readonly selection:readonly SelectionReference[];
  readonly parameters:Readonly<Record<string,string|number|boolean>>; readonly secretFields:readonly string[];
}
export interface ActionAdapter {
  probe(actionId:string, options:{signal?:AbortSignal}): {state:Availability}|Promise<{state:Availability}>;
  invoke(actionId:string, selection:readonly SelectionReference[], parameters:Readonly<Record<string,string|number|boolean>>, options:{signal?:AbortSignal}): JobResult|Promise<JobResult>;
}
export function createActionRegistry(options?:{authorize?:(context:AuthorizationContext, options:{signal?:AbortSignal})=>boolean|Promise<boolean>}): {
  readonly version:1;
  replaceProvider(providerId:string,manifest:ActionManifest,adapter:ActionAdapter):number;
  removeProvider(providerId:string):boolean;
  query(input?:{text?:string;surface?:Surface;selection?:readonly SelectionMetadata[];preferences?:readonly ActionPreference[];availability?:Readonly<Record<string,Availability>>;limit?:number}):ActionMatch[];
  invoke(request:ActionInvocation, options?:{signal?:AbortSignal}):Promise<JobResult>;
};
