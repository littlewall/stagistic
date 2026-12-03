---
type: fix
bump: patch
highlight: false
title: Attachments and Script Versions survive restoring a backup and undoing it
surface: desktop
---

Restoring an older backup and then restoring the safety backup to undo it no longer loses attachments and Script Versions. Before, files that the older backup did not know about were deleted at the next start, so after the undo an attachment could not be opened and a Script Version could not be loaded. The Mac app now keeps such a file for 30 days before removing it.
