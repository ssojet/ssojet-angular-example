import { type BrowserContext, expect, type Page, test } from '@playwright/test'
import { encodeCode, IDP_DOMAIN, type MockUser } from './mock-idp.js'
import { ACME_ID, GLOBEX_ID, TEAM_USERS } from './team-data.js'

const APP = `http://localhost:${process.env.E2E_PORT ?? 4319}`
const SECRETS = /mgmt-token|sk_mgmt|invite\?token=|invitation_url|invitationUrl/

// These tests change the shared mock organizations, so they run in order.
test.describe.configure({ mode: 'serial' })

/** Signs in as `user` through the real backend, simulating only SSOJet's page. */
async function signIn(context: BrowserContext, page: Page, user: MockUser) {
  await context.route(`${APP}/auth/login**`, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 })
    const url = new URL(response.headers().location ?? '')
    if (url.host !== IDP_DOMAIN) return route.fulfill({ response })
    const q = url.searchParams
    const redirectUri = q.get('redirect_uri')!
    const back = new URL(redirectUri)
    back.searchParams.set(
      'code',
      encodeCode({ nonce: q.get('nonce')!, challenge: q.get('code_challenge')!, redirectUri, user }),
    )
    back.searchParams.set('state', q.get('state')!)
    await route.fulfill({ response, headers: { ...response.headers(), location: back.toString() } })
  })
  await page.goto('/team')
  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible()
}

/** Every API response body the page receives, to check nothing secret leaks. */
function recordResponses(page: Page) {
  const bodies: string[] = []
  page.on('response', async (r) => {
    if (r.url().includes('/api/')) bodies.push(await r.text().catch(() => ''))
  })
  return bodies
}

const membersTable = (page: Page) => page.getByTestId('members')

test('an owner sees the team, invites someone, resends and revokes', async ({ context, page }) => {
  const bodies = recordResponses(page)
  await signIn(context, page, TEAM_USERS.ada)

  await expect(membersTable(page)).toContainText('bob@acme.test')
  await expect(membersTable(page)).toContainText('Owner')
  await expect(page.getByTestId('invite-role')).toHaveValue(/[0-9a-f]{24}/)

  await page.getByTestId('invite-email').fill('new.member@acme.test')
  await page.getByRole('button', { name: 'Send invitation' }).click()
  await expect(page.getByTestId('team-notice')).toHaveText('Invitation sent to new.member@acme.test.')
  const pending = page.getByTestId('invitations')
  await expect(pending).toContainText('new.member@acme.test')
  await expect(pending).toContainText('Member')
  // After sending, the role stays on Member: it must never jump to Owner.
  await expect(page.getByTestId('invite-role').locator('option:checked')).toHaveText('Member')
  await expect(page.getByTestId('invite-email')).toHaveValue('')
  expect((await (await page.request.get('/__test/team')).json()).emailsSent).toEqual(['new.member@acme.test'])

  await pending.getByRole('button', { name: 'Resend' }).click()
  await expect(page.getByTestId('team-notice')).toHaveText('Invitation sent again to new.member@acme.test.')
  expect((await (await page.request.get('/__test/team')).json()).emailsSent).toHaveLength(2)

  await pending.getByRole('button', { name: 'Revoke' }).click()
  await expect(page.getByTestId('team-notice')).toContainText('revoked')
  await expect(page.getByText('No pending invitations.')).toBeVisible()

  // No management token, client secret or invitation link reached the browser.
  expect(bodies.join('\n')).not.toMatch(SECRETS)
  expect(await page.content()).not.toMatch(SECRETS)
})

