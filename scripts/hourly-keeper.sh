#!/usr/bin/env bash
set -u

dispatch_if_due() {
  local wf=$1 now=$2 interval=$3 offset=${4:-} last created status ts slot min_age=$3
  if ! last=$(gh run list -w "$wf" --branch "$GITHUB_REF_NAME" -L 1 --json createdAt,status \
    -q '.[] | "\(.createdAt) \(.status)"'); then
    echo "Could not check last run of $wf; not dispatching"
    return
  fi
  if [ -n "$last" ]; then
    read -r created status <<< "$last"
    [ "$status" = completed ] || return 0
    ts=$(date -d "$created" +%s) || return 0
    if [ -n "$offset" ]; then
      slot=$(( now - (now - offset) % interval ))
      (( ts < slot )) || return 0
      # A five-minute poll can start either side of the previous poll's delay.
      min_age=$(( interval - 300 ))
    fi
    (( now - ts >= min_age )) || return 0
  fi

  echo "$(date -u +%H:%M) $wf due; dispatching"
  gh workflow run "$wf" --ref "$GITHUB_REF_NAME" || echo "dispatch of $wf failed"
}

check_workflows() {
  local now=$1 wf
  for wf in trending.yml music-chart.yml news-wire.yml; do
    dispatch_if_due "$wf" "$now" 3901
  done
  # Offsets from midnight UTC: 00:17 every 6h, 00:50 daily, 01:17 every 12h.
  dispatch_if_due news-world.yml "$now" 21600 1020
  dispatch_if_due news-ai.yml "$now" 86400 3000
  dispatch_if_due food-videos.yml "$now" 43200 4620
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  end=$(( $(date +%s) + 330 * 60 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    check_workflows "$(date +%s)"
    sleep 300
  done
fi
