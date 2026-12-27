// The step itself: ask two questions at once, wait two seconds at most, name one Mac.
// Whatever goes wrong, the build gets the first Mac on its list, and this step never fails.
import { appendFileSync } from 'node:fs'
import { pick } from './pick.mjs'

const COUNT = 'https://roomier.dev/mac/github-macos-runners.json?from=action'

const env = process.env
const input = name => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim()
const list = name => input(name).split(/[\s,]+/).filter(Boolean)
const signal = AbortSignal.timeout(Number(env.PICK_PATIENCE ?? 2000)) // PICK_PATIENCE and PICK_COUNT are for the tests

async function json(url, headers = {}) {
  const answer = await fetch(url, { headers, signal })
  if (!answer.ok) throw new Error(`${answer.status}`)
  return answer.json()
}

/** The same file for everyone. Nothing about you goes along: no repository, no name, no list of Macs. */
const count = () => json(env.PICK_COUNT ?? COUNT).catch(() => undefined)

/** Your token goes to GitHub and nowhere else. It asks for the runners of this repository, then for those of its organization. */
async function ownMac() {
  const labels = list('own'), [label] = labels, token = input('own-token')
  if (!label) return undefined
  if (labels.length > 1) return { label, state: 'several' }
  if (!token) return { label, state: 'no token' }
  const api = env.GITHUB_API_URL ?? 'https://api.github.com', repository = env.GITHUB_REPOSITORY ?? ''
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'pick-a-free-mac' }
  const lists = await Promise.all([`repos/${repository}`, `orgs/${repository.split('/')[0]}`].map(where =>
    json(`${api}/${where}/actions/runners?per_page=100`, headers).then(found => found.runners ?? [], () => undefined)))
  if (lists.every(found => !found)) return { label, state: 'silent' }
  const mine = lists.flatMap(found => found ?? []).filter(runner => runner.labels.some(its => its.name.toLowerCase() === label.toLowerCase()))
  if (!mine.length) return { label, state: 'missing' }
  if (mine.some(runner => !/^(mac|osx|darwin)/i.test(runner.os))) return { label, state: 'mixed' }
  const online = mine.filter(runner => runner.status === 'online')
  return { label, state: online.some(runner => !runner.busy) ? 'free' : online.length ? 'busy' : 'off' }
}

const macs = list('macs')
const [counted, mine] = await Promise.all([macs.length > 1 ? count() : undefined, ownMac().catch(() => ({ label: list('own')[0], state: 'silent' }))])
const { mac, why } = pick(macs, counted, Date.now(), mine)
if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `mac=${mac}\nwhy=${why}\n`)
console.log(why)
process.exit(0) // a connection that still hangs mustn't hold up the build
