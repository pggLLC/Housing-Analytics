# `scripts/run-ci-suite.mjs`

Run the CI test suite, or one part of it, from test/ci-suite.txt.

  node scripts/run-ci-suite.mjs --part 3     run [part-3] (what `npm run ci:part-3` does)
  node scripts/run-ci-suite.mjs --all        run every part, in order
  node scripts/run-ci-suite.mjs --list [N]   print the steps, run nothing
  node scripts/run-ci-suite.mjs --check      validate the suite against package.json
  add --bail to stop at the first failing step

Each step is `npm run -s <name>`, in order. A failing step does not stop the
part: the `&&` chains this replaces hid every failure after the first, so a
red part could take several rounds to clear. The summary at the end names
every failure, and the exit code is 1 if any step failed.

The suite is validated before anything runs: an unknown script name, a step
listed twice, or a ci:part-N script that does not call this runner stops the
run with exit code 2.

_No documented symbols — module has a file-header comment only._
