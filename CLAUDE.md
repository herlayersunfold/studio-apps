# Diamond Art Studio: rules for every update

This repo IS the Studio. Gwen (Craft Bully) and Her Layers Unfold both use it, and either of them may ask Claude for changes.

1. Start from the newest version here: `git pull` first. Never start from a file someone saved or attached. If they attach one, compare it with this repo and bring over only what is new.
2. Make each change in both `diamond-dander/index.html` (computer) and `ipad/index.html` (iPad/Fold), unless it only fits one.
3. Bump the build in both places for each app you change: the "build YYYY-MM-DDx" label in index.html and CACHE in sw.js. They must match. Open Studios use it to offer the update.
4. Run `node tools/health-check/studio-check.mjs .` and fix anything that fails.
5. Push to `main`. That publishes it for everyone. If the push is refused, pull and merge; never force-push.
6. The File Vault (computer only) is off by default. It is turned on per computer with the checkbox under Health Check, or `?vault=on`. Keep it.
7. This repo is public: no passwords, keys or customer data.
