# Security Policy

## Reporting a Vulnerability

Do **not** open a public issue or discussion for security vulnerabilities.

Submit a private report through GitHub Private Vulnerability Reporting:

https://github.com/xnorpx/keeppeek-card/security/advisories/new

Include these details:

- Affected card release tag and `keeppeek-card.json` SHA-256 digest
- Reproduction steps and impact summary
- Sanitized Lovelace configuration and browser logs (remove all tokens, access keys, and endpoints)

## Scope

This repository distributes the HACS Lovelace card release assets, Agent Skill, and Docker E2E suite for `custom:keeppeek-card`. For vulnerabilities in the KeepPeek NVR server, viewer, or canonical card source code, report them privately on [xnorpx/keeppeek](https://github.com/xnorpx/keeppeek/security/advisories/new).