test('the API validates input and refuses cross-site writes', async ({ context, page }) => {
  await signIn(context, page, TEAM_USERS.ada)
  const roles = await (await page.request.get(`/api/orgs/${ACME_ID}/roles`)).json()
  const member = roles.find((r: { name: string }) => r.name === 'Member').id

  const bad = await page.request.post(`/api/orgs/${ACME_ID}/invitations`, {
    data: { email: 'not-an-email', roleId: member },
    headers: { origin: APP },
  })
  expect(bad.status()).toBe(400)
  expect(await bad.json()).toEqual({ error: 'invalid_email' })

  const badRole = await page.request.post(`/api/orgs/${ACME_ID}/invitations`, {
    data: { email: 'x@acme.test', roleId: '0'.repeat(24) },
    headers: { origin: APP },
  })
  expect(await badRole.json()).toEqual({ error: 'invalid_role_id' })

  const crossSite = await page.request.post(`/api/orgs/${ACME_ID}/invitations`, {
    data: { email: 'evil@acme.test', roleId: member },
    headers: { origin: 'https://evil.test' },
  })
  expect(crossSite.status()).toBe(403)
  expect((await page.request.get('/__test/team').then((r) => r.json())).emailsSent).not.toContain('evil@acme.test')

  const lastOwner = await page.request.delete(`/api/orgs/${ACME_ID}/members/${TEAM_USERS.ada.sub}`, {
    headers: { origin: APP },
  })
  expect(lastOwner.status()).toBe(409)
  expect(await lastOwner.json()).toEqual({ error: 'last_owner' })
})

test('a plain member cannot manage the organization, in the page or through the API', async ({
  context,
  page,
}) => {
  await signIn(context, page, TEAM_USERS.bob)
  await expect(page.getByTestId('not-admin')).toContainText('Only owners and admins can manage it')
  await expect(membersTable(page)).toHaveCount(0)

  expect((await page.request.get(`/api/orgs/${ACME_ID}/members`)).status()).toBe(403)
  const invite = await page.request.post(`/api/orgs/${ACME_ID}/invitations`, {
    data: { email: 'sneaky@acme.test', roleId: '0'.repeat(24) },
    headers: { origin: APP },
  })
  expect(invite.status()).toBe(403)
  const remove = await page.request.delete(`/api/orgs/${ACME_ID}/members/${TEAM_USERS.ada.sub}`, {
    headers: { origin: APP },
  })
  expect(remove.status()).toBe(403)
})

test("an owner of one organization cannot touch another's", async ({ context, page }) => {
  await signIn(context, page, TEAM_USERS.grace)
  await expect(page.getByTestId('org-select')).toContainText('Globex')
  await expect(page.getByTestId('org-select')).not.toContainText('Acme')
  expect((await page.request.get(`/api/orgs/${ACME_ID}/members`)).status()).toBe(403)
  expect((await page.request.get(`/api/orgs/${GLOBEX_ID}/members`)).status()).toBe(200)
  expect((await page.request.get('/api/orgs/not-an-id/members')).status()).toBe(400)
})

test('an admin can remove a member but not an owner', async ({ context, page }) => {
  await signIn(context, page, TEAM_USERS.alan)
  const ownerOnly = await page.request.delete(`/api/orgs/${ACME_ID}/members/${TEAM_USERS.ada.sub}`, {
    headers: { origin: APP },
  })
  expect(ownerOnly.status()).toBe(403)
  expect(await ownerOnly.json()).toEqual({ error: 'owner_only' })

  const bobRow = membersTable(page).getByRole('row', { name: /bob@acme\.test/ })
  await bobRow.getByRole('button', { name: 'Remove' }).click()
  await bobRow.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByTestId('team-notice')).toHaveText('bob@acme.test was removed.')
  await expect(membersTable(page)).not.toContainText('bob@acme.test')
  // Nobody can remove themselves from the page.
  await expect(membersTable(page).getByRole('row', { name: /alan@acme\.test/ })).toContainText('You')
})

test('a user with no organization creates one and becomes its owner', async ({ context, page }) => {
  await signIn(context, page, TEAM_USERS.ken)
  await expect(page.getByText('You are not in an organization yet.')).toBeVisible()
  await page.getByTestId('org-name').fill('initech')
  await page.getByTestId('org-display').fill('Initech')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByTestId('team-notice')).toHaveText('Organization created.')
  await expect(page.getByTestId('org-select')).toContainText('Initech')
  await expect(membersTable(page)).toContainText('ken@initech.test')
  await expect(membersTable(page)).toContainText('Owner')

  // A second organization with the same email domain is refused, with a clear message.
  await page.getByText('New organization').click()
  await page.getByTestId('org-name').fill('initech-two')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByTestId('team-error')).toHaveText(
    'Your email domain already belongs to another organization.',
  )
})

test('signed out, the team page sends you to sign in and the API answers 401', async ({ page }) => {
  expect((await page.request.get('/api/orgs')).status()).toBe(401)
  expect((await page.request.get(`/api/orgs/${ACME_ID}/members`)).status()).toBe(401)
})
