// Until an SSOJet SDK release that package.json asks for is on npm, build it
// from its GitHub repository and install that instead. Once the release is
// published this does nothing, and CI tests exactly what users install.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SDKS = {
  '@ssojet/react': { repo: 'ssojet-react', dir: '.' },
  '@ssojet/hono': { repo: 'ssojet-hono', dir: 'packages/hono' },
  '@ssojet/nestjs': { repo: 'ssojet-nestjs', dir: '.' },
  '@ssojet/angular': { repo: 'ssojet-angular', dir: '.' },
}

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' },
  }).trim()

function published(name, range) {
  try {
    return run('npm', ['view', `${name}@${range}`, 'version']) !== ''
  } catch {
    return false // not on npm at all
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const work = resolve('.sdks')

for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
  const sdk = SDKS[name]
  if (!sdk || range.startsWith('file:')) continue
  if (published(name, range)) {
    console.log(`${name}@${range}: on npm`)
    continue
  }
  console.log(`${name}@${range}: not on npm yet, building ssojet/${sdk.repo} from main`)
  mkdirSync(work, { recursive: true })
  const clone = join(work, sdk.repo)
  if (!existsSync(clone)) {
    run('git', ['clone', '--depth', '1', `https://github.com/ssojet/${sdk.repo}.git`, clone])
  }
  run('corepack', ['pnpm', 'install', '--frozen-lockfile'], clone)
  const dir = join(clone, sdk.dir)
  run('corepack', ['pnpm', 'run', 'build'], dir)
  const tgz = run('npm', ['pack', '--silent', '--pack-destination', work], dir).split('\n').pop()
  run('npm', ['pkg', 'set', `dependencies.${name}=file:.sdks/${tgz}`])
  console.log(`${name}: using .sdks/${tgz}`)
}
