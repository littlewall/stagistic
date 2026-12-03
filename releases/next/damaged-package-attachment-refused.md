---
type: fix
bump: patch
highlight: false
title: A package with a damaged attachment is refused on import
---

A `.stepkg` package whose attachment does not match its stated size is now refused when importing, with the message that the package appears to be corrupted or incomplete. Before, it imported and the script could then not be exported as a package.
