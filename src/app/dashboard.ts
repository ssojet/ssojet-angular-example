import { HttpClient } from '@angular/common/http'
import { Component, inject, signal } from '@angular/core'
import { SSOJetAuthService } from '@ssojet/angular'

interface Profile {
  sub: string
  email: string | null
  name: string | null
  tenant: string | null
}

@Component({
  selector: 'app-dashboard',
  template: `
    <h1>Dashboard</h1>
    <dl>
      <dt>Name</dt><dd data-testid="user-name">{{ auth.user()?.name }}</dd>
      <dt>Email</dt><dd data-testid="user-email">{{ auth.user()?.email }}</dd>
    </dl>
    <h2>From the protected API</h2>
    @if (profile(); as p) {
      <p data-testid="api-tenant">Tenant: {{ p.tenant }}</p>
    } @else if (apiError()) {
      <p class="error">The API refused: {{ apiError() }}</p>
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
})
export class Dashboard {
  protected readonly auth = inject(SSOJetAuthService)
  protected readonly profile = signal<Profile | null>(null)
  protected readonly apiError = signal<number | null>(null)

  constructor() {
    // Same origin: the session cookie goes with the request automatically.
    inject(HttpClient)
      .get<Profile>('/api/profile')
      .subscribe({
        next: (p) => this.profile.set(p),
        error: (e: { status: number }) => this.apiError.set(e.status),
      })
  }
}
