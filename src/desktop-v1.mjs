// SPDX-License-Identifier: GPL-3.0-only
// This is routing policy, not capability detection and not authorization.
// Adapters, in policy order, probe the real runtime in their host. Never infer
// a grant from XDG_CURRENT_DESKTOP, an installed binary, or a cache alone.
export const DESKTOP_API = 1;

export function createDesktopPort(adapters = []) {
  if (!Array.isArray(adapters)) throw new TypeError('expected a list of adapters');
  const list = [...adapters];
  const ids = new Set();
  for (const a of list) {
    if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id) ||
        typeof a.probe !== 'function' || typeof a.invoke !== 'function')
      throw new TypeError('expected adapters with unique ids, probe and invoke');
    ids.add(a.id);
  }
  async function resolve(name) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(name))
      return {ok:false,reason:'invalid-input'};
    for (const a of list) {
      let p;
      try { p = await a.probe(name); }
      catch { return {ok:false,reason:'unavailable',adapter:a.id}; }
      // Only a definitive "not implemented here" may fall through to the
      // next configured provider. In particular a denial, disabled desktop
      // service or indeterminate probe must never silently use a native path.
      if (p?.state === 'unsupported') continue;
      if (p?.state === 'denied') return {ok:false,reason:'denied',adapter:a.id};
      if (p?.state !== 'ready' && p?.state !== 'prompt')
        return {ok:false,reason:'unavailable',adapter:a.id};
      return {ok:true,value:{adapter:a.id,state:p.state}};
    }
    return {ok:false,reason:'unsupported'};
  }
  return Object.freeze({
    version: DESKTOP_API, inspect:resolve,
    async invoke(name, input, {signal} = {}) {
      if (!input || typeof input !== 'object' || Array.isArray(input))
        return {ok:false,reason:'invalid-input'};
      if (signal?.aborted) return {ok:false,reason:'cancelled'};
      // Re-probe on every invocation; capabilities disappear when a portal
      // or compositor restarts. Never reuse an earlier UI indication as a grant.
      const current = await resolve(name);
      if (!current.ok) return current;
      if (signal?.aborted) return {ok:false,reason:'cancelled'};
      const a = list.find(x => x.id === current.value.adapter);
      let result;
      try { result = await a.invoke(name, input, {signal}); }
      catch { return {ok:false,reason:'io',adapter:a.id}; }
      // No automatic retry of an attempted action (including denial, timeout,
      // cancellation). The provider must implement any in-flight cancellation.
      if (!result || typeof result !== 'object' || Array.isArray(result) ||
          !(result.ok === true && Object.prototype.hasOwnProperty.call(result,'value') || result.ok === false && typeof result.reason === 'string'))
        return {ok:false,reason:'invalid-response',adapter:a.id};
      return result;
    }
  });
}
