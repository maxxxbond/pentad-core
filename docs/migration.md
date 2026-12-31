# Split by product, not by desktop

Each line is an ownership boundary, not a claim that the corresponding repository is public. Repositories/packages have separate lifetimes; all products share the job and discovery contracts. No monolithic daemon is required. Final product and package names belong to the maintainer.

| Product | Owns (one canonical implementation) | Platform integration, migration gate |
| --- | --- | --- |
| Core (this repository) | Worker wire contract/client, portable job DTOs, narrow desktop provider contract, shared conformance fixtures, portable action descriptor and dispatch contract. | Must build/install without Pentad, Qt, compositor, global system changes or credentials. Shell eventually pins a release against compatibility tests; no main change in this pilot. |
| Tools | File/image/PDF/media transformations, codec/dependency checks, one-shot CLI, independent UI. | Emit original JSON to current worker or standalone CLI; same output, error/cancel semantics, and a real file operation without a shell session. Avoid a runtime dependency on unreleased packages. |
| Calendar / Focus | Event schema and recurrence, local store/sources/reminders, standalone window; Focus timer state separated from compositor policy. | Test CRUD and reminders across app restart and existing shell/user-data migration on **copied** fixtures. Do not run two reminder schedulers for one profile. Focus can request Do Not Disturb if explicitly supported, not set it as a side effect of startup. |
| Capture | Markup, crop, OCR/QR, export, independent UI; consume Tools APIs for shared transforms. | An acquisition provider owns the grant and output URI/stream; shell overlay is one optional frontend. Verify consent denial, mixed scale, output loss, fullscreen/region, cancel and no leaked frame before advertising each platform. |
| Stash | File/URL references, explicit selection and share intents. | Standard file chooser/drop and clipboard while app focused; global clipboard history/drop zones optional and opt-in per desktop. Verify item provenance, stale files, sandbox grants and no automatic upload. |
| Spotlight | Search/ranking/providers/catalogues, standalone launcher. | Separate app/file search from optional global hotkey, window list, focus and synthetic paste. No native bridge? Hide just those actions, never invent a window identity. |
| Replay / Game Hub | Indexed clips, markers, library, export. Recording sources and audio tracks negotiated by backend. Game window rules and shell indicators stay optional. | Verify actual screen/audio capture, independent track playback and no silent screen-grab fallback on consent refusal. Don't require all Game Hub features just to replay a file. |

## Avoid code drift during coexistence

1. Mark extraction cut by upstream commit (NOTICE) and verify the shared fixtures against the unchanged legacy worker. Until upstream switches, neither copy is automatically the source consumed by the installed shell.
2. Build the first standalone application; do not add a Core release dependency for an improvised helper when using a stable raw file-job CLI suffices.
3. Publish one versioned canonical implementation in the owning repo, port downstream to that exact pinned version or verified artifact by a reviewed PR. Replace the old implementation only after previous contract tests and live smoke succeed. No main-branch sync scripts, runtime downloads, forced desktop replacement, unsupervised release tags, or data migrations during install.
4. CI: Python/Node contract tests without a display; two-product integration with version pins; distro install/removal; per-capability tests on actual sessions. A headless window or mocked portal alone is not evidence that capture, clipboard, hotkeys or audio work in production.
