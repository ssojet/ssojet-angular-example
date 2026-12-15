import { createHash } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

/**
 * A stand-in for SSOJet, for the end-to-end tests only. It answers the
 * server-side calls @ssojet/nestjs makes (discovery, JWKS, token) by replacing
 * fetch in the NestJS process. The browser half, the /authorize redirect, is
 * answered by Playwright (see login.spec.ts).
 *
 * It checks what a real provider checks, so a test that passes proves the
 * backend sent them: the client credentials, the PKCE verifier against the
 * challenge from /authorize, and the redirect URI.
 */
export const IDP_DOMAIN = 'e2e-idp.test'
export const ISSUER = `https://${IDP_DOMAIN}/`
export const CLIENT_ID = 'e2e-client'
export const CLIENT_SECRET = 'e2e-client-secret'
export const USER: MockUser = {
  sub: '64b0000000000000000000a1',
  email: 'ada@acme.test',
  name: 'Ada Lovelace',
  tenant_id: 'acme',
}

export interface MockUser {
  sub: string
  email: string
  name: string
  tenant_id: string
}

/** What the browser-side mock packs into the authorization code. */
export interface CodePayload {
  nonce: string
  challenge: string
  redirectUri: string
  /** Who signed in; defaults to USER. */
  user?: MockUser
}

export function encodeCode(p: CodePayload): string {
  return Buffer.from(JSON.stringify(p)).toString('base64url')
}

export interface MockIdpOptions {
  /** Where the browser is sent to sign in. Default: the provider's own (unreachable) URL. */
  authorizationEndpoint?: string
}

export async function installMockIdp(options: MockIdpOptions = {}): Promise<void> {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'RS256', use: 'sig' }
  const used = new Set<string>()
  const real = globalThis.fetch

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    if (url.host !== IDP_DOMAIN) return real(input, init)
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

    if (url.pathname === '/.well-known/openid-configuration') {
      return json({
        issuer: ISSUER,
        authorization_endpoint: options.authorizationEndpoint ?? `${ISSUER}oauth2/authorize`,
        token_endpoint: `${ISSUER}oauth2/token`,
        jwks_uri: `${ISSUER}.well-known/jwks.json`,
      })
    }
    if (url.pathname === '/.well-known/jwks.json') return json({ keys: [jwk] })
    if (url.pathname === '/oauth2/token') {
      const form = new URLSearchParams(String(init?.body ?? ''))
      const basic = new Headers(init?.headers).get('authorization')
      const [id, secret] = basic
        ? Buffer.from(basic.replace(/^Basic /, ''), 'base64').toString().split(':')
        : [form.get('client_id'), form.get('client_secret')]
      if (id !== CLIENT_ID || secret !== CLIENT_SECRET) return json({ error: 'invalid_client' }, 401)
      if (form.get('grant_type') !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400)

      const code = form.get('code') ?? ''
      if (used.has(code)) return json({ error: 'invalid_grant', error_description: 'code reused' }, 400)
      used.add(code)
      let payload: CodePayload
      try {
        payload = JSON.parse(Buffer.from(code, 'base64url').toString())
      } catch {
        return json({ error: 'invalid_grant' }, 400)
      }
      const verifier = form.get('code_verifier') ?? ''
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      if (!verifier || challenge !== payload.challenge) {
        return json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400)
      }
      if (form.get('redirect_uri') !== payload.redirectUri) {
        return json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, 400)
      }

      const now = Math.floor(Date.now() / 1000)
      const user = payload.user ?? USER
      const idToken = await new SignJWT({ ...user, nonce: payload.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'e2e' })
        .setIssuer(ISSUER)
        .setAudience(CLIENT_ID)
        .setSubject(user.sub)
        .setIssuedAt(now)
        .setExpirationTime(now + 3600)
        .sign(privateKey)
      return json({
        access_token: 'e2e-ACCESS-TOKEN-must-not-reach-the-browser',
        refresh_token: 'e2e-REFRESH-TOKEN-must-not-reach-the-browser',
        id_token: idToken,
        token_type: 'Bearer',
        expires_in: 3600,
      })
    }
    return json({ error: 'not_found' }, 404)
  }) as typeof fetch
}
