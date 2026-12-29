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
            branch='automation/update-123-refresh-1'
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

if __name__ == '__main__':
    unittest.main()
