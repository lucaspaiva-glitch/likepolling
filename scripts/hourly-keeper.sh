#!/usr/bin/env bash
set -u

declare -A slot_runs=()

workflow_slot() {
  local interval offset
  case "$1" in
    news-world.yml) # 23:17, 07:17, 13:17 UTC: morning in Asia, Europe, the Americas
      local day=$(( $2 - $2 % 86400 )) s
      for s in 83820 47820 26220; do
        if (( $2 >= day + s )); then echo "$(( day + s ))"; return; fi
      done
      echo "$(( day - 86400 + 83820 ))"; return ;;
    food-videos.yml) interval=43200 offset=4620 ;; # 01:17 every 12 hours
    marketing-videos.yml) interval=43200 offset=9420 ;; # 02:37 every 12 hours
    *) return 1 ;;
  esac
  echo "$(( $2 - ($2 - offset) % interval ))"
}

schedule_slot_guard() {
  local wf=$1 runs number timestamp status conclusion ts now slot
  if ! runs=$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/$wf/runs" -f "branch=$GITHUB_REF_NAME" -F per_page=10 \
    --jq '.workflow_runs[] | [.run_number, (.run_started_at // .created_at), .status, (.conclusion // "-")] | @tsv'); then
    echo "Run history unavailable; allowing the scheduled fallback" >&2
    return 0
  fi

  now=$(date +%s)
  while IFS=$'\t' read -r number timestamp _ _; do
    if [[ $number == "$GITHUB_RUN_NUMBER" ]]; then
      now=$(date -d "$timestamp" +%s) || return 0
      break
    fi
  done <<< "$runs"
  slot=$(workflow_slot "$wf" "$now") || return 1

  while IFS=$'\t' read -r number timestamp status conclusion; do
    # Only an earlier run can cover this one; two runs must not defer to each other.
    [[ $number =~ ^[0-9]+$ ]] && (( number < GITHUB_RUN_NUMBER )) || continue
    ts=$(date -d "$timestamp" +%s) || continue
    [[ $(workflow_slot "$wf" "$ts") == "$slot" ]] || continue
    case "$status:$conclusion" in
      queued:*|in_progress:*|completed:success)
        echo "Run #$number already covers this UTC slot; skipping scheduled refresh" >&2
        echo 'skip=true'
        return 0 ;;
    esac
  done <<< "$runs"
}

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
  local wf=$1 now=$2 slot key known runs timestamp status conclusion id ts result
  local count=0 active=0 run_id= failed_id=
  slot=$(workflow_slot "$wf" "$now") || return 1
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
  for wf in news-world.yml food-videos.yml marketing-videos.yml; do
    dispatch_slot_if_due "$wf" "$now"
  done
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  end=$(( $(date +%s) + 330 * 60 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    check_workflows "$(date +%s)"
    sleep 300
  done
fi
