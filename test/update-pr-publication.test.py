"""Real local Git remote plus a recording GitHub API boundary."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class UpdatePublication(unittest.TestCase):
    def test_candidate_pr_checks_and_failures(self):
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            remote, work = tmp / 'remote.git', tmp / 'work'
            def run(*args, cwd=work, env=None, check=True):
                return subprocess.run(args, cwd=cwd, env=env, check=check, text=True, capture_output=True)
            run('git', 'init', '--bare', str(remote), cwd=tmp)
            run('git', 'clone', str(remote), str(work), cwd=tmp)
            run('git', 'checkout', '-b', 'main')
            run('git', 'config', 'user.name', 'Fixture')
            run('git', 'config', 'user.email', 'fixture@example.invalid')
            (work / 'source.txt').write_text('base\n')
            (work / 'data').mkdir()
            (work / 'data/manifest.json').write_text('base manifest\n')
            run('git', 'add', '.')
            run('git', 'commit', '-m', 'base')
            run('git', 'push', '-u', 'origin', 'main')
            base = run('git', 'rev-parse', 'HEAD').stdout.strip()
            for name in ['scripts/push-update-pr.sh', '.github/actions/dispatch-ci-checks/dispatch.sh']:
                dest = work / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(ROOT / name, dest)
            bin_dir = tmp / 'bin'
            bin_dir.mkdir()
            gh = bin_dir / 'gh'
            gh.write_text('''#!/usr/bin/env python3
import json, os, subprocess, sys
args=sys.argv[1:]
with open(os.environ['CALLS'], 'a') as f: f.write(json.dumps(args)+'\\n')
state = os.environ['CALLS'] + '.prs'
try:
    with open(state) as f: prs = json.load(f)
except FileNotFoundError: prs = {}
if args[:2]==['pr','list']:
    print(prs.get(args[args.index('--head')+1], ''))
elif args[:2]==['pr','create']:
    prs[args[args.index('--head')+1]] = 1
    with open(state, 'w') as f: json.dump(prs, f)
    print('https://fixture.localhost/pr/1')
elif args[0]=='api': print(subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip())
if os.environ.get('REFUSE') and args[:2]==['workflow','run']: sys.exit(1)
''')
            gh.chmod(0o755)
            calls = tmp / 'calls'
            env = dict(os.environ, PATH=str(bin_dir)+os.pathsep+os.environ['PATH'],
                       GITHUB_ACTIONS='true', GITHUB_REPOSITORY='fixture/repo',
                       GITHUB_RUN_ID='123', GITHUB_JOB='refresh', GITHUB_RUN_ATTEMPT='1',
                       GITHUB_WORKFLOW_REF='fixture/repo/.github/workflows/fetch-fixture.yml@refs/heads/main',
                       GH_TOKEN='fixture', CALLS=str(calls), GITHUB_ENV=str(tmp/'env'),
                       DISPATCH_SLEEP='0')
            def publish(check=True):
                return run('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=env, check=check)
            publish()
            self.assertFalse(calls.exists(), 'unchanged input must not open a PR')
            (work/'source.txt').write_text('updated\n')
            (work/'data/manifest.json').write_text('generated candidate manifest\n')
            run('git','add','source.txt','data/manifest.json')
            run('git','commit','-m','fixture update [skip ci]')
            publish()
            self.assertEqual(run('git','--git-dir',str(remote),'rev-parse','main').stdout.strip(), base)
            branch='automation/update-fetch-fixture-refresh'
            self.assertEqual(run('git','--git-dir',str(remote),'show',branch+':source.txt').stdout, 'updated\n')
            self.assertEqual(run('git','--git-dir',str(remote),'show',branch+':data/manifest.json').stdout, 'base manifest\n')
            self.assertNotIn('[skip ci]',run('git','log','-1','--format=%B').stdout)
            seen=[json.loads(x) for x in calls.read_text().splitlines()]
            self.assertEqual(sum(x[:2]==['pr','create'] for x in seen),1)
            self.assertEqual(sum(x[:2]==['workflow','run'] for x in seen),4)
            self.assertIn('AUTOMATION_UPDATE_PR=true',(tmp/'env').read_text())
            # An explicitly selected branch stays on that branch in Actions.
            before_calls = calls.read_text()
            run('git', 'checkout', '-b', 'selected-update')
            (work/'source.txt').write_text('selected branch update\n')
            run('git', 'add', 'source.txt')
            run('git', 'commit', '-m', 'selected update')
            run('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:selected-update', env=env)
            self.assertEqual(run('git','--git-dir',str(remote),'show','selected-update:source.txt').stdout, 'selected branch update\n')
            self.assertEqual(calls.read_text(), before_calls)
            self.assertEqual(run('git','--git-dir',str(remote),'rev-parse','main').stdout.strip(),base)
            run('git', 'checkout', 'main')
            env['REFUSE']='1'
            self.assertNotEqual(publish(check=False).returncode,0,'dispatch refusal must fail')
            self.assertEqual(run('git','--git-dir',str(remote),'rev-parse','main').stdout.strip(),base)
            env.pop('REFUSE')
            # A caller's retry amends the commit; it must replace the published
            # candidate instead of failing as a non-fast-forward push.
            run('git','commit','--amend','-m','fixture update, retried')
            publish()
            retried = run('git','rev-parse','HEAD').stdout.strip()
            self.assertEqual(run('git','--git-dir',str(remote),'rev-parse',branch).stdout.strip(), retried)
            # The next run is rebuilt from main and replaces the same job's
            # candidate and PR rather than opening a second one.
            run('git','reset','--hard',base)
            (work/'source.txt').write_text('next day\n')
            run('git','add','source.txt')
            run('git','commit','-m','fixture update, next run')
            env['GITHUB_RUN_ID']='124'
            publish()
            self.assertEqual(run('git','--git-dir',str(remote),'show',branch+':source.txt').stdout, 'next day\n')
            seen=[json.loads(x) for x in calls.read_text().splitlines()]
            self.assertEqual(sum(x[:2]==['pr','create'] for x in seen),1, 'the next run reuses the open PR')
            self.assertTrue(any(x[:2]==['pr','edit'] for x in seen), 'the reused PR names the newest run')
            listed=run('git','--git-dir',str(remote),'for-each-ref','--format=%(refname)','refs/heads/automation/').stdout.split()
            self.assertEqual(listed, ['refs/heads/'+branch], 'one candidate branch per workflow and job')
            run('git', 'reset', '--hard', base)
            before_calls = calls.read_text()
            (work/'data/manifest.json').write_text('generated only\n')
            run('git','add','data/manifest.json')
            run('git','commit','-m','generated only')
            publish()
            self.assertEqual(calls.read_text(), before_calls, 'ordinary generated-only changes make no PR')
            run('git','reset','--hard',base)
            env['AUTOMATION_GENERATED_RECONCILIATION']='true'
            for value in ['first reconciliation\n', 'next reconciliation\n']:
                run('git','reset','--hard',base)
                (work/'data/manifest.json').write_text(value)
                run('git','add','data/manifest.json')
                run('git','commit','-m','reconcile generated files')
                publish()
                self.assertEqual(run('git','--git-dir',str(remote),'show','automation/generated-reconciliation:data/manifest.json').stdout,value)
            seen=[json.loads(x) for x in calls.read_text().splitlines()]
            self.assertEqual(sum(x[:2]==['pr','create'] for x in seen),2, 'one data PR and one reused reconciliation PR')
            self.assertEqual(run('git','--git-dir',str(remote),'rev-parse','main').stdout.strip(),base)

class UpdateWorkflowsAreSerialized(unittest.TestCase):
    def test_every_update_workflow_queues_its_runs(self):
        # Runs of one job share a candidate branch, and the lease guards only the
        # moment of the push: an older run must never finish after a newer one.
        script = r'''
const fs = require('fs'), path = require('path'), yaml = require('js-yaml');
const dir = path.join(process.argv[1], '.github/workflows');
const callers = /push-update-pr\.sh|push-data-commit\.sh|commit-with-derived-chain\.sh|push-inventory-sync\.sh|commit-summary-backfill\.sh/;
const bad = [];
for (const f of fs.readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  if (!callers.test(text)) continue;
  const c = yaml.load(text).concurrency;
  const ok = c && typeof c === 'object' && c.group && c['cancel-in-progress'] === false;
  if (!ok) bad.push(f);
}
process.stdout.write(JSON.stringify(bad));
'''
        out = subprocess.run(['node', '-e', script, str(ROOT)], cwd=ROOT, capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), [], 'update workflows without a non-cancelling concurrency group (one run at a time, in order)')

class MergeQueueAllowLines(unittest.TestCase):
    """A queue build holds the queued PR and the PRs ahead of it: each one's approved
    nothing-lost lines count there, and no other PR's (Codex, #3580)."""
    def test_comma_list_honours_only_the_named_prs(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location('nl_score', ROOT / 'scripts/audit/nothing-lost/score.py')
        score = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(score)
        with tempfile.TemporaryDirectory() as folder:
            allow = Path(folder) / 'allow.tsv'
            allow.write_text('\n'.join([
                '*\tlink\tA\tmoved\tnew place\t3504',
                '*\tlink\tB\tmoved\tnew place\t#3600',
                '*\tlink\tC\tmoved\tnew place\t3700',
            ]) + '\n')
            self.assertEqual(score.load_allow(str(allow), '3600'), {('*', 'link', 'B')})
            self.assertEqual(score.load_allow(str(allow), '3600,3504'), {('*', 'link', 'A'), ('*', 'link', 'B')})
            self.assertEqual(score.load_allow(str(allow), ''), set())
            self.assertEqual(len(score.load_allow(str(allow), None)), 3)

    def test_workflow_adds_the_prs_queued_ahead(self):
        text = (ROOT / '.github/workflows/nothing-lost.yml').read_text()
        self.assertIn('merge_group.base_sha }}..HEAD', text)
        self.assertIn('pr="$pr,$ahead"', text)

if __name__ == '__main__':
    unittest.main()
