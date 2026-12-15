# SSOJet Angular example

A complete Angular app with enterprise SSO login:

- **Browser:** Angular 22 with [`@ssojet/angular`](https://github.com/ssojet/ssojet-angular): signals, a route guard, no token in the browser
- **Server:** NestJS 12 with [`@ssojet/nestjs`](https://github.com/ssojet/ssojet-nestjs): login routes, an encrypted `httpOnly` session cookie, a protected API
- **Team page:** organizations, members and invitations through the SSOJet Management API (`SSOJetManagement`, `SSOJetTenantAdminGuard`)

```
Angular  ──cookie──▶  NestJS (/auth/*, /api/*)  ──▶  SSOJet  ──▶  your customer's IdP
```

## Try it in one minute (no SSOJet account)

```bash
node scripts/use-unreleased-sdks.mjs   # only until the SDKs are on npm: builds them from GitHub
npm install
npm run demo                           # then open http://localhost:4300
```

Demo mode runs the real Angular app, the real NestJS backend and both SDKs, and simulates only SSOJet: a local sign-in page (`/sso/authorize`) lets you pick who to sign in as, or cancel. Try the login, the protected dashboard, the `/api/profile` call, logout, and typing `grace@globex.test` on the home page to see routing by email. On the Team page, sign in as Ada (owner of Acme) to invite, resend, revoke and remove; as Bob (a plain member) to see that only owners and admins can manage; as Ken (no organization) to create one. The code is in `demo/server.ts`; never deploy it.

## Run it

1. In the SSOJet dashboard, create an application and add the redirect URI `http://localhost:4200/auth/callback`.
2. Configure and start:

   ```bash
   cp .env.example .env   # fill in the domain, client ID, secret and a session key
   npm install
   npm run dev            # Angular on :4200, NestJS on :3000
   ```

3. Open http://localhost:4200 and log in with SSO, or enter a work email to be routed to that company's identity provider.

`ng serve` proxies `/auth` and `/api` to NestJS (`proxy.conf.json`), so the browser sees one origin and the session cookie is first-party.

## Team page

`/team` manages the signed-in user's organizations with the SSOJet Management API. Set `SSOJET_MANAGEMENT_CLIENT_ID` and `SSOJET_MANAGEMENT_CLIENT_SECRET` (a machine-to-machine application) to enable it.

- See your organizations, or create one: you become its owner and your email domain is added to it. A user cannot claim another company's domain, since SSOJet routes sign-in by domain.
- Invite by email with a role, see pending invitations, resend or revoke them.
- See members with their roles, and remove them. Only an owner can remove an owner, and SSOJet keeps at least one owner.

Every change goes through `SSOJetTenantAdminGuard`, which checks live that the user is an active owner or admin of that organization. Plain members get a read-only message and 403 from the API. The management token and invitation links never reach the browser, and API writes from another site are refused (`server/app.ts`). The code is in `server/team.ts` and `src/app/team.ts`.

## Production

```bash
npm run build   # Angular production build into dist/browser
npm start       # NestJS serves the app, /auth and /api on PORT
```

Set `APP_BASE_URL` to the public URL and add `APP_BASE_URL` + `/auth/callback` as a redirect URI in SSOJet.

The server sends a strict Content Security Policy (`script-src 'self'`). The build turns off Angular's inline critical CSS (`inlineCritical: false` in `angular.json`), because it loads styles with an inline script that such a policy blocks.

## What's where

| File | |
|---|---|
| `src/main.ts` | `provideSSOJet()` |
| `src/app/app.ts` | Login and logout buttons from the auth signals |
| `src/app/routes.ts` | `ssojetAuthGuard` on `/dashboard` |
| `src/app/home.ts` | Email form: `login({ loginHint })` |
| `src/app/dashboard.ts` | The user, and a call to the protected API |
| `server/app.ts` | `SSOJetModule.forRoot()`, `SSOJetAuthGuard` on `/api/profile`, security headers, same-origin writes |
| `server/team.ts` | Organizations, members and invitations: `SSOJetManagement`, `SSOJetTenantAdminGuard` |
| `src/app/team.ts` | The Team page |

## Tests

```bash
npx playwright install chromium
npm run test:e2e
```

24 browser tests run the production build against a mock SSOJet that checks what the real one checks (client credentials, PKCE, redirect URI, single-use codes). They cover the full login, logout (also across tabs), reload, routing by email, the protected API, and the security properties: no token in the browser, `httpOnly` cookies, open redirects, forged and replayed callbacks, identity-provider error text, a hostile user name, the Content Security Policy, and no login loop when cookies are refused or the API is down. The Team tests cover inviting, resending, revoking, removing and creating an organization, and that plain members, other organizations' owners, cross-site requests and admins removing owners are all refused, with no token or invitation link in the browser.

## License

MIT
