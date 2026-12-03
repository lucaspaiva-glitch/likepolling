#!/usr/bin/env bash
set -u

declare -A slot_runs=()

dispatch_if_due() {
  local wf=$1 now=$2 interval=$3 last timestamp status ts
  if ! last=$(gh run list -w "$wf" --branch "$GITHUB_REF_NAME" -L 1 --json createdAt,status \
    -q '.[] | "\(.createdAt) \(.status)"'); then
    echo "Could not check last run of $wf; not dispatching"
    return
  fi
  if [ -n "$last" ]; then
    read -r timestamp status <<< "$last"
    [ "$status" = completed ] || return 0
    ts=$(date -d "$timestamp" +%s) || return 0
    (( now - ts >= interval )) || return 0
  fi

  echo "$(date -u +%H:%M) $wf due; dispatching"
  gh workflow run "$wf" --ref "$GITHUB_REF_NAME" || echo "dispatch of $wf failed"
}

dispatch_slot_if_due() {
  local wf=$1 now=$2 interval=$3 offset=$4 slot key known runs timestamp status conclusion id ts result
  local count=0 active=0 run_id= failed_id=
  slot=$(( now - (now - offset) % interval ))
  key="$wf:$slot"
  known=${slot_runs[$key]:-}
  [ "$known" != closed ] || return 0

  if ! runs=$(gh run list -w "$wf" --branch "$GITHUB_REF_NAME" -L 10 --json startedAt,status,conclusion,databaseId \
    -q '.[] | "\(.startedAt) \(.status) \(if .conclusion == "" then "-" else .conclusion end) \(.databaseId)"'); then
    echo "Could not check recent runs of $wf; not dispatching"
    return
  fi
  while read -r timestamp status conclusion id; do
    [ -n "$timestamp" ] || continue
    [ "$status" = completed ] || active=1
    ts=$(date -d "$timestamp" +%s) || return 0
    (( ts >= slot )) || continue
    (( count += 1 ))
    run_id=$id
    case "$status:$conclusion" in
      completed:failure) failed_id=$id ;;
      completed:*) slot_runs[$key]=closed; return 0 ;;
    esac
  done <<< "$runs"
  if (( count > 1 )); then
    slot_runs[$key]=closed
    return 0
  fi
  if (( active )); then
    if [ -z "$known" ] && [ -n "$run_id" ]; then slot_runs[$key]=$run_id; fi
    return 0
  fi
  if [ -n "$known" ] && [ "$known" != "$failed_id" ]; then return 0; fi

  # Claim the slot before dispatching, even if the request's result is ambiguous.
  slot_runs[$key]=closed
  if (( count )); then
    [ -n "$failed_id" ] || return 0
    echo "$(date -u +%H:%M) $wf failed in this slot; dispatching one retry"
  else
    echo "$(date -u +%H:%M) $wf due; dispatching"
  fi
  if result=$(gh workflow run "$wf" --ref "$GITHUB_REF_NAME"); then
    [ -z "$result" ] || printf '%s\n' "$result"
    # Only the first dispatch can be retried, and only after its own run is seen failing.
    if (( ! count )) && [[ $result =~ /actions/runs/([0-9]+)$ ]]; then
      slot_runs[$key]=${BASH_REMATCH[1]}
    fi
  else
    echo "dispatch of $wf failed"
  fi
}

check_workflows() {
  local now=$1 wf
  for wf in trending.yml music-chart.yml news-wire.yml; do
    dispatch_if_due "$wf" "$now" 3901
  done
  # Offsets from midnight UTC: 00:17 every 6h, 00:50 daily, 01:17 every 12h.
  dispatch_slot_if_due news-world.yml "$now" 21600 1020
  dispatch_slot_if_due news-ai.yml "$now" 86400 3000
  dispatch_slot_if_due food-videos.yml "$now" 43200 4620
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  end=$(( $(date +%s) + 330 * 60 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    check_workflows "$(date +%s)"
    sleep 300
  done
fi
