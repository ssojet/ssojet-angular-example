import { provideHttpClient } from '@angular/common/http'
import { provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { provideRouter } from '@angular/router'
import { provideSSOJet } from '@ssojet/angular'
import { App } from './app/app'
import { routes } from './app/routes'

bootstrapApplication(App, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(),
    // The NestJS backend is on the same origin (proxied in development).
    provideSSOJet(),
  ],
}).catch((err) => console.error(err))
