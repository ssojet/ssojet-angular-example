import { createMockManagement, MGMT_CLIENT_ID, MGMT_CLIENT_SECRET, MGMT_URL } from './mock-management.js'
import { type MockUser, USER } from './mock-idp.js'

/**
 * Sample organizations for the tests and the local preview, served by the
 * mock Management API: Acme (Ada owner, Alan admin, Bob member), Globex
 * (Grace owner), and Ken in no organization.
 */
export const TEAM_USERS = {
  ada: USER,
  bob: { sub: '64b0000000000000000000b2', email: 'bob@acme.test', name: 'Bob Stone', tenant_id: 'acme' },
  grace: { sub: '64b0000000000000000000c3', email: 'grace@globex.test', name: 'Grace Hopper', tenant_id: 'globex' },
  /** An admin (not owner) of Acme. */
  alan: { sub: '64b0000000000000000000d4', email: 'alan@acme.test', name: 'Alan Turing', tenant_id: 'acme' },
  /** In no organization yet. */
  ken: { sub: '64b0000000000000000000e5', email: 'ken@initech.test', name: 'Ken Thompson', tenant_id: '' },
} satisfies Record<string, MockUser>

export const ACME_ID = '64b00000000000000000a0a0'
export const GLOBEX_ID = '64b00000000000000000b0b0'

export function installTeamData() {
  process.env.SSOJET_MANAGEMENT_CLIENT_ID = MGMT_CLIENT_ID
  process.env.SSOJET_MANAGEMENT_CLIENT_SECRET = MGMT_CLIENT_SECRET
  process.env.SSOJET_MANAGEMENT_API_URL = MGMT_URL

  const mock = createMockManagement()
  const { state } = mock
  const [owner, admin, member] = state.roles
  for (const u of Object.values(TEAM_USERS)) {
    const [first, ...rest] = u.name.split(' ')
    state.users.push({ id: u.sub, email: u.email, first_name: first, last_name: rest.join(' ') })
  }
  state.tenants.push(
    { id: ACME_ID, name: 'acme', display_name: 'Acme', domains: ['acme.test'] },
    { id: GLOBEX_ID, name: 'globex', display_name: 'Globex', domains: ['globex.test'] },
  )
  state.memberships.set(ACME_ID, [
    { userId: TEAM_USERS.ada.sub, roleIds: [owner!.id], status: 'active' },
    { userId: TEAM_USERS.bob.sub, roleIds: [member!.id], status: 'active' },
    { userId: TEAM_USERS.alan.sub, roleIds: [admin!.id], status: 'active' },
  ])
  state.memberships.set(GLOBEX_ID, [{ userId: TEAM_USERS.grace.sub, roleIds: [owner!.id], status: 'active' }])
  mock.install()
  return mock
}
