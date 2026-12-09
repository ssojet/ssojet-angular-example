import { resolve } from 'node:path'
import { createApp } from '../server/app.js'
import { CLIENT_ID, CLIENT_SECRET, IDP_DOMAIN, installMockIdp } from './mock-idp.js'

// The real NestJS backend serving the Angular production build, pointed at
// the mock identity provider. Test-only values, on its own port.
const PORT = Number(process.env.E2E_PORT ?? 4319)
process.env.SSOJET_DOMAIN = IDP_DOMAIN
process.env.SSOJET_CLIENT_ID = CLIENT_ID
process.env.SSOJET_CLIENT_SECRET = CLIENT_SECRET
process.env.SSOJET_SESSION_ENCRYPTION_KEY = 'e2e-session-key-0123456789abcdef-0123456789'
process.env.APP_BASE_URL = `http://localhost:${PORT}`

await installMockIdp()
const app = await createApp(resolve('dist/browser'))
await app.listen(PORT)
console.log(`e2e app ready on ${PORT}`)
