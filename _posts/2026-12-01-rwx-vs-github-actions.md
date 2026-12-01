---
layout: post
title: "RWX vs GitHub Actions on a Real Pull Request"
date: 2026-12-01
tags: [ci, github-actions, rwx, benchmarks]
---

**TLDR:** I ran the same CI pipeline on [RWX](https://www.rwx.com/) and GitHub Actions from one throwaway pull request. RWX went from push to green check in 39 seconds on a typical run. GitHub Actions took 258. When nothing had changed, RWX finished in 16 seconds because it reused every step. GitHub Actions did the whole job again. RWX cost about 2 cents a run, while Actions is free for public repos.

## What RWX is

RWX is a hosted CI service. You describe your pipeline as a graph of small tasks in a YAML file under `.rwx/`. RWX hashes each task's inputs: its command, its files, and the output of the tasks it depends on. If it has seen that exact set of inputs before, it skips the task and hands back the saved result.

GitHub Actions works in jobs. Each job gets a fresh virtual machine, runs its steps top to bottom, and the machine is thrown away at the end. You can cache folders between runs, but every job still has to download and restore them.

## Explained simply

GitHub Actions is a kitchen that gets wiped clean after every meal. Each time you cook, you unpack the groceries and set up the pots from zero. You can keep a few boxes in a cupboard, but you still unpack them every time. If you have four cooks, each one sets up their own kitchen.

RWX writes down every step of the recipe and what went into it. If the ingredients are the same as last time, it gives you last time's result and skips the step. Only steps with new ingredients get cooked again.

## The test

My blog's real CI job builds the site with Jekyll in about 3 seconds. That's too small to show anything, so I made it heavier:

1. Build the site with Jekyll.
2. Check every internal link with [html-proofer](https://github.com/gjtorikian/html-proofer).
3. Open every page in headless Chromium with [Playwright](https://playwright.dev/), check that it loads with no JavaScript errors, and take a full-page screenshot. This was split across 4 parallel jobs.

Both systems used Ruby 3.3.14 and 4 CPU, 16 GB machines. 4 CPUs and 16 GB is what GitHub gives public repos, and I set RWX to match. I gave GitHub Actions its usual speed-ups: `bundler-cache`, the npm cache, and a cache for Playwright's browsers.

I opened a pull request against a throwaway branch, so my preview and deploy workflows wouldn't fire. Then I pushed different kinds of changes and timed each one from push to green check on GitHub. That's the same clock for both systems.

## Results

<figure>
  <img src="{{ '/assets/images/rwx/push-to-green.svg' | relative_url }}" alt="Bar chart of seconds from push to green for seven runs. RWX: first run 65, empty commit 16, empty commit again 16, blog post edit 39, blog post edit again 50, test file edit 33, gem list edit 74. GitHub Actions: 308, 258, 316, 360, 85, 224, 77." loading="lazy">
  <figcaption>Seconds from push to green check. Each change was pushed once.</figcaption>
</figure>

| Change | RWX | GitHub Actions | What RWX ran again |
|---|---|---|---|
| First run, empty cache | 65s | 308s | Nearly everything |
| Empty commit | 16s | 258s | Nothing |
| Empty commit again | 16s | 316s | Nothing |
| Blog post edit | 39s | 360s | Build and tests |
| Blog post edit again | 50s | 85s | Build and tests |
| Test file edit only | 33s | 224s | Link check and tests |
| Gem list edit | 74s | 77s | Gem install, build, tests |

RWX's times include 11 to 26 seconds of waiting for it to pick up the push. The runs themselves took 5 to 52 seconds.

The test file edit shows the idea best. I told RWX the site build only depends on the site's source files. When I changed only the test, RWX reused the old build and only ran the checks.

<figure>
  <img src="{{ '/assets/images/rwx/rwx-timeline.jpg' | relative_url }}" alt="RWX run timeline: the install steps and the site build are thin slivers because they came from cache. Only the link check and the browser tests take real time." loading="lazy">
  <figcaption>RWX on the test-only edit. The thin slivers are reused steps.</figcaption>
</figure>

<figure>
  <img src="{{ '/assets/images/rwx/gha-graph.jpg' | relative_url }}" alt="GitHub Actions job graph for the same commit: build took 22 seconds, then the link check and a matrix of four browser test jobs." loading="lazy">
  <figcaption>GitHub Actions on the same commit. The build ran again, then four test jobs each set themselves up from scratch.</figcaption>
</figure>

## Why GitHub Actions jumps around

GitHub Actions ranged from 77 seconds to 360. Almost all of that spread came from one step: `npx playwright install-deps chromium`. It installs Chromium's system libraries with apt, and you can't cache it on GitHub's runners. All four test jobs run it, and it took anywhere from 10 seconds to over 3 minutes. The run is only as fast as its slowest job.

RWX treats that install like any other task. It ran once, got saved, and was reused after that.

## Where Actions caught up

On the gem list edit, both took about 75 seconds. RWX saw a change to the gem list and reinstalled the gems, which took 28 seconds. GitHub's gem cache is keyed only on the lockfile, which hadn't changed, so it got a cache hit. Apt was also quick that run. RWX isn't magic. It's fast when your change leaves most of the inputs alone.

## Cost

RWX charged $0.27 for all of my runs, including the ones I used to debug the config. That's about 2 cents a run. It bills per second with a one minute minimum, and new accounts get $100 of credit. GitHub Actions is free for public repos.

## Things that tripped me up

- **Language versions.** Each platform offered a different set of versions, so I had to pick one both supported.
- **Running from my laptop.** RWX can run your local changes without a push, but only small ones. I ran from a clean copy of the repo instead.
- **Small config differences.** A setting that worked from the command line didn't work from the pull request trigger. It took one extra push to sort out.
- **My own site.** The link checker found a couple of old mistakes on the blog. That alone made the test worth it.

## Other differences

| | RWX | GitHub Actions |
|---|---|---|
| Git hosts | GitHub and GitLab | GitHub |
| Deploy to GitHub Pages | No built-in step | Built in |
| Self-hosting | Runners only, on AWS, on request. Scheduling and data stay with RWX. | Runners anywhere: a laptop, a homelab, Kubernetes, any cloud |
| Open source | The CLI and task packages | The runner |

## Limits of this test

To be fair, this was just my small blog with a pipeline I bulked up on purpose, and I only pushed each change once or twice. To really get a feel for RWX, I'd want to try it on a proper project. Something with a big test suite running in parallel, real dependencies, and a few weeks of everyday pushes.
