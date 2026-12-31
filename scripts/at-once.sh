#!/usr/bin/env bash
# Runs CI's commands at the same time, each given as one argument. Then says what each printed, and fails if one did.
set -u
logs=$(mktemp -d)
running=()
for command in "$@"; do
  bash -c "$command" > "$logs/${#running[@]}" 2>&1 &
  running+=($!)
done
failed=0
for i in "${!running[@]}"; do
  wait "${running[$i]}"
  result=$?
  echo "::group::${*:$((i + 1)):1}"
  cat "$logs/$i"
  echo "::endgroup::"
  if [ "$result" != 0 ]; then
    echo "::error::This failed with $result: ${*:$((i + 1)):1}"
    failed=1
  fi
done
exit "$failed"
