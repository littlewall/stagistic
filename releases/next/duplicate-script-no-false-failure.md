---
type: fix
bump: patch
highlight: false
title: Duplicating a script no longer reports a failure
---

Duplicating a script now closes the dialog and shows "Script duplicated". Before, "Failed to duplicate script" appeared after two seconds although the copy had been created, and trying again created another copy.
