import { HttpClient, type HttpErrorResponse } from '@angular/common/http'
import { Component, computed, inject, signal } from '@angular/core'
import { SSOJetAuthService } from '@ssojet/angular'
import { firstValueFrom } from 'rxjs'

interface Org {
  id: string
  name: string
  displayName: string
  isAdmin: boolean
}
interface Member {
  id: string
  email: string | null
  name: string | null
  status: string
  roles: string[]
}
interface Role {
  id: string
  name: string
}
interface Invitation {
  id: string
  email: string
  roles: string[]
}

const MESSAGES: Record<string, string> = {
  invalid_email: 'Enter a valid email address.',
  invalid_name: 'Use 3–50 lowercase letters, numbers or dashes.',
  invalid_role_id: 'Choose a role.',
  already_member: 'That person is already a member.',
  last_owner: 'An organization must keep at least one owner.',
  owner_only: 'Only an owner can remove another owner.',
  name_taken: 'That organization name is taken.',
  domain_taken: 'Your email domain already belongs to another organization.',
  no_email_domain: 'Your account has no email address.',
  rate_limited: 'Too many requests. Try again in a moment.',
  forbidden: 'Only owners and admins can manage this organization.',
}

function messageOf(e: unknown): string {
  const err = e as HttpErrorResponse
  const code = (err?.error as { error?: string } | null)?.error
  return (code && MESSAGES[code]) || 'Something went wrong. Try again.'
}

@Component({
  selector: 'app-team',
  template: `
    <h1>Team</h1>

    @if (orgs() === null) {
      <p class="muted">Loading…</p>
    } @else {
      @if (orgs()!.length > 0) {
        <label class="row">
          Organization
          <select data-testid="org-select" (change)="select($any($event.target).value)">
            @for (o of orgs(); track o.id) {
              <option [value]="o.id" [selected]="o.id === current()?.id">{{ o.displayName }}</option>
            }
          </select>
        </label>
      } @else {
        <p class="muted">You are not in an organization yet.</p>
      }

      <details class="card" [open]="orgs()!.length === 0">
        <summary>New organization</summary>
        <form (submit)="createOrg($event, orgName.value, orgDisplay.value)">
          <input #orgName name="name" placeholder="Short name, e.g. acme" required data-testid="org-name" />
          <input #orgDisplay name="displayName" placeholder="Display name, e.g. Acme Inc" data-testid="org-display" />
          <button type="submit" [disabled]="busy()">Create</button>
        </form>
        <p class="muted small">Your email domain is added to it, and you become its owner.</p>
      </details>
    }

    @if (message(); as m) {
      <p class="error" role="alert" data-testid="team-error">{{ m }}</p>
    }
    @if (notice(); as n) {
      <p class="ok" role="status" data-testid="team-notice">{{ n }}</p>
    }

    @if (current(); as org) {
      @if (!org.isAdmin) {
        <p class="muted" data-testid="not-admin">You are a member of {{ org.displayName }}. Only owners and admins can manage it.</p>
      } @else {
        <section class="card">
          <h2>Invite someone</h2>
          <form class="inline" (submit)="invite($event, inviteEmail, inviteRole.value)">
            <input #inviteEmail type="email" name="email" placeholder="name@company.com" required data-testid="invite-email" />
            <select #inviteRole name="role" data-testid="invite-role">
              @for (r of roles(); track r.id) {
                <option [value]="r.id" [selected]="r.name.toLowerCase() === 'member'">{{ r.name }}</option>
              }
            </select>
            <button type="submit" [disabled]="busy()">Send invitation</button>
          </form>
        </section>

        <section class="card">
          <h2>Members</h2>
          <table data-testid="members">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
            <tbody>
              @for (m of members(); track m.id) {
                <tr>
                  <td>{{ m.name ?? '—' }}</td>
                  <td>{{ m.email }}</td>
                  <td>{{ m.roles.join(', ') || '—' }}</td>
                  <td>{{ m.status }}</td>
                  <td class="actions">
                    @if (m.id !== auth.user()?.sub) {
                      @if (confirmRemove() === m.id) {
                        <button type="button" class="danger" (click)="remove(m)">Confirm</button>
                        <button type="button" class="ghost" (click)="confirmRemove.set(null)">Cancel</button>
                      } @else {
                        <button type="button" class="ghost" (click)="confirmRemove.set(m.id)">Remove</button>
                      }
                    } @else {
                      <span class="muted">You</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>

        <section class="card">
          <h2>Pending invitations</h2>
          @if (invitations().length === 0) {
            <p class="muted">No pending invitations.</p>
          } @else {
            <table data-testid="invitations">
              <thead><tr><th>Email</th><th>Role</th><th></th></tr></thead>
              <tbody>
                @for (i of invitations(); track i.id) {
                  <tr>
                    <td>{{ i.email }}</td>
                    <td>{{ i.roles.join(', ') }}</td>
                    <td class="actions">
                      <button type="button" class="ghost" (click)="resend(i)">Resend</button>
                      <button type="button" class="ghost" (click)="revoke(i)">Revoke</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </section>
      }
    }
  `,
})
export class Team {
  protected readonly auth = inject(SSOJetAuthService)
  private readonly http = inject(HttpClient)

