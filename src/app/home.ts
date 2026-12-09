import { Component, inject, signal } from '@angular/core'
import { isLoginLoopDetected, SSOJetAuthService } from '@ssojet/angular'

@Component({
  selector: 'app-home',
  template: `
    @if (auth.isAuthenticated()) {
      <h1>Welcome back, {{ auth.user()?.name }}</h1>
    } @else {
      <h1>Sign in to Acme Portal</h1>
      @if (loginLoop) {
        <p class="error" role="alert">
          Sign-in did not complete. Your browser may be blocking cookies for this site.
        </p>
      }
      <form (submit)="continueWithEmail($event)">
        <label for="email">Work email</label>
        <input id="email" type="email" autocomplete="email" required
               [value]="email()" (input)="email.set($any($event.target).value)" />
        <button type="submit">Continue</button>
      </form>
      <p class="muted">Your company's identity provider is found from your email domain.</p>
    }
  `,
})
export class Home {
  protected readonly auth = inject(SSOJetAuthService)
  protected readonly email = signal('')
  protected readonly loginLoop = isLoginLoopDetected()

  continueWithEmail(event: Event) {
    event.preventDefault()
    this.auth.login({ loginHint: this.email().trim(), returnTo: '/dashboard' })
  }
}
