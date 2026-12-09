import { resolve } from 'node:path'
import { createApp } from './app.js'

const port = Number(process.env.PORT ?? 3000)
// In development `ng serve` serves the app and proxies /auth and /api here.
// After `npm run build`, this server serves the built app too.
const app = await createApp(resolve('dist/browser'))
await app.listen(port)
console.log(`API on http://localhost:${port}`)
