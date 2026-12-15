import { Component, inject } from '@angular/core'
import { RouterLink, RouterOutlet } from '@angular/router'
import { SSOJetAuthService } from '@ssojet/angular'

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  template: `
    <header>
      <a routerLink="/" class="brand">Acme Portal</a>
      <nav>
        <a routerLink="/">Home</a>
        <a routerLink="/dashboard">Dashboard</a>
        <a routerLink="/team">Team</a>
      </nav>
      <div class="account">
        @if (auth.isLoading()) {
          <span class="muted">Checking session…</span>
        } @else if (auth.isAuthenticated()) {
          <span data-testid="header-email">{{ auth.user()?.email }}</span>
          <button type="button" (click)="auth.logout()">Log out</button>
        } @else {
          <button type="button" (click)="auth.login({ returnTo: '/dashboard' })">Log in with SSO</button>
        }
      </div>
    </header>
    @if (auth.error(); as error) {
      <p class="error" role="alert">Could not reach the API ({{ error.code }}).</p>
    }
    <main><router-outlet /></main>
  `,
})
export class App {
  protected readonly auth = inject(SSOJetAuthService)
}
