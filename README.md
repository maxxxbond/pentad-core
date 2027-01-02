<div align="center">

<h1>
<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/lockup.svg">
<img src="docs/assets/brand/lockup-on-light.svg" alt="Pentad Core" height="72">
</picture>
</h1>

**The contract the Pentad apps agree on.**

How an app hands over a job, learns what the desktop can do, and cancels cleanly.<br>A small library for developers. There is nothing here to open or click.

[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-869677)](LICENSE)
[![Node 20+](https://img.shields.io/badge/Node-20%2B-869677)](#try-locally)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-869677)](#try-locally)

[What is in it](#whats-in-this-repository) · [Try it](#try-locally) · [Wire format](docs/protocol-v1.md) · [The family](#the-pentad-family)

</div>

Core lets a host send a job, find out what its desktop can actually do, and handle cancellation without importing the Pentad shell. It **does not** install a desktop, start a daemon, ship Qt, or grant access to your screen. Standalone apps can speak the wire format without using either SDK.

## What's in this repository

| Entry | What is genuinely implemented |
| --- | --- |
| `src/worker-v1.mjs` | Canonical transport-independent JS worker client, extracted from Pentad and kept in sync through reviewed source revisions. Queue before handshake, advertised operation list, cancellation, progress/partial/finish, bounded recovery. Host owns process and timers. |
| `src/actions-v1.mjs` | Portable action discovery, context matching, personal alias/pin/affinity hints and single-attempt, explicitly authorized dispatch for host-provided adapters. No launcher, usage store or grant. |
| `src/desktop-v1.mjs` | Side-effect-free capability inspection contract and a single-attempt, re-probing dispatcher for **injected** desktop providers. No provider is installed by Core. |
| `python/pentad_core` | Zero-runtime-dependency JSON/JSONL builders for Python callers. Not a second worker or a process supervisor. |
| `src/wire.d.ts`, `tests/fixtures` | Language-neutral examples of exactly what crosses the worker or CLI boundary, and TS shapes drawing on the existing widget Result contract. |
| `src/shell-desktop-model.mjs` | Existing pure compositor session/model normalizer for shell integration. Its hints are **not permissions or proof of a functioning backend**. |

## Try locally

The extraction is a source package, not an already-published PyPI or npm release.
Use Python 3.9+ for the Python builders; Node 20+ for JS tools. Relative .mjs modules
are usable without installing an npm package.

    node --test tests/*.test.mjs
    python3 -m unittest discover -s tests -p 'test_*.py'
    python3 -m pip install .        # optional: install Python helpers, preferably inside a venv
    npm pack                       # optional: local JS archive

With a trusted Pentad v1 worker checkout/installation available (only for this reference test):

    node examples/worker-roundtrip.mjs /path/to/Pentad/tools/pentad_worker.py

With the standalone **pentad-tools** app installed, no Pentad shell or display needed:

    python3 examples/tools-roundtrip.py /path/to/pentad-tools

The latter sends a raw file-operation payload to `pentad-tools run --protocol 1`. The former wraps the **same payload** in a numbered worker request and waits for a worker result. Both examples create a harmless temporary file with known contents and verify the checksum and filename.

## The important distinction

A user may install only Tools. A file operation needs neither a compositor adapter nor a resident worker. A Capture frontend, in contrast, must request a frame from the desktop; OCR/markup work on that frame independently. Don't try to make app-specific state, rendering code or file algorithms part of Core.

## The Pentad family

<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/assets/family.png">
<img src="docs/assets/family-on-light.png" alt="The marks of the six pieces: Ring, Capture, Tools, Download, Greeter and Core" width="880">
</picture>
</p>

[Pentad](https://github.com/maxxxbond/pentad) is a desktop shell for Hyprland. These are the pieces of it that have a repository of their own. You take the one you need.

- [Ring](https://github.com/maxxxbond/pentad-ring): Your own actions in a round menu under the pointer.
- [Capture](https://github.com/maxxxbond/pentad-capture): A screenshot editor.
- [Tools](https://github.com/maxxxbond/pentad-tools): Your file tools, in a side panel or from a script.
- [Download](https://github.com/maxxxbond/pentad-downloader): Saves what a link points at. An extension for Pentad and Tools.
- [Greeter](https://github.com/maxxxbond/pentad-greeter): A login screen for greetd. Experimental.
- **Core**: The contracts the apps share. For developers.

The marks are cut like the Pentad mark: straight cuts, clear gaps, light from the upper left. The palest stone in each one stands for your work.

Technology should give us time back, not take it. That is the idea behind Pentad, and each piece is held to it: it does its one job and gets out of the way.

## More

[Action registry](docs/actions-v1.md) · [Wire format](docs/protocol-v1.md) · [Platform contract](docs/desktop.md) · [Product migration plan](docs/migration.md) · [UI and interaction standard](docs/ui-contract-v1.md) · [Origin and licensing](NOTICE) · [GPL-3.0-only](LICENSE)
