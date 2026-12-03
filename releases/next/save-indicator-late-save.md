---
type: fix
bump: patch
highlight: false
title: The save indicator no longer says "Saved" while a save is still running
---

When a save took too long and a new save started, the first save finishing late could show "Saved" while the new one was still in progress. The indicator now waits for the running save.
