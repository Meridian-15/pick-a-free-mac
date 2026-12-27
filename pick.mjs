// Decides which Mac a build should ask for. Nothing here touches the network, so it's easy to read and to test.

const TOO_OLD = 20 * 60_000 // numbers older than this say nothing about now
const ENOUGH = 10           // fewer builds than this say nothing at all
const GOOD = 0.9            // nine out of ten got one within two minutes: stay with it
const CLEARLY = 0.15        // another one has to do at least this much better

const names = { apple: 'Apple silicon', intel: 'Intel' }

/** The chip behind a label of GitHub's standard Macs. The bigger ones cost extra and aren't counted, so they have none here. */
export function chipOf(label) {
  if (!/^(macos-(latest|\d+)(-intel)?|xcode-\d+)$/.test(label)) return undefined
  return /intel$|^macos-13$/.test(label) ? 'intel' : 'apple'
}

/** How many builds that asked for this chip had a Mac within two minutes: lately, or over the last day if there were too few lately. */
function seen(count, label) {
  const chip = chipOf(label)
  if (!chip) return undefined
  const add = rows => {
    const quick = rows.reduce((sum, row) => sum + row.within_2_minutes, 0)
    const all = rows.reduce((sum, row) => sum + row.within_2_minutes + row.later + row.none + row.waiting_now, 0)
    return { chip, quick, all, share: all ? quick / all : 0 }
  }
  const lately = add([chip === 'apple' ? count.apple_chip : count.intel].filter(Boolean))
  if (lately.all >= ENOUGH) return lately
  return { ...add((count.by_name_last_24_hours ?? []).filter(row => chipOf(row.runs_on) === chip)), day: true }
}
const builds = ({ quick, all, day }) => day ? `${quick} of ${all} builds in the last 24 hours` : `${quick} of the last ${all} builds`

/** What to say about their own Mac when it isn't the one. */
const own = {
  busy: label => `${label} is busy.`,
  off: label => `${label} is offline.`,
  missing: label => `GitHub doesn't have a runner with the label ${label}.`,
  mixed: label => `${label} isn't only on Macs, so a build could land on another computer. Give your Mac a label of its own.`,
  several: () => 'We can only check one label for your own Mac. Give it a label of its own.',
  silent: label => `GitHub didn't say whether ${label} is available.`,
  'no token': label => `We couldn't check ${label}, because there's no token for it.`
}

/**
 * @param macs the labels a build can run on, the favorite first
 * @param count what roomier.dev counted, or undefined
 * @param mine their own Mac, { label, state }, or undefined
 * @returns {{ mac: string, why: string }}
 */
export function pick(macs, count, now, mine) {
  if (mine?.state === 'free') return { mac: mine.label, why: `${mine.label}: your own Mac is available.` }
  const first = macs[0] ?? 'macos-latest'
  const before = mine ? `${own[mine.state](mine.label)} ` : ''
  const stay = why => ({ mac: first, why: `${before}${first}, ${why}` })

  if (macs.length < 2) return stay('the only one you listed.')
  const at = Date.parse(count?.counted_at ?? '')
  if (Number.isNaN(at)) return stay("as you asked: we couldn't get the live numbers.")
  if (now - at > TOO_OLD) return stay(`as you asked: the latest numbers are from ${new Date(at).toISOString().slice(11, 16)} UTC, and that's too old to go by.`)

  const asked = seen(count, first)
  if (!asked) return stay("as you asked: we don't track that one.")
  if (asked.all < ENOUGH) return stay('as you asked: there were too few builds to tell.')
  if (asked.share >= GOOD) return stay(`as you asked: ${builds(asked)} got one within two minutes.`)

  const [better] = macs.slice(1)
    .map(label => ({ label, ...seen(count, label) }))
    .filter(other => other.all >= ENOUGH && other.share >= asked.share + CLEARLY)
    .sort((a, b) => b.share - a.share)
  if (!better) return stay(`as you asked: ${builds(asked)} got one within two minutes, and we can't say that anything else on your list starts sooner.`)
  return { mac: better.label, why: `${before}${better.label}: ${builds(better)} that asked for ${names[better.chip]} got a Mac within two minutes, but only ${builds(asked)} that asked for ${names[asked.chip]}.` }
}
