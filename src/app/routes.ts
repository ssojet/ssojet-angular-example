import type { Routes } from '@angular/router'
import { ssojetAuthGuard } from '@ssojet/angular'
import { Dashboard } from './dashboard'
import { Home } from './home'
import { Team } from './team'

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'dashboard', component: Dashboard, canActivate: [ssojetAuthGuard] },
  { path: 'team', component: Team, canActivate: [ssojetAuthGuard] },
  { path: '**', redirectTo: '' },
]
