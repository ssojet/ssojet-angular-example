import 'reflect-metadata'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Controller, Get, Module, UseGuards } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { CurrentUser, SSOJetAuthGuard, SSOJetModule, type UserClaims } from '@ssojet/nestjs'
import type { NextFunction, Request, Response } from 'express'

@Controller('api')
class ApiController {
  /** An example protected API: only a signed-in user gets an answer. */
  @UseGuards(SSOJetAuthGuard)
  @Get('profile')
  profile(@CurrentUser() user: UserClaims) {
    return {
      sub: user.sub,
      email: user.email ?? null,
      name: user.name ?? null,
      tenant: typeof user.tenant_id === 'string' ? user.tenant_id : null,
    }
  }
}

@Module({
  // Reads SSOJET_DOMAIN, SSOJET_CLIENT_ID, SSOJET_CLIENT_SECRET, APP_BASE_URL
  // and SSOJET_SESSION_ENCRYPTION_KEY, and serves /auth/login, /auth/callback,
  // /auth/logout and /auth/session.
  imports: [SSOJetModule.forRoot()],
  controllers: [ApiController],
})
class AppModule {}

/** Security headers for every response. The CSP allows only this origin. */
function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  next()
}

/**
 * The NestJS app. With `webRoot` (the Angular production build) it also
 * serves the app itself, so browser, /auth and /api share one origin.
 */
export async function createApp(
  webRoot?: string,
  /** Extra routes, registered before the app shell fallback (the demo uses this). */
  configure?: (app: NestExpressApplication) => void,
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn'],
  })
  app.use(securityHeaders)
  configure?.(app)
  if (webRoot && existsSync(webRoot)) {
    app.useStaticAssets(webRoot, { index: false })
    // Angular routes (/dashboard, ...) load the app shell.
    app.use((req: Request, res: Response, next: NextFunction) => {
      const api = req.path.startsWith('/api/') || req.path.startsWith('/auth/')
      if (req.method !== 'GET' || api || !req.accepts('html')) return next()
      res.sendFile(join(webRoot, 'index.html'))
    })
  }
  return app
}
