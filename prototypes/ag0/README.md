# AG0 disposable comparison

Use this prototype with synthetic inputs in a fresh scratch directory. The [AG0 handoff](../../docs/handoffs/ag0-prototype.md) defines the comparison, and the [interface](contract.md) defines what the three modes share.

From the suite root, with the exact peer commits available in sibling Git checkouts:

```text
node prototypes/ag0/launch.mjs --mode static
node prototypes/ag0/launch.mjs --mode node --workspace <existing-scratch-directory>
node prototypes/ag0/launch.mjs --mode python --workspace <existing-scratch-directory> --python python3
```

Use `--python python` (the default) on Windows. Pass `--root <parent-of-peer-checkouts>` if needed. Open the `origin` printed by the launcher, and stop it with Ctrl+C. The `peerOrigin` serves exact, unchanged app blobs on one shared origin and carries no workspace authority.

Use one active service per scratch workspace; the services do not coordinate writes across processes. The restart check stops the active service before reopening its workspace.

Run the comparison checks with:

```text
node prototypes/ag0/verify.mjs --python python3 --playwright-module <path-to-playwright/index.mjs>
```

The verifier uses the Notebook checkout's Playwright module by default and creates its own disposable workspaces. On WSL2, use the [Linux browser setup](../../docs/handoffs/ag0-baseline.md#ubuntu-wsl2-baseline). A JSON result records passed, failed, blocked, and unrun checks. To run a subset, repeat `--mode <static|node|python>`. Capture each OS's results separately.

Static downloads do not demonstrate workspace persistence. The loopback services exercise the suite's file and transfer behavior; they do not change the unchanged peers' legacy transfer bus. The shell has no execution endpoint or offline app bundle. Restart evidence covers process restart; it does not establish recovery after power loss, particularly on Windows where the prototype does not sync directory entries. Stop the launcher and discard the scratch workspaces to roll back.
