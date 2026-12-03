# Diamond Art Studio nightly health check

Tests the laptop Studio (`diamond-dander/`) and the iPad/Fold Studio (`ipad/`) from this repo in a real headless Chrome.
A stand-in Production Line window answers the link, stock and send messages, so nothing real is sent.

Run: `node tools/health-check/studio-check.mjs . --out results.json` (exit code 0 = all green).

It runs every night from the "HLU nightly app bug check" scheduled task, which updates the
App health section of the HLU Owner Center. The File Vault copy is local only and is not tested here;
its in-app 🩺 Health Check covers it.
