# Security and privacy vulnerability reporting

Keeping people who use [Be myself](https://bemyself.uk/) safe and protecting their privacy is a core priority of this project.

## How to report a vulnerability privately

**Please do not open a public GitHub issue for a security or privacy vulnerability.** Public issues can be read by anyone straight away, before a fix is live.

Instead, report it privately through GitHub's security advisory form:

- [Report a vulnerability privately](https://github.com/be-myself-uk/planner/security/advisories/new)

Leave out any real personal details, and never paste a link to a real personal action plan, because plan links hold unencrypted answers. If you need to share a link to demonstrate a bug, create one using made-up test answers.

## What to report here

Use private vulnerability reporting for issues such as:

- Cross-site scripting (XSS), Content Security Policy bypasses, or unsafe handling of shared plan links (`#p=`, `?p=`, or `?goal=`)
- Unexpected network requests, referrer leaks, or data leaving the browser
- Shared-device privacy leaks (for example, saved data surviving `Delete all saved data`, data written while saving is turned off, or Quick exit failing to hide the page)
- GitHub Actions workflow or supply-chain vulnerabilities in this repository

For broken links or changes to UK or Irish government processes, please [open a normal issue](https://github.com/be-myself-uk/planner/issues/new/choose) instead.

## Scope

Only the latest version of the planner on the `main` branch and the live site at `https://bemyself.uk/` are supported.