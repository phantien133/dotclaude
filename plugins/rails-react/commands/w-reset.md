---
description: Rewind the active w-task to an earlier phase, or abandon it (optionally deleting its folder). Human-only — the wf engine accepts a reset only in the turn where the developer typed /w-reset.
argument-hint: "<phase> | --abandon [--wipe]"
allowed-tools: Bash, Read
---

# w-reset

The developer typing `/w-reset …` is what authorises the reset: the UserPromptSubmit hook
issues a single-use reset signal and `wf reset` refuses without it. Never run this flow
on your own initiative.

1. Locate the wf CLI (see the `wf` skill) and show `node "$WF" status`.
2. Parse `$ARGUMENTS`:
   - `<phase>`: one of `intake context questions plan impact ui tdd browser commit docs acceptance pr`
     → `node "$WF" reset --to <phase>`. Loop counters reset; artefacts stay. Earlier
     artefacts are inputs; regenerate any later ones the phase rewrites.
   - `--abandon` → `node "$WF" reset --abandon`. The task stops being active; its folder is kept.
   - `--abandon --wipe` → after the abandon, confirm once in plain words ("Delete
     `<state_root>/<task>/` permanently?"). Only on an explicit yes:
     `rm -rf <state_root>/<task>/`.
   - Nothing given → show the phases and ask which one.
3. `wf` exit 2 means the signal is missing (the developer did not type `/w-reset` this
   turn). Say so and stop.
4. Show the returned card. A rewound task continues with `/w-task`.

Code commits are never undone by a reset. To drop them, the developer uses git explicitly.
