const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const script = path.join(__dirname, '../scripts/hourly-keeper.sh');
const epoch = (now) => String(Date.parse(now) / 1000);
const tick = (now, world = '', ai = '', food = '') => ticks([[epoch(now), world, ai, food]]);
const ticks = (polls) => dispatches(polls).map(([workflow]) => workflow);
const dispatches = (polls) => execFileSync('bash', ['-c', `
  source "$1"
  GITHUB_REF_NAME=main
  gh() {
    case "$1 $2" in
      'run list')
        [ "$5 $6" = '--branch main' ] || return 2
        case "$4" in
          news-world.yml|news-ai.yml|food-videos.yml|marketing-videos.yml) [ "$7 $8 \${10}" = '-L 10 startedAt,status,conclusion,databaseId' ] || return 2 ;;
          *) [ "$7 $8 \${10}" = '-L 1 createdAt,status' ] || return 2 ;;
        esac
        case "$4" in
          news-world.yml) [ "$world" != 'api-error' ] && printf '%s' "$world" ;;
          news-ai.yml) printf '%s' "$ai" ;;
          food-videos.yml) printf '%s' "$food" ;;
          marketing-videos.yml) printf '%s' "$marketing" ;;
          *) printf '%s' "2026-12-01T00:00:00Z in_progress" ;;
        esac ;;
      'workflow run')
        [ "$4 $5" = '--ref main' ] || return 2
        printf 'called:%s:%s\nhttps://github.com/owner/repo/actions/runs/%s\n' "$3" "$now" "$now" ;;
    esac
  }
  shift
  while (( $# )); do
    now=$1 world=$2 ai=$3 food=$4 marketing=$5
    shift 5
    check_workflows "$now"
  done
`, 'keeper-test', script, ...polls.flatMap(([now, world, ai, food, marketing = '2026-12-01T02:37:00Z in_progress']) =>
  [now, world, ai, food, marketing])], { encoding: 'utf8' })
  .split('\n').filter((line) => line.startsWith('called:')).map((line) => line.slice(7).split(':'));

test('dispatches overdue World, AI, and Food refreshes on main', () => {
  assert.deepEqual(tick('2026-12-01T06:20:00Z', '2026-12-01T00:23:00Z completed',
    '2026-11-30T03:08:00Z completed', '2026-11-30T13:30:00Z completed'),
  ['news-world.yml', 'news-ai.yml', 'food-videos.yml']);
});

test('dispatches at a new UTC slot even when the previous run was late', () => {
  assert.deepEqual(tick('2026-12-01T13:20:00Z', '2026-12-01T12:18:00Z completed',
    '2026-12-01T00:47:00Z completed', '2026-12-01T12:55:00Z completed'), ['news-ai.yml', 'food-videos.yml']);
  assert.deepEqual(tick('2026-12-02T06:17:00Z', '2026-12-02T02:23:52Z completed',
    '2026-12-01T16:43:42Z completed', '2026-12-02T01:17:00Z completed'), ['news-world.yml', 'news-ai.yml']);
});

test('does not re-dispatch after a run at or after the most recent UTC slot', () => {
  assert.deepEqual(tick('2026-12-01T06:16:00Z', '2026-12-01T00:17:00Z completed',
    '2026-12-01T00:55:00Z completed', '2026-12-01T01:20:00Z completed'), []);
  assert.deepEqual(tick('2026-12-01T00:49:00Z', '2026-12-01T00:17:00Z completed',
    '2026-11-30T00:50:00Z completed', '2026-11-30T13:17:00Z completed'), []);
});

test('waits for queued, running, or waiting attempts', () => {
  assert.deepEqual(tick('2026-12-01T13:20:00Z', '2026-11-29T00:15:00Z queued',
    '2026-11-29T00:52:00Z in_progress', '2026-11-29T01:18:00Z waiting'), []);
});

test('dispatches a workflow with no runs but fails closed on a lookup error', () => {
  assert.deepEqual(tick('2026-12-01T13:20:00Z', 'api-error',
    '2026-12-01T01:00:00Z completed'), ['food-videos.yml']);
});

const firstPoll = '2026-12-02T18:19:21Z';
const retryPoll = '2026-12-02T18:24:34Z';
const laterPoll = '2026-12-02T18:29:47Z';
const staleWorld = '2026-12-02T14:03:46Z completed success 42';
const failedWorld = `2026-12-02T18:19:23Z completed failure ${epoch(firstPoll)}`;
const withOtherSlotsCovered = (at, world) =>
  [epoch(at), world, '2026-12-02T14:03:49Z completed success 50', '2026-12-02T14:03:51Z completed success 51'];

