## What this changes

<!-- What a person using the app will notice, or what it fixes. Link the issue if there is one. -->

## How it was checked

- [ ] `npm test` passes (counts: pass / fail / skipped)
- [ ] `npm run gate` passes, or I have listed the steps I could not run (the Rust steps need Rust and WebKitGTK)
- [ ] Each new test fails when the line it covers is broken; what I broke:
- [ ] A user-visible change has a line under `## Unreleased` in `CHANGELOG.md`, written for testers
- [ ] No vendored file, and nothing under `.github/workflows/`, is changed
- [ ] Every commit is signed off (`git commit -s`, the Developer Certificate of Origin)

See [CONTRIBUTING.md](../CONTRIBUTING.md).
