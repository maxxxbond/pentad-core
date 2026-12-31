# Action registry v1: discover, choose, then act

One action can appear in Spotlight, a contextual file menu, a keyboard command,
or a shortcut without copying its engine. Core provides a versioned manifest,
a portable JS registry, Python JSON builders and shared type/schema fixtures.
It is not a daemon, app launcher, global hotkey service or extension installer.
Actual products own their operations, UI, native grants and persistence.

## Discovery

The host registers an authenticated or otherwise trusted installed provider
under a stable ID such as `pentad.tools`. A provider submits JSON conforming to
[`schemas/actions-v1.schema.json`](../schemas/actions-v1.schema.json): protocol 1,
local action ID, label, aliases, optional icon token/description, surfaces,
input kinds and MIME patterns, count bounds, typed optional arguments and
declared effects. The registry combines the host's provider ID and local ID
into a durable key like `pentad.tools/pdf.compress`. No raw executable, command
string, icon URL, environment field, or credential default is accepted.
An atomic provider replacement increments its revision; a stale selection
cannot execute a new definition under the old identity.

The schema describes the JSON shape; the reference validator additionally
checks normalized alias collisions, unique local IDs/parameters, cross-field
bounds and defaults, Unicode/control safety, and 2 MiB / provider, 4,096
actions / provider, 8,192 total and 32 providers. A user-supplied idea becomes
an action only through an installed/authorized provider adapter. A manifest is
not a grant, and the registry has no network or dynamic code-loader APIs.

A context query only receives kind and MIME metadata, not content, paths,
or committed clipboard history. All selected items must fit the declared
count and types: no silently dropping unsupported files. Spotlight search
may show a matching action as `needs-input` before file selection; the empty
home view avoids flooding it with incomplete actions unless explicitly pinned.
Availability from the host is a presentation hint, not proof.

## Aliases and recommendations

Use provider aliases for translated/common terms, and host-owned aliases
for personal shortcuts. Stable keys let a host keep its existing preference
store when a provider reloads. The reference ordering is exact user alias,
exact provider label/alias, prefix, substring; then usable state, explicit
pin order, host-supplied affinity, and stable ID as tiebreaker. An empty
query can put a frequently opened game first and a prefix such as “c” keeps
that preference inside the matching tier. A precise query for another app
still wins: frequency never overrides a stronger text match. This ordering
is for command discovery, not a new Spotlight app/file scoring engine.
Spotlight owns usage collection, personalization/decay, keyboard-layout
matching and index lifetime. Core accepts only an opaque numeric affinity
and explicit local preference aliases/pins; it does not store raw queries,
input URIs, secret values or usage history, and does not send telemetry.

Design precedents: [KRunner](https://develop.kde.org/docs/plasma/krunner/)
separates match and run and supports query synonyms;
[KRunner metadata](https://develop.kde.org/docs/plasma/krunner/metadata/)
supports stable result identities and action discovery;
[Desktop Entry actions](https://specifications.freedesktop.org/desktop-entry/latest/extra-actions.html)
use stable action identifiers and
[MIME associations](https://specifications.freedesktop.org/mime-apps/latest-single/)
separate file applicability from launch.
[Raycast arguments](https://developers.raycast.com/information/lifecycle/arguments)
show typed command fields before execution; [PowerToys Command Palette](https://learn.microsoft.com/en-us/windows/powertoys/command-palette/extensibility-overview)
distinguishes top-level, fallback and contextual commands.

## Explicit invocation and trust boundary

`createActionRegistry({authorize})` is a host-owned object. The host supplies
trusted adapter functions separately from the manifest. `query` does not
probe or invoke them. On the user's explicit activation the host calls
`invoke({id, revision, selection, parameters}, {signal})`. Selection refs are
opaque host-issued tokens, not authority to open arbitrary files. Required
typed fields, choice/default, limits, secret length in UTF-8 bytes when
declared, and selection metadata are checked before dispatch. The host still
validates real file identity and provider-specific domain rules (PDF pages,
model availability, etc.) and resolves/leases explicit references.

The trusted host's authorization callback is mandatory on every invocation.
It checks the actual provider identity, local action ID, effective operation
and selection against host-owned grants: **never infer safety from a manifest's
claimed effect, a cached readiness flag or the presence of the executable.**
The callback receives secret field presence, not the secret itself. After
authorization, re-probe the adapter and re-check provider revision and
cancellation. Only ready/prompt states can proceed; the real provider owns
any OS permission prompt. A refusal, stale selection, missing or broken adapter
fails closed. No auto-execution on hover or search. Once invoked, no retry,
even if the provider disappears. The adapter owns in-flight cancellation and
terminal outcome; Core cannot kill an arbitrary provider. Unknown failure
details are not forwarded, so native diagnostics/secret contents do not
become catalog errors. Success returns the explicitly requested value.

A minimal runnable two-product example, using only synthetic files, reads
the installed Tools catalog, registers checksum and ZIP actions and runs
each through one explicit approval:
```sh
node examples/tools-actions.mjs /path/to/installed/pentad-tools
```
The sample is not a plugin sandbox/privilege broker. Production adapters use
the reviewed package and existing worker/file protocols, cap their transports,
and preserve the platform-specific isolation and user consent requirements.

## Migration

1. Products emit manifests from their existing catalogs or app-specific
   actions; map MIME types and fields once at their adapter boundary.
2. Shell/Spotlight use the contract for static tool actions, context filtering
   and stable preference keys. Keep the existing app/file ranker and routing
   until parity is verified; do not duplicate execution algorithms.
3. Tools, Capture, Calendar, Downloader and other clients expose provider
   adapters around their current canonical APIs. No independent core daemon.
4. Pin the reviewed Core package before use; evaluate in Node/Python and
   actual target runtime (including QV4). Check installed owner availability,
   selected input, permission refusal, stale providers, no replay, keyboard
   and mixed-DPI UI. A schema test alone does not establish live UX.
