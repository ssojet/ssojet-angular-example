import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { NextFunction, Request, Response } from 'express'
import { createApp } from '../server/app.js'
import { CLIENT_ID, CLIENT_SECRET, encodeCode, IDP_DOMAIN, installMockIdp, type MockUser } from '../e2e/mock-idp.js'

/**
 * Demo mode: the whole example on one port, with no SSOJet account.
 *
 * The real NestJS backend and the real SDKs run unchanged. Only SSOJet is
 * simulated: its server-side endpoints (discovery, token, keys) by the same
 * mock the end-to-end tests use, and its sign-in page by /demo-sso/authorize
 * below, which lets you pick who to sign in as.
 *
 * Never use this for anything but trying the example locally.
 */
const PORT = Number(process.env.DEMO_PORT ?? 4300)
const APP = `http://localhost:${PORT}`
const SIGN_IN = `${APP}/demo-sso/authorize`

process.env.SSOJET_DOMAIN = IDP_DOMAIN
process.env.SSOJET_CLIENT_ID = CLIENT_ID
process.env.SSOJET_CLIENT_SECRET = CLIENT_SECRET
process.env.SSOJET_SESSION_ENCRYPTION_KEY = randomBytes(32).toString('base64url')
process.env.APP_BASE_URL = APP

const USERS: MockUser[] = [
  { sub: 'user-ada', email: 'ada@acme.test', name: 'Ada Lovelace', tenant_id: 'acme' },
  { sub: 'user-grace', email: 'grace@globex.test', name: 'Grace Hopper', tenant_id: 'globex' },
]

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 16px;color:#1a1a2e}
.note{background:#fff7e0;border:1px solid #f0d58a;border-radius:8px;padding:10px 14px;font-size:14px}
a.user{display:block;border:1px solid #ccd;border-radius:8px;padding:12px 16px;margin:10px 0;text-decoration:none;color:inherit}
a.user:hover,a.user.hint{border-color:#4f46e5;background:#f3f2ff}
a.cancel{color:#b00020}
small{color:#556}
table{font-size:13px;border-collapse:collapse;margin-top:8px}td{padding:2px 8px;vertical-align:top;word-break:break-all}
</style></head><body>${body}</body></html>`
}

/** The stand-in for SSOJet's sign-in page. Checks the request like SSOJet does. */
function authorize(req: Request, res: Response) {
  const q = new URLSearchParams(req.originalUrl.split('?')[1] ?? '')
  const redirectUri = q.get('redirect_uri') ?? ''
  const problems = [
    q.get('client_id') !== CLIENT_ID && 'unknown client_id',
    q.get('response_type') !== 'code' && 'response_type must be code',
    q.get('code_challenge_method') !== 'S256' && 'PKCE S256 required',
    !q.get('code_challenge') && 'missing code_challenge',
    !q.get('state') && 'missing state',
    !q.get('nonce') && 'missing nonce',
    redirectUri !== `${APP}/auth/callback` && 'redirect_uri is not registered',
  ].filter(Boolean)
  if (problems.length) {
    res.status(400).type('html').send(page('Bad request', `<h1>Bad sign-in request</h1><p>${esc(problems.join(', '))}</p>`))
    return
  }

  const state = q.get('state')!
  const back = (params: Record<string, string>) => {
    const u = new URL(redirectUri)
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
    u.searchParams.set('state', state)
    return u.toString()
  }
  const hint = (q.get('login_hint') ?? '').toLowerCase()
  const hintDomain = hint.split('@')[1] ?? ''

  const users = USERS.map((user) => {
    const code = encodeCode({ nonce: q.get('nonce')!, challenge: q.get('code_challenge')!, redirectUri, user })
    const match = hintDomain !== '' && user.email.endsWith(`@${hintDomain}`)
    return `<a class="user${match ? ' hint' : ''}" href="${esc(back({ code }))}">
<strong>${esc(user.name)}</strong><br><small>${esc(user.email)} · organization: ${esc(user.tenant_id)}${match ? ' · matches the email you typed' : ''}</small></a>`
  }).join('')

  const shown = ['client_id', 'response_type', 'scope', 'code_challenge_method', 'login_hint', 'redirect_uri']
    .filter((k) => q.has(k))
    .map((k) => `<tr><td>${esc(k)}</td><td>${esc(q.get(k)!)}</td></tr>`)
    .join('')

  res.type('html').send(
    page(
      'Demo sign-in',
      `<p class="note"><strong>Demo mode.</strong> This page stands in for SSOJet and your customer's identity provider. Everything else, Angular, NestJS and both SDKs, is the real code.</p>
<h1>Sign in as</h1>${users}
<p><a class="cancel" href="${esc(back({ error: 'access_denied', error_description: 'The user cancelled' }))}">Cancel (the backend refuses the login safely with a 400 and never shows the provider's error text)</a></p>
<details><summary><small>What the app sent</small></summary><table>${shown}</table></details>`,
    ),
  )
}

const webRoot = resolve('dist/browser')
if (!existsSync(webRoot)) {
  console.error('No Angular build found. Run `npm run demo` (it builds first) or `npm run build`.')
  process.exit(1)
}

await installMockIdp({ authorizationEndpoint: SIGN_IN })
const app = await createApp(webRoot, (a) =>
  a.use('/demo-sso/authorize', (req: Request, res: Response, next: NextFunction) =>
    req.method === 'GET' ? authorize(req, res) : next(),
  ),
)
await app.listen(PORT)
console.log(`\nSSOJet Angular + NestJS example, demo mode\n  Open ${APP}\n  (Sign-in is simulated. For real SSO, see "Run it" in the README.)\n`)
