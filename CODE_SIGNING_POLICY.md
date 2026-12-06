# Code Signing Policy

This document describes the code signing policy for **Hi0** (`https://github.com/Rowtion/hi0`), an open-source Universal Agent App Runtime licensed under Apache-2.0.

## Attribution

Free code signing for Windows binaries is provided by [SignPath.io](https://about.signpath.io/), with certificates issued by the [SignPath Foundation](https://signpath.org/).

## Build Provenance & Signing Scope

- **Automated CI-only builds**: All signed Windows binaries (`Hi0.exe`, `Hi0Setup.exe`, and release installers `Hi0-*-win-*-setup.exe`) are compiled and packaged exclusively from the public repository [`Rowtion/hi0`](https://github.com/Rowtion/hi0) using GitHub-hosted runners via [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml).
- **No proprietary components**: Every component authored by the Hi0 project is open source under the [Apache-2.0](LICENSE) license. Third-party open-source dependencies and bundled runtimes are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Verification before release**: Signed release artifacts undergo automated typechecking, unit tests (TypeScript, Python, and Rust), installer E2E smoke tests, and SHA-256 manifest publication (`https://dl.hi0.app/releases/latest.json`).

## Team Roles & Approval

- **Committers & Reviewers**: Changes to `main` are authored and reviewed by repository maintainers on GitHub with Multi-Factor Authentication (MFA) enabled.
- **Signing Approvers**: Only designated repository maintainers with MFA enabled on both GitHub and SignPath may approve release signing requests.

## Privacy Policy

Hi0 is a local-first desktop runtime. It does not collect telemetry, analytics, or personal data from users' machines, and never transmits workspace files or credentials to external servers without explicit user action.
