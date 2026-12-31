#!/usr/bin/env bash
# Fetches the pictures that CI's checkout leaves out. As for a checkout, one that stalls is stopped after a minute and
# done again; what the stopped one locked is free then.
set -eu
timeout 60 git sparse-checkout disable || {
  rm -f .git/index.lock .git/info/sparse-checkout.lock
  git sparse-checkout disable
}
