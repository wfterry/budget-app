# Reverse Proxy and TLS: Deferred Plan

Date: 2026-11-28
Status: Deferred. Not part of the v1 build. Start when the budget app is running on the server.

## Why this is separate

The owner does not have a reverse proxy or a server-side web service running yet. The budget app's design (`2026-11-28-budget-app-design.md`) only needs the app to listen on a port inside the Docker network or on the LAN. Putting HTTPS and a public or private hostname in front of it is a separate decision with its own choices, so it gets its own plan.

## What it will cover

1. **Pick the proxy.** Caddy (automatic HTTPS, simplest config), nginx (most documentation), or Traefik (good if many containers are added later). Default recommendation: Caddy, because it handles certificates with no manual steps and the config is short.
2. **Decide the reach.** Choose one:
   - LAN only, with a private DNS name or a hosts entry. No public exposure. Simplest and safest for financial data.
   - Private remote access through a VPN such as Tailscale or WireGuard. Recommended if the owner wants access away from home.
   - Public internet with TLS. Not recommended for a financial app in v1; it would need rate limiting, stronger login protection, and a careful review first.
3. **TLS certificates.** For LAN only: a private CA or the proxy's internal CA. For a public name: Let's Encrypt through the proxy, which needs a domain and an open port 443.
4. **Config.** One proxy container in the same compose network, forwarding to `budget-app:3000`, with the app's health check at `/api/health` used for proxy upstream checks.
5. **Security headers and limits.** HSTS (only after TLS works), request body size limit to match the upload size for bank files, and no caching of `/api/*`.
6. **Verification.** Log in over HTTPS, upload a sample CSV through the proxy, confirm the cookie is `Secure` and `HttpOnly`, and confirm the app is unreachable on the raw port from outside the host.

## Questions the owner needs to answer before this plan is written

- Will the app be used only at home, or also away from home?
- Does the owner have a domain name they control?
- Is there an existing proxy or VPN on the server already?

## Dependencies

- Budget app milestone 1 (foundation and health check) must exist.
- The session cookie settings in the auth design (`Secure`, `HttpOnly`, `SameSite=Lax`) must be set before this plan is run.
