---
type: fix
bump: patch
highlight: false
title: AI assistant access no longer stops after one failed connection
surface: desktop
---

If one connection from an AI assistant failed, Stagistic stopped listening while Settings still showed access as on, and every assistant reported that the app was not running until you switched access off and on again. The app now keeps listening and serves the next connection.
