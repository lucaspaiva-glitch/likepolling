const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const script = path.join(__dirname, '../scripts/hourly-keeper.sh');
const tick = (now, world = '', ai = '', food = '') => execFileSync('bash', ['-c', `
  source "$1"
  GITHUB_REF_NAME=main
  gh() {
    case "$1 $2" in
      'run list')
        [ "$5 $6" = '--branch main' ] || return 2
        case "$4" in
          news-world.yml|news-ai.yml|food-videos.yml) [ "\${10}" = 'startedAt,status' ] || return 2 ;;
          *) [ "\${10}" = 'createdAt,status' ] || return 2 ;;
        esac
        case "$4" in
          news-world.yml) [ "$world" != 'api-error' ] && printf '%s' "$world" ;;
          news-ai.yml) printf '%s' "$ai" ;;
          food-videos.yml) printf '%s' "$food" ;;
          *) printf '%s' "2026-12-01T00:00:00Z in_progress" ;;
        esac ;;
      'workflow run')
        [ "$4 $5" = '--ref main' ] || return 2
        printf 'called:%s\n' "$3" ;;
    esac
  }
  world=$3 ai=$4 food=$5
  check_workflows "$2"
`, 'keeper-test', script, String(Date.parse(now) / 1000), world, ai, food], { encoding: 'utf8' })
  .split('\n').filter((line) => line.startsWith('called:')).map((line) => line.slice(7));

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
