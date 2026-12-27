# Pick a free Mac

GitHub is short of Apple silicon Macs. Builds asking for `macos-latest`, `macos-26`, `macos-15`, or `xcode-27` often sit at "Waiting for a runner to pick up this job" or fail with "The job was not acquired by Runner of type hosted". GitHub's Intel Macs (`macos-26-intel`) usually start right away. This action checks which of the two is starting builds right now, and gives that label to your build. Free, MIT, two short files you can read before you use them.

Copy this to `.github/workflows/build.yml`:

```yaml
name: Build
on: [push, pull_request]

jobs:
  pick:
    runs-on: ubuntu-slim
    timeout-minutes: 2
    outputs:
      mac: ${{ steps.pick.outputs.mac }}
    steps:
      - id: pick
        uses: Meridian-15/pick-a-free-mac@v1
        with:
          macs: macos-latest, macos-26-intel

  build:
    needs: pick
    if: ${{ !cancelled() }}
    runs-on: ${{ needs.pick.outputs.mac || 'macos-latest' }}
    steps:
      - uses: actions/checkout@v7
      - run: xcodebuild -version   # your own steps from here
```

List the Macs your build can run on, your favorite first. It only ever picks one of those. The log says why, in one sentence:

> macos-26-intel: 147 of 165 builds in the last 24 hours that asked for Intel got a Mac within two minutes, but only 13 of the last 20 builds that asked for Apple silicon.

That was the real answer on December 27, 2026, at 01:45 UTC.

## When it switches, and when it doesn't

It stays with your first choice unless another one on your list clearly starts sooner:

| | What it does |
| --- | --- |
| Nine out of ten builds got your first choice within two minutes | Stays |
| Another one on your list did at least 15 percentage points better | Switches to that one |
| No answer after two seconds, numbers older than 20 minutes, or fewer than ten builds to go by | Stays |

This step never fails. And with the `if:` and `||` lines above, your build runs even if this step never does. It picks before a build starts, so it can't move one that's already waiting: cancel that one and run it again.

## Can your build run on an Intel Mac?

- **Usually yes:** Xcode 26 and older, Electron, Tauri, Rust, Go, Python, Node. Xcode can build an app for Apple silicon there, too.
- **No:** Xcode 27 needs Apple silicon. So do tests that have to run on it, and tools that only exist for it. For private repos that cannot wait for GitHub's Apple silicon queue, you can attach your own Mac or rent a dedicated Calgary M6 Mac mini VM for US$15/day ([order a day pass](https://roomier.dev/mac/order?for=day&from=action) or run `npx -y roomier mac small --for day`; 12 cores, 12 GB memory, 104 GB disk (74 GB free), Xcode installs in ~4 min with your Apple ID, no Docker or App Store).
- **It may take longer.** It starts sooner, and that's all this action knows. GitHub's Intel Macs have four older cores.

So only list what works for you. If there's just one label on the list, there's nothing to pick, and it says so.

## Your own Mac first

```yaml
        with:
          macs: macos-latest, macos-26-intel
          own: my-mac
          own-token: ${{ secrets.READ_RUNNERS }}
```

If [your own runner](https://docs.github.com/en/actions/concepts/runners/self-hosted-runners) is online and not building anything, it gets the build. If not, one of GitHub's Macs does. The whole workflow is in [examples/own-mac-first.yml](examples/own-mac-first.yml).

1. **Give your Mac a label of its own,** like `my-mac`: in the repository under Settings, Actions, Runners, click your Mac and then the gear next to Labels. `self-hosted` alone could also mean a Linux computer.
2. **Create a token** that can see whether it's busy: a [fine-grained one](https://github.com/settings/personal-access-tokens/new) for this repository with "Administration: Read-only" and nothing else. If the runner belongs to an organization, it takes the organization permission "Self-hosted runners: Read-only" instead.
3. **Save it** as the repository secret `READ_RUNNERS`.

If two builds start in the same second, both can pick your Mac. The second one then waits for the first.

A pull request from a fork doesn't get any secrets, so this action won't send a stranger's code to your Mac. That's not enough for a public repository, though: anyone can change the workflow itself in a pull request. [GitHub says to keep your own Mac out of public repositories](https://docs.github.com/en/actions/reference/security/secure-use).

## Where the numbers come from

From us. Every five minutes we check builds in several hundred public projects and how long they waited: [the live numbers, open to everyone](https://roomier.dev/mac/github-macos-runners?from=action). It's a sample, not GitHub's own data, and a good last hour doesn't guarantee the next minute. We're not affiliated with GitHub.

## What it costs, and what leaves your build

- **Money:** we don't charge anything. The first job takes a few seconds on GitHub's smallest Linux runner. That's free in a public repository. In a private one, GitHub bills it as one minute, [US$0.002](https://docs.github.com/en/billing/reference/actions-runner-pricing) as of December 2026.
- **Data:** it sends nothing home, collects no telemetry, and downloads one shared public status file from https://roomier.dev. It doesn't send your repository, your name or your list of Macs. Your token only goes to GitHub. All we keep is one line in our logs for 7 days: the time, and the IP address of the machine it ran on, which is GitHub's unless you run it on your own. [Our privacy page](https://roomier.dev/privacy) has the rest.

## Try it and change it

[pick.mjs](pick.mjs) decides, [index.mjs](index.mjs) asks. No packages, no build step. The tests need Node.js 24 and run without the network:

```sh
node --test
```

Tried on December 27, 2026, on GitHub's own runners (`.github/workflows/test.yml`): the step read live wait numbers, switched from `macos-latest` to `macos-26-intel`, and ran on macOS 26.7.3 in 28 seconds. All 6 unit tests pass with Node.js 24, and the workflows are checked with [actionlint](https://github.com/rhysd/actionlint) 1.7.12.

---

Made by [Roomier](https://roomier.dev/?from=action), Meridian 15 Ltd., Calgary, Canada. We rent out [dedicated Mac mini M6 machines](https://roomier.dev/mac/order?for=day&from=action) in Calgary starting at US$15/day (US$59/week, US$139/month, unused days refunded; `npx -y roomier mac small --for day`) to people who are tired of the queue. This works just as well without one. Something wrong? hello@roomier.dev

[MIT License](LICENSE). It's free, and we don't promise that a Mac starts when it says so, or that it always answers. Mac and Xcode are trademarks of Apple Inc. GitHub is a trademark of GitHub, Inc.
