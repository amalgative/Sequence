# Security Policy

## Supported Versions

Security fixes are shipped on the latest release published at
<https://github.com/amalgative/Sequence/releases>.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities in public GitHub issues.

Report vulnerabilities privately through one of these channels:

1. **GitHub Security Advisories:** <https://github.com/amalgative/Sequence/security/advisories/new>
2. **Email:** <mailto:support@amalgative.com>

Please include:

- The version of Amalgative Sequence and platform (desktop OS or web browser)
- Steps to reproduce or a minimal sample file demonstrating the issue
- Impact assessment (for example: local file parsing, webview isolation, sync protocol, or updater)

## Release & Update Verification

Desktop releases are signed with Tauri's Ed25519 updater key (`pubkey` in `src-tauri/tauri.conf.json`), and the in-app updater verifies signatures before installing any update.
