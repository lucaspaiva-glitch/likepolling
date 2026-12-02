#!/usr/bin/env bash
set -u

dispatch_if_due() {
  local wf=$1 now=$2 interval=$3 offset=${4:-} last timestamp status ts slot time_field=createdAt
  if [ -n "$offset" ]; then time_field=startedAt; fi
  if ! last=$(gh run list -w "$wf" --branch "$GITHUB_REF_NAME" -L 1 --json "$time_field,status" \
    -q ".[] | \"\(.$time_field) \(.status)\""); then
    echo "Could not check last run of $wf; not dispatching"
    return
  fi
  if [ -n "$last" ]; then
    read -r timestamp status <<< "$last"
    [ "$status" = completed ] || return 0
    ts=$(date -d "$timestamp" +%s) || return 0
    if [ -n "$offset" ]; then
      slot=$(( now - (now - offset) % interval ))
      (( ts < slot )) || return 0
    else
      (( now - ts >= interval )) || return 0
    fi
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