  protected readonly orgs = signal<Org[] | null>(null)
  private readonly selectedId = signal<string | null>(null)
  protected readonly current = computed(() => {
    const list = this.orgs() ?? []
    return list.find((o) => o.id === this.selectedId()) ?? list[0] ?? null
  })
  protected readonly members = signal<Member[]>([])
  protected readonly roles = signal<Role[]>([])
  protected readonly invitations = signal<Invitation[]>([])
  protected readonly message = signal<string | null>(null)
  protected readonly notice = signal<string | null>(null)
  protected readonly busy = signal(false)
  protected readonly confirmRemove = signal<string | null>(null)

  constructor() {
    void this.loadOrgs()
  }

  private base(): string {
    return `/api/orgs/${this.current()!.id}`
  }

  private async run(work: () => Promise<void>, success?: string) {
    this.message.set(null)
    this.notice.set(null)
    this.busy.set(true)
    try {
      await work()
      if (success) this.notice.set(success)
    } catch (e) {
      this.message.set(messageOf(e))
    } finally {
      this.busy.set(false)
    }
  }

  private async loadOrgs(selectId?: string) {
    await this.run(async () => {
      const list = await firstValueFrom(this.http.get<Org[]>('/api/orgs'))
      this.orgs.set(list)
      if (selectId) this.selectedId.set(selectId)
      await this.loadTeam()
    })
    if (this.orgs() === null) this.orgs.set([])
  }

  private async loadTeam() {
    const org = this.current()
    this.members.set([])
    this.invitations.set([])
    if (!org?.isAdmin) return
    const [members, roles, invitations] = await Promise.all([
      firstValueFrom(this.http.get<Member[]>(`${this.base()}/members`)),
      firstValueFrom(this.http.get<Role[]>(`${this.base()}/roles`)),
      firstValueFrom(this.http.get<Invitation[]>(`${this.base()}/invitations`)),
    ])
    this.members.set(members)
    this.roles.set(roles)
    this.invitations.set(invitations)
  }

  protected select(id: string) {
    this.selectedId.set(id)
    this.confirmRemove.set(null)
    void this.run(() => this.loadTeam())
  }

  protected createOrg(event: Event, name: string, displayName: string) {
    event.preventDefault()
    void this.run(async () => {
      const org = await firstValueFrom(this.http.post<Org>('/api/orgs', { name, displayName }))
      await this.loadOrgs(org.id)
    }, 'Organization created.')
  }

  protected invite(event: Event, emailInput: HTMLInputElement, roleId: string) {
    event.preventDefault()
    const email = emailInput.value
    void this.run(async () => {
      const res = await firstValueFrom(
        this.http.post<{ email: string; emailSent: boolean }>(`${this.base()}/invitations`, { email, roleId }),
      )
      // Clear only the email: resetting the form would jump the role to the first one (Owner).
      emailInput.value = ''
      this.notice.set(res.emailSent ? `Invitation sent to ${res.email}.` : `Invitation created for ${res.email}.`)
      this.invitations.set(await firstValueFrom(this.http.get<Invitation[]>(`${this.base()}/invitations`)))
    })
  }

  protected remove(m: Member) {
    void this.run(async () => {
      await firstValueFrom(this.http.delete(`${this.base()}/members/${m.id}`))
      this.confirmRemove.set(null)
      await this.loadTeam()
    }, `${m.email ?? 'Member'} was removed.`)
  }

  protected resend(i: Invitation) {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`${this.base()}/invitations/${i.id}/resend`, {}))
    }, `Invitation sent again to ${i.email}.`)
  }

  protected revoke(i: Invitation) {
    void this.run(async () => {
      await firstValueFrom(this.http.delete(`${this.base()}/invitations/${i.id}`))
      this.invitations.update((list) => list.filter((x) => x.id !== i.id))
    }, `Invitation for ${i.email} revoked.`)
  }
}
