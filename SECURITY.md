# Security policy

## Reporting a vulnerability

Do not publish exploit details, credentials, personal data, or proof-of-concept attacks in public issues or pull requests. Report suspected vulnerabilities privately to the repository owner through GitHub's private vulnerability reporting or another private channel already agreed with the project maintainers.

Include the affected URL or component, impact, reproduction steps, and the minimum evidence needed to validate the issue. Never include real user passwords, access tokens, service-role keys, or production personal data.

## Production security baseline

- Keep Supabase secret/service-role keys and database credentials only in server-side Vercel environment variables. Never use VITE_, NEXT_PUBLIC_, or other browser-exposed prefixes for secrets.
- Require multi-factor authentication on GitHub, Vercel, Supabase, and the email provider accounts.
- Keep production Storage buckets private. Grant access only through authenticated server routes and validate file type, size, and file contents.
- Keep Row Level Security enabled on exposed Supabase tables. Do not add broad anon or authenticated policies.
- Use least-privilege roles, short-lived sessions, revocation on logout, and server-side authorization checks on every protected route.
- Review dependency alerts, deployment logs, database backups, and access logs regularly.
- Do not deploy unreviewed changes directly to production. Run tests and inspect the pull request before merging.
- Rotate any credential that may have been exposed. Do not paste secrets into chat, issues, commits, or screenshots.

## Safeguards verified in the current server code

- Helmet security headers are enabled, but the Helmet Content Security Policy is explicitly disabled with `contentSecurityPolicy: false`. A CSP is therefore **not** an active safeguard in this version.
- A rate limit is applied to `/api/v1/auth`: 20 requests per 15 minutes per client key. A global API rate limit was **not** found in the audited server entry point.
- Cache behavior is route-specific. Some sensitive responses set `Cache-Control: private, no-store`, while public university catalog responses are intentionally cached for five minutes. Do not describe all versioned API responses as globally `no-store`.
- These are code-level observations, not a substitute for a deployed-environment security test. Recheck the deployed configuration before relying on them.

## Security work not yet approved

Do not enable a global Content Security Policy or global rate limit without a separate compatibility review. A CSP must account for the app's authentication, Neon real-time connections, document previews, and required external resources. Rate-limit thresholds must account for shared university networks and low-connectivity users.