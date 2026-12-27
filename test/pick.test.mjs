// node --test. Runs the step the way GitHub does, against a stand-in for both servers on this computer.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { pick } from '../pick.mjs'

const now = Date.parse('2026-12-26T21:06:00Z')
const row = (quick, later = 0, none = 0, waiting = 0) => ({ within_2_minutes: quick, later, none, waiting_now: waiting })
const count = (apple, intel, day = [], at = now - 60_000) => ({ counted_at: new Date(at).toISOString(), apple_chip: apple, intel, by_name_last_24_hours: day })
const both = ['macos-26', 'macos-26-intel']
const short = count(row(104, 28, 19, 4), row(62, 6))

test('it switches when another Mac on the list clearly starts sooner', () => {
  assert.deepEqual(pick(both, short, now), { mac: 'macos-26-intel', why: 'macos-26-intel: 62 of the last 68 builds that asked for Intel got a Mac within two minutes, but only 104 of the last 155 builds that asked for Apple silicon.' })
  assert.equal(pick(['macos-26-intel', 'macos-26'], count(row(95, 3, 1), row(10, 20, 9)), now).mac, 'macos-26', 'the other way round, too')
})

test('a quiet hour: too few Intel builds lately, so it goes by the last day', () => {
  // What was counted on December 27, 2026 at 01:45 UTC.
  const day = [{ runs_on: 'macos-latest', ...row(210, 43, 40, 1) }, { runs_on: 'macos-15-intel', ...row(104, 13) }, { runs_on: 'macos-26-intel', ...row(43, 5) }]
  const did = pick(both, count(row(13, 2, 0, 5), row(2), day), now)
  assert.equal(did.mac, 'macos-26-intel')
  assert.match(did.why, /^macos-26-intel: 147 of 165 builds in the last 24 hours that asked for Intel/)
})

test('in every doubt it stays with the first one, and says why', () => {
  for (const [macs, numbers, why] of [
    [both, count(row(95, 3, 1), row(62, 6)), /95 of the last 99 builds got one within two minutes/],
    [['macos-26'], short, /only one you listed/],
    [['macos-26', 'macos-15', 'xcode-27'], short, /can't say that anything else on your list starts sooner/],
    [['macos-26', 'macos-26-xlarge', 'my-mac'], short, /can't say that anything else/],
    [['macos-26-xlarge', 'macos-26-intel'], short, /don't track that one/],
    [both, count(row(3, 2, 1), row(62)), /too few builds/],
    [both, count(row(20, 60, 40), row(2)), /can't say that anything else/],
    [both, count(row(80, 20), row(90, 10)), /can't say that anything else/], // better, but not clearly
    [both, undefined, /couldn't get the live numbers/],
    [both, {}, /couldn't get the live numbers/],
    [both, count(row(1, 90, 90), row(90), [], now - 3_600_000), /from 20:06 UTC, and that's too old/]
  ]) {
    const did = pick(macs, numbers, now)
    assert.equal(did.mac, macs[0], String(why))
    assert.match(did.why, why)
  }
})

const folder = mkdtempSync(join(tmpdir(), 'pick-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const json = (response, body, status = 200) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)) }
const live = () => count(row(104, 28, 19, 4), row(62, 6), [], Date.now())

/** One run of index.mjs with a server of its own, so that many can run at once. */
let runs = 0
async function step(inputs, answers = (_, response) => json(response, live()), patience = 30_000) {
  const asked = [], output = join(folder, `output-${runs++}`)
  const server = createServer((request, response) => { asked.push(request); answers(request, response) })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${server.address().port}`
  const env = { PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'acme/secret-app', GITHUB_ACTOR: 'ada', GITHUB_API_URL: `${url}/github`, PICK_COUNT: `${url}/count.json`, PICK_PATIENCE: String(patience) }
  for (const [name, value] of Object.entries(inputs)) env[`INPUT_${name.toUpperCase()}`] = value
  const did = await new Promise(done => execFile(process.execPath, [fileURLToPath(new URL('../index.mjs', import.meta.url))], { env }, (error, out) => done({ code: error?.code ?? 0, out })))
  server.closeAllConnections()
  server.close()
  return { ...did, asked, mac: /^mac=(.*)$/m.exec(readFileSync(output, 'utf8'))?.[1] }
}

test('as a step: one sentence, one label, and nothing about you leaves', async () => {
  const did = await step({ macs: 'macos-26, macos-26-intel' })
  assert.equal(did.mac, 'macos-26-intel')
  assert.equal(did.out.trim().split('\n').length, 1)
  assert.equal(did.asked.length, 1)
  assert.doesNotMatch(did.asked[0].url + JSON.stringify(did.asked[0].headers), /acme|secret|ada|macos-26|authorization/)
})

test('no answer, a late one or nonsense: the build gets its first Mac, and the step is green', async () => {
  const answers = [
    (_, response) => json(response, { error: 'closed' }, 403),
    (_, response) => response.end('<html>'),
    (_, response) => json(response, null),
    () => { /* never */ }
  ]
  for (const did of await Promise.all(answers.map(answer => step({ macs: 'macos-26 macos-26-intel' }, answer, 1000)))) {
    assert.equal(did.code, 0)
    assert.equal(did.mac, 'macos-26')
  }
  const nothing = await step({})
  assert.equal(nothing.code, 0)
  assert.equal(nothing.mac, 'macos-latest')
})

test('your own Mac comes first if it is free, and the token only goes to GitHub', async () => {
  const own = { macs: both.join(', '), own: 'my-mac', 'own-token': 'THEIRS' }
  const github = (change = {}, status = 200) => (request, response) => !request.url.startsWith('/github')
    ? json(response, live())
    : request.url.startsWith('/github/repos/acme/secret-app/actions/runners')
      ? json(response, { runners: [{ os: 'macOS', status: 'online', busy: false, labels: [{ name: 'self-hosted' }, { name: 'My-Mac' }], ...change }] }, status)
      : json(response, { message: 'Not Found' }, 404)

  const free = await step(own, github())
  assert.equal(free.mac, 'my-mac')
  assert.equal(free.asked.length, 3)
  for (const request of free.asked) assert.equal(request.headers.authorization, request.url.startsWith('/github') ? 'Bearer THEIRS' : undefined)

  await Promise.all([
    [github({ busy: true }), own, /^my-mac is busy\. macos-26-intel: 62 of/],
    [github({ status: 'offline' }), own, /^my-mac is offline\./],
    [github({ os: 'Linux' }), { ...own, own: 'self-hosted' }, /isn't only on Macs/],
    [github(), { ...own, own: 'self-hosted, macOS, ARM64' }, /only check one label/],
    [github(), { ...own, own: 'other' }, /doesn't have a runner with the label other/],
    [github(), { ...own, 'own-token': '' }, /there's no token for it/],
    [github({}, 403), own, /^GitHub didn't say whether my-mac is available\./]
  ].map(async ([answers, inputs, says]) => {
    const did = await step(inputs, answers)
    assert.equal(did.mac, 'macos-26-intel', String(says))
    assert.match(did.out, says)
  }))
})