test('dispatches Marketing Videos at 14:37 UTC if the 02:37 UTC slot is already covered', () => {
  const prev = '2026-12-02T02:40:00Z completed success 52';
  const covered = '2026-12-02T14:04:00Z completed success 53';
  assert.deepEqual(dispatches([
    [...withOtherSlotsCovered('2026-12-02T14:36:59Z', covered), prev],
    [...withOtherSlotsCovered('2026-12-02T14:37:00Z', covered), prev],
  ]), [['marketing-videos.yml', epoch('2026-12-02T14:37:00Z')]]);
});

test('an accepted dispatch covers the slot across stale polls, but not the next slot', () => {
  const nextSlot = '2026-12-03T00:21:00Z';
  assert.deepEqual(dispatches([
    withOtherSlotsCovered(firstPoll, staleWorld),
    withOtherSlotsCovered(retryPoll, ''),
    withOtherSlotsCovered(laterPoll, staleWorld),
    withOtherSlotsCovered(nextSlot, staleWorld),
  ]), [['news-world.yml', epoch(firstPoll)], ['news-world.yml', epoch(nextSlot)]]);
});

test('only the same run failing can trigger one retry even if its success is not listed yet', () => {
  assert.deepEqual(dispatches([
    withOtherSlotsCovered(firstPoll, staleWorld),
    withOtherSlotsCovered('2026-12-02T18:22:00Z', '2026-12-02T18:20:00Z completed failure 777'),
    withOtherSlotsCovered(retryPoll, failedWorld),
    withOtherSlotsCovered(laterPoll, failedWorld),
    withOtherSlotsCovered('2026-12-02T18:34:00Z', ''),
  ]), [['news-world.yml', epoch(firstPoll)], ['news-world.yml', epoch(retryPoll)]]);
});

test('existing success, in-flight runs and exhausted retries all cover the slot', () => {
  for (const later of [
    '2026-12-02T18:24:36Z completed success 43',
    '2026-12-02T18:24:36Z completed failure 43',
    '2026-12-02T18:24:36Z in_progress - 43',
    '2026-12-02T18:24:36Z queued - 43',
  ]) {
    assert.deepEqual(ticks([withOtherSlotsCovered(laterPoll, [staleWorld, failedWorld, later].join('\n'))]), []);
  }
});

function scheduledGuard(workflow, runs, current) {
  return execFileSync('bash', ['-ec', `
    source "$1"
    GITHUB_REPOSITORY=owner/repo
    GITHUB_REF_NAME=main
    GITHUB_RUN_NUMBER=$4
    workflow=$2
    fixture=$3
    gh() {
      [[ $1 == api && $3 == GET && $4 == "repos/owner/repo/actions/workflows/$workflow/runs" && $6 == branch=main ]] || return 1
      [[ $fixture != unavailable ]] || return 22
      shift 9
      jq -r "$1" <<< "$fixture"
    }
    schedule_slot_guard "$workflow"
  `, 'scheduled-test', script, workflow, runs == null ? 'unavailable' : JSON.stringify({ workflow_runs: runs }), String(current)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const scheduledRun = (number, at, status = 'completed', conclusion = 'success') => ({
  run_number: number, run_started_at: at, status, conclusion,
});

test('a late cron skips an earlier successful refresh in the same slot for each workflow', () => {
  for (const [workflow, earlier, late] of [
    ['news-world.yml', '2026-12-03T12:17:27Z', '2026-12-03T15:03:51Z'],
    ['news-ai.yml', '2026-12-04T00:53:44Z', '2026-12-04T01:32:16Z'],
    ['food-videos.yml', '2026-12-04T01:19:01Z', '2026-12-04T02:02:38Z'],
    ['marketing-videos.yml', '2026-12-04T02:39:01Z', '2026-12-04T03:02:38Z'],
  ]) {
    assert.equal(scheduledGuard(workflow, [
      scheduledRun(13, late, 'in_progress', null),
      scheduledRun(12, earlier),
    ], 13), 'skip=true');
  }
});

test('the scheduled guard also skips behind an earlier queued or in-progress run', () => {
  const current = scheduledRun(13, '2026-12-03T15:03:51Z', 'in_progress', null);
  for (const status of ['queued', 'in_progress']) {
    assert.equal(scheduledGuard('news-world.yml', [
      current, { ...scheduledRun(12, null, status, null), created_at: '2026-12-03T12:17:27Z' },
    ], 13), 'skip=true');
  }
});

test('the guard leaves the scheduled fallback enabled without an earlier healthy run in its slot', () => {
  const current = scheduledRun(13, '2026-12-03T15:03:51Z', 'in_progress', null);
  assert.equal(scheduledGuard('news-world.yml', [
    scheduledRun(14, '2026-12-03T15:04:00Z', 'queued', null),
    current,
    scheduledRun(12, '2026-12-03T13:00:00Z', 'completed', 'failure'),
    scheduledRun(11, '2026-12-03T12:30:00Z', 'completed', 'cancelled'),
    scheduledRun(10, '2026-12-03T12:16:59Z'),
  ], 13), '');
  assert.equal(scheduledGuard('news-world.yml', null, 13), '');
});
