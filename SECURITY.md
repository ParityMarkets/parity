# Security

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: open the **Security** tab of this repository and choose
**Report a vulnerability**. Do not open a public issue for a security problem.

Include the contract or file, what an attacker can do, and the steps or a test that shows it. A Foundry test against
a mainnet fork is the fastest way for us to confirm a report.

## Scope

- Everything in `contracts/src`
- The engine's keepers and API (`engine/`)
- The SDK's transaction builders (`packages/sdk`)

## What we already know

Known limits and the reasoning behind them are written down in `docs/specs/fee.md` (Limits) and
`docs/SECURITY_REVIEW.md`. The review there is internal, not an independent audit.
