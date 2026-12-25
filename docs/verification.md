# Verification of the extraction cut

Local, offline verification (Linux x86_64, Python 3.12.16, Node 24.24.0):

- 40/40 JS cases including the original worker regression suite, desktop routing/permissions, stale capability changes, cancellation before and during call, and duplicate terminal result handling.
- 5/5 Python test methods for fixture agreement, request IDs, option/input isolation, Unicode byte limit and malformed value rejection.
- Fresh Python wheels for Core 0.1.0 and Tools 0.1.0a1 built with --no-index, --no-deps, --no-build-isolation, installed together in a fresh venv. Imported Core in Python isolated mode. The public standalone Tools command processed a newly created local file and returned its expected digest **and exact filename**.
- Untouched original Pentad worker d919cbb handled the same file operation through the extracted v1 JS client, with no GUI. Bare local paths were rejected by the upstream worker; using serialized local file URIs succeeded on both transports.
- npm pack + unpacked-package named imports verified (worker, desktop). This is a private source package; no registry upload, GitHub push or tags were made by the extraction.
- Upstream shell main not modified. The injected desktop providers in routing tests are test doubles, not GNOME/KWin/Niri/Hyprland support claims. No compositor session, portal dialog, audio/video capture or distro-specific OS install was exercised here. CI YAML is included, not a claim that remote CI ran.

Reproduce with README commands, then run the integration examples against the selected local checkouts. A basic fresh venv can use offline prebuilt wheels with `python -m pip install --no-index --no-deps /absolute/path/to/wheel.whl`.
