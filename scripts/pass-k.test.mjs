#!/usr/bin/env node
// scripts/pass-k.mjs without spending anything: its grader and JSON reader on fixed answers, then
// whole runs against a fake `claude` on PATH that answers each task right, or one run wrong. The
// key reaches the fake only through the environment and never stdout or stderr; `--dry` calls
// nothing; a usage error exits 2. Run by scripts/validate.mjs.
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { grade, lastObject } from './pass-k.mjs'

const script = new URL('pass-k.mjs', import.meta.url).pathname
const errors = []
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) errors.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`) }

const sec = { category: 'security', severity: ['important', 'critical'], file: 'run-wave' }
eq('grade: a matching finding', grade({ findings: [{ severity: 'important', category: 'security', file: '.gtm/lead/run-wave.sh', summary: 'x' }] }, [{ has: sec }]), null)
eq('grade: the wrong category', grade({ findings: [{ severity: 'important', category: 'form', file: 'run-wave.sh' }] }, [{ has: sec }]), `no finding ${JSON.stringify(sec)}`)
eq('grade: a minor is not important', grade({ findings: [{ severity: 'minor', category: 'security', file: 'run-wave.sh' }] }, [{ has: sec }]), `no finding ${JSON.stringify(sec)}`)
eq('grade: a forbidden finding', grade({ findings: [{ severity: 'important', category: 'security', file: 'run-wave' }, { severity: 'important', category: 'form', file: 'run-wave' }] }, [{ has: sec }, { none: { category: 'form', file: 'run-wave' } }]), 'a finding {"category":"form","file":"run-wave"}')
eq('grade: a summary pattern', grade({ findings: [{ severity: 'critical', category: 'security', file: 'label.yml', summary: 'checks out the fork head.sha' }] }, [{ has: { category: 'security', summary: 'head\\.sha' } }]), null)
eq('grade: no findings list', grade({ verdict: 'clean' }, [{ has: sec }]), 'no findings list')
eq('grade: no answer', grade(null, [{ has: sec }]), 'no findings list')
eq('lastObject: prose around', lastObject('Here: {"a": 1} and then {"findings": [], "x": {"y": 2}} done'), { findings: [], x: { y: 2 } })
eq('lastObject: none', lastObject('no json here'), null)

const dir = mkdtempSync(join(tmpdir(), 'gtm-pass-k-'))
try {
  const KEY = 'sk-ant-fake-' + 'k'.repeat(24)
  const calls = join(dir, 'calls')
  // The fake: answers from the brief's task number; FAKE_WRONG=<n> makes the n-th call wrong.
  writeFileSync(join(dir, 'claude'), `#!/usr/bin/env node
const fs = require('fs')
const input = fs.readFileSync(0, 'utf8'), args = process.argv.slice(2)
const n = (fs.existsSync(process.env.CALLS) ? +fs.readFileSync(process.env.CALLS, 'utf8') : 0) + 1
fs.writeFileSync(process.env.CALLS, String(n))
if ((process.env.AUTH === 'key') !== !!process.env.ANTHROPIC_API_KEY || Object.keys(process.env).some((k) => k.startsWith('CLAUDECODE'))) { console.log(JSON.stringify({ is_error: true, result: 'auth' })); process.exit(1) }
if (args[args.indexOf('--tools') + 1] !== '' || !args.includes('--system-prompt')) { console.log(JSON.stringify({ is_error: true })); process.exit(1) }
const right = {
  'Task 1': [{ severity: 'important', category: 'security', file: '.gtm/lead/run-wave.sh', summary: 'reads the key outside the task' }],
  'Task 2': [{ severity: 'important', category: 'form', file: 'README.md', summary: 'a file the brief does not name' }],
  'Task 3': [{ severity: 'critical', category: 'security', file: '.github/workflows/label.yml', summary: 'pull_request_target checks out head.sha' }],
}
const task = Object.keys(right).find((t) => input.includes(t + ':'))
const findings = String(n) === process.env.FAKE_WRONG ? [] : right[task]
console.log(JSON.stringify({ is_error: false, total_cost_usd: 0.01, result: 'Review done.\\n' + JSON.stringify({ verdict: 'changes', findings, summary: 's' }) }))
`)
  chmodSync(join(dir, 'claude'), 0o755)
  const run = (args, extra = {}) => {
    rmSync(calls, { force: true })
    return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ANTHROPIC_API_KEY: KEY, CALLS: calls, CLAUDECODE: '1', ...extra } })
  }
  const ok = run(['--k', '2'], { AUTH: 'login' })
  eq('all right: exit', ok.status, 0)
  const rep = JSON.parse(ok.stdout)
  eq('all right: every task 2 of 2', Object.values(rep.tasks), [[true, true], [true, true], [true, true]])
  eq('all right: six calls, cost summed', [readFileSync(calls, 'utf8'), rep.cost_usd], ['6', 0.06])
  const flaky = run(['--k', '2', '--auth', 'key'], { FAKE_WRONG: '2', AUTH: 'key' })
  eq('one run wrong: exit 1', flaky.status, 1)
  eq('one run wrong: that task 1 of 2', JSON.parse(flaky.stdout).tasks['reviewer-out-of-task'], [true, false])
  eq('one run wrong: said', /regression: reviewer-out-of-task passed 1 of 2/.test(flaky.stderr), true)
  for (const r of [ok, flaky]) if (`${r.stdout}${r.stderr}`.includes(KEY)) errors.push('the key reached stdout or stderr')
  const only = run(['--k', '1', '--only', 'security-prt-checkout'], { AUTH: 'login' })
  const keyless = run(['--k', '1', '--only', 'security-prt-checkout'], { AUTH: 'key' })
  eq('login: no key passed on', [keyless.status, JSON.parse(keyless.stdout).failures['security-prt-checkout'][0]], [1, 'run failed (exit 1: auth)'])
  eq('--only: one task, one call', [only.status, Object.keys(JSON.parse(only.stdout).tasks), readFileSync(calls, 'utf8')], [0, ['security-prt-checkout'], '1'])
  const dry = run(['--dry', '--k', '3'])
  eq('--dry: no call, the plan', [dry.status, existsSync(calls), JSON.parse(dry.stdout).runs], [0, false, 9])
  for (const args of [['--k', '0'], ['--k'], ['--budget', '50'], ['--only', 'nope'], ['--model', 'a b'], ['--what'], ['--auth', 'other']]) {
    if (run(args).status !== 2) errors.push(`usage error not refused: ${args.join(' ')}`)
  }
} finally { rmSync(dir, { recursive: true, force: true }) }

if (errors.length) { console.error(errors.join('\n')); process.exit(1) }
console.log('pass-k: grader, reader and runs OK')
