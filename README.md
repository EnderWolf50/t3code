# Fork automation

This branch is the fork's default branch and holds only the automation, so the
scheduled workflows inherited from upstream never run here (GitHub runs
schedules from the default branch only).

[`fork-build.yml`](.github/workflows/fork-build.yml) runs daily at 01:17 UTC and
on demand (Actions → Fork build → Run workflow):

1. Rebases `feat/background-appearance` onto `pingdotgg/t3code` `main` inside the
   run. Nothing is pushed. Translation catalogs merge key by key
   ([`merge-json-keys.mjs`](.github/scripts/merge-json-keys.mjs)); any other
   conflict fails the run and its summary lists the files and the upstream
   range. Fix it by rebasing the branch locally and pushing it.
2. Stops early when upstream `main` and the branch match the last published
   build.
3. Builds the Linux CLI archive (the Windows app's WSL runtime) and the unsigned
   Windows x64 installer with the repo's own `vp run dist:desktop:win`. Like
   upstream's release workflow, the installer is packaged on Linux and its
   native binaries are then checked on a Windows runner.
4. Publishes release `v<next patch>-nightly.<UTC date>.<100000 + run number>`
   with the installer, `nightly.yml` and the blockmap, then points
   `update-feed/nightly.json` at it.

Installs of a fork build update from this fork's releases on the Nightly track.
Do not delete the `update-feed` release.
