# Fork automation

This branch is the fork's default branch and holds only the automation, so the
scheduled workflows inherited from upstream never run here (GitHub runs
schedules from the default branch only).

The fork is used as a custom web frontend for the **official** T3 Code desktop
app (nightly channel, auto-updating). The workflow builds only the web app of
`feat/background-appearance`, matched to the upstream release the desktop app is
on. It does not build or publish an installer.

## What the workflow does

[`fork-build.yml`](.github/workflows/fork-build.yml) runs daily at 01:17 UTC and
on demand (Actions → Fork build → Run workflow; tick `force` to build even when
nothing changed):

1. Finds the newest `pingdotgg/t3code` desktop nightly tag, `v<x.y.z>-nightly.<date>.<run>`,
   ordered by tag creation date. Mobile and legacy tags (`mobile-*`,
   `nightly-v*`, `android-nightly`) are ignored.
2. Stops early when this fork already has a release for the same upstream tag
   and the same `feat/background-appearance` commit. `force` skips this check.
3. Rebases `feat/background-appearance` onto that tag inside the run. Nothing is
   pushed. Translation catalogs merge key by key
   ([`merge-json-keys.mjs`](.github/scripts/merge-json-keys.mjs)); any other
   conflict fails the run and its summary lists the files and the upstream
   range. Fix it by rebasing the branch onto the tag locally and pushing it.
4. Installs with the repo's own toolchain (Vite+, `vp install --filter=@t3tools/web...`)
   and runs `vp build` in `apps/web`. `VITE_HTTP_URL` and `VITE_WS_URL` stay
   unset, so the desktop app supplies the backend address.
5. Zips the contents of `apps/web/dist` (so `index.html` is at the zip root,
   which the job checks) and writes `SHA256SUMS`.
6. Publishes two prereleases, tagged on the automation commit:
   - `web-<upstream tag>-r<run number>`: one per build, titled
     `Web <upstream tag> + <feature sha>`. Its body carries a marker naming the
     upstream tag and feature commit, which step 2 reads.
   - `web-latest`: a fixed release whose `t3code-web.zip` and `SHA256SUMS` are
     replaced by every successful build.

Both are prereleases and neither is marked "Latest". Old releases and tags are
never deleted by the workflow.

## Loading the build in T3 Code

Stable download URL:
<https://github.com/EnderWolf50/t3code/releases/download/web-latest/t3code-web.zip>

1. Check **About T3 Code** for the installed version. The newest `web-latest`
   build matches the newest upstream nightly, so it may be ahead of an app that
   has not updated yet. The title and notes of the release name the upstream tag
   it was built from. If that differs from the installed app, update the app
   first, or take the matching `web-<upstream tag>-r<n>` release.
2. Extract `t3code-web.zip` into one fixed folder, for example
   `~/t3code-web`. `index.html` must sit directly in that folder.
3. In T3 Code choose **View → Use Custom Frontend…**, browse to or paste that
   folder, and choose **Trust and Use**. T3 Code remembers the choice.
4. To update, extract the new zip over the same folder (delete the old contents
   first so stale files do not linger). T3 Code watches the folder and reloads
   when the build changes.

**View → Restore Bundled Frontend** switches back to the built-in frontend.
Details: upstream's `docs/user/custom-frontends.md`.

## Notes

- The `update-feed` release and `nightly.json` from the earlier installer flow
  still exist as GitHub releases on this fork (they are not files on this
  branch). Nothing reads them any more; delete them and the old
  `v*-nightly.*.1000xx` fork releases when you no longer want them.
- A custom frontend runs with your desktop permissions. Only use code you trust.
