---
"@notploy/app": patch
---

Fix the GitHub Provider installation flow (v1.4.2). The GitHub App mode now follows the configured endpoint only: `github.com` always installs the official Notploy App through the device flow, and a GitHub Enterprise host keeps the custom App manifest flow. The manual "custom App" switch is gone, so a `github.com` connection can no longer open GitHub's app creation page. While the official App metadata loads, or when that request fails, the custom creation action stays hidden and an actionable error is shown. The server resolves the mode again before creating a connection, and the manifest callback refuses `github.com`, so neither flow can run on the wrong host.
