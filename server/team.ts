import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common'
import {
  CurrentUser,
  ManagementApiError,
  SSOJetAuthGuard,
  SSOJetManagement,
  SSOJetTenantAdminGuard,
  type UserClaims,
} from '@ssojet/nestjs'

/**
 * Organizations, members and invitations through the SSOJet Management API.
 *
 * The browser never sees the management token or an invitation link. Every
 * route that changes an organization is behind SSOJetTenantAdminGuard, which
 * checks live that the signed-in user is an owner or admin of it.
 */

const ID = /^[0-9a-f]{24}$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/
const NAME = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/
/** SSOJet's owner-only rule (tenantOwnerRoles). */
const OWNER_ROLES = new Set(['owner', 'sys_owner'])

function requireId(value: unknown, what: string): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new BadRequestException({ error: `invalid_${what}` })
  return value
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Turns a Management API failure into an answer that is safe to show. */
async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (err instanceof HttpException) throw err
    if (err instanceof ManagementApiError) {
      if (err.code === 'last_owner') throw new ConflictException({ error: 'last_owner' })
      if (err.code === 'user_already_exists') throw new ConflictException({ error: 'already_member' })
      if (err.code === 'tenant_already_exists') throw new ConflictException({ error: 'name_taken' })
      if (err.code === 'tenant_domain_already_exists') throw new ConflictException({ error: 'domain_taken' })
      if (err.code === 'rate_limited') throw new HttpException({ error: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS)
      if (err.status === 404) throw new HttpException({ error: 'not_found' }, HttpStatus.NOT_FOUND)
    }
    // Nothing from SSOJet's error text reaches the browser.
    console.error('SSOJet Management API error:', err instanceof Error ? err.message : err)
    throw new HttpException({ error: 'management_api_error' }, HttpStatus.BAD_GATEWAY)
  }
}

@Controller('api/orgs')
@UseGuards(SSOJetAuthGuard)
export class OrgsController {
  constructor(@Inject(SSOJetManagement) private readonly management: SSOJetManagement) {}

  /** The signed-in user's organizations, and whether they may manage each. */
  @Get()
  async mine(@CurrentUser() user: UserClaims) {
    if (!ID.test(user.sub)) return []
    return call(async () => {
      const tenants = await this.management.listUserTenants(user.sub)
      return Promise.all(
        // This list has no display names; each organization's own record does.
        tenants.map(async (t) => {
          const [full, isAdmin] = await Promise.all([
            this.management.getTenant(t.id),
            this.management.isTenantAdmin(t.id, user.sub),
          ])
          return { id: t.id, name: t.name, displayName: full.displayName ?? t.name, isAdmin }
        }),
      )
    })
  }

  /**
   * Creates an organization owned by the signed-in user. Its email domain is
   * the user's own: SSOJet routes sign-in by domain, so letting a user claim
   * any domain would let them capture other companies' logins.
   */
  @Post()
  async create(@CurrentUser() user: UserClaims, @Body() body: { name?: unknown; displayName?: unknown }) {
    if (!ID.test(user.sub)) throw new ForbiddenException({ error: 'forbidden' })
    const name = text(body?.name, 50).toLowerCase()
    if (!NAME.test(name)) throw new BadRequestException({ error: 'invalid_name' })
    const email = typeof user.email === 'string' ? user.email.toLowerCase() : ''
    const domain = email.split('@')[1]
    if (!domain) throw new BadRequestException({ error: 'no_email_domain' })
    const tenant = await call(() =>
      this.management.createTenant({
        name,
        displayName: text(body?.displayName, 80) || undefined,
        domains: [domain],
        ownerUserIds: [user.sub],
      }),
    )
    return { id: tenant.id, name: tenant.name, displayName: tenant.displayName ?? tenant.name, isAdmin: true }
  }
}

@Controller('api/orgs/:tenantId')
@UseGuards(SSOJetTenantAdminGuard)
export class TeamController {
  constructor(@Inject(SSOJetManagement) private readonly management: SSOJetManagement) {}

  @Get('members')
  async members(@Param('tenantId') tenantId: string) {
    const list = await call(() => this.management.listMembers(tenantId))
    return list.map((m) => ({
      id: m.id,
      email: m.email ?? null,
      name: [m.firstName, m.lastName].filter(Boolean).join(' ') || null,
      status: m.status,
      roles: m.roles.map((r) => r.name),
    }))
  }

  @Delete('members/:userId')
  @HttpCode(204)
  async remove(
    @Param('tenantId') tenantId: string,
    @Param('userId') userId: string,
    @CurrentUser() user: UserClaims,
  ) {
    requireId(userId, 'user_id')
    // Only IDs that are members: SSOJet drops the connection for unknown users.
    const members = await call(() => this.management.listMembers(tenantId))
    const target = members.find((m) => m.id === userId)
    if (!target) throw new HttpException({ error: 'not_found' }, HttpStatus.NOT_FOUND)
    // Admins manage members; only an owner may remove an owner.
    const isOwner = (roles: string[]) => roles.some((r) => OWNER_ROLES.has(r.trim().toLowerCase()))
    const caller = members.find((m) => m.id === user.sub)
    if (isOwner(target.roles.map((r) => r.name)) && !isOwner(caller?.roles.map((r) => r.name) ?? [])) {
      throw new ForbiddenException({ error: 'owner_only' })
    }
    await call(() => this.management.removeMembers(tenantId, [userId]))
  }

  @Get('roles')
  async roles() {
    const roles = await call(() => this.management.listRoles())
    return roles.filter((r) => r.isActive).map((r) => ({ id: r.id, name: r.name }))
  }

  @Get('invitations')
  async invitations(@Param('tenantId') tenantId: string) {
    const { invitations } = await call(() => this.management.listInvitations(tenantId))
    return invitations.map((i) => ({
      id: i.id,
      email: i.email,
      roles: i.roles.map((r) => r.name),
      createdAt: i.createdAt ?? null,
    }))
  }

  @Post('invitations')
  async invite(
    @Param('tenantId') tenantId: string,
    @Body() body: { email?: unknown; roleId?: unknown },
    @CurrentUser() user: UserClaims,
  ) {
    const email = text(body?.email, 254).toLowerCase()
    if (!EMAIL.test(email)) throw new BadRequestException({ error: 'invalid_email' })
    const roleId = requireId(body?.roleId, 'role_id')
    const roles = await call(() => this.management.listRoles())
    if (!roles.some((r) => r.id === roleId && r.isActive)) throw new BadRequestException({ error: 'invalid_role_id' })
    const [firstName, ...rest] = String(user.name ?? '').split(' ')
    const created = await call(() =>
      this.management.inviteMember(tenantId, {
        invitee: { email },
        inviter: { email: String(user.email ?? ''), firstName: firstName || undefined, lastName: rest.join(' ') || undefined },
        roleIds: [roleId],
      }),
    )
    // Not the invitation URL: that is the invitee's secret.
    return { id: created.id, email: created.email, emailSent: created.emailSent }
  }

  @Post('invitations/:invitationId/resend')
  @HttpCode(204)
  async resend(@Param('tenantId') tenantId: string, @Param('invitationId') invitationId: string) {
    requireId(invitationId, 'invitation_id')
    await call(() => this.management.resendInvitation(tenantId, invitationId))
  }

  @Delete('invitations/:invitationId')
  @HttpCode(204)
  async revoke(@Param('tenantId') tenantId: string, @Param('invitationId') invitationId: string) {
    requireId(invitationId, 'invitation_id')
    await call(() => this.management.revokeInvitation(tenantId, invitationId))
  }
}
