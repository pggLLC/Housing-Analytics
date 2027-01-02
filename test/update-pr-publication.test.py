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
elif args[:2]==['pr','comment']:
    with open(os.environ['CALLS'] + '.comments', 'a') as f:
        f.write(json.dumps([args[2], open(args[args.index('--body-file')+1]).read()])+'\\n')
elif args[0]=='api' and '/comments' in ' '.join(args):
    sha = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    try: asked = [l for l in open(os.environ['CALLS'] + '.comments') if 'candidate ' + sha + ',' in l]
    except FileNotFoundError: asked = []
    for i, _ in enumerate(asked): print(i + 1)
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
            # A routine update asks nobody for a review: it merges on its checks (paul, 1 Jan 2027).
            self.assertFalse((tmp/'calls.comments').exists(), 'a routine update posts no Codex ask')
            self.assertFalse(any(x[:2]==['pr','merge'] for x in seen), 'with the workflow token, auto-merge is left off')
            # The news refresh still asks Codex for a review on the PR it opened, naming what
            # to check against which source and the files that changed (paul, 31 Dec; 1 Jan).
            news_env = dict(env, GITHUB_WORKFLOW_REF='fixture/repo/.github/workflows/weekly_housing_brief.yml@refs/heads/main', GITHUB_JOB='refresh-policy-briefs')
            run('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=news_env)
            asks=[json.loads(x) for x in (tmp/'calls.comments').read_text().splitlines()]
            self.assertEqual([n for n,_ in asks],['1'], 'one ask, on the news PR just opened')
            ask=asks[0][1]
            self.assertTrue(ask.startswith('@codex review'), ask)
            self.assertIn('against the source it names', ask)
            self.assertIn('- source.txt', ask)
            self.assertIn(run('git','rev-parse','HEAD').stdout.strip(), ask)
            # A retry of the same candidate does not ask twice (Codex, #3604).
            run('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=news_env)
            asks=[json.loads(x) for x in (tmp/'calls.comments').read_text().splitlines()]
            self.assertEqual(len(asks), 1, 'a retry of the same candidate does not ask again')
            run('git','--git-dir',str(remote),'branch','-D','automation/update-weekly_housing_brief-refresh-policy-briefs')
            (tmp/'calls.prs').write_text(json.dumps({branch: 1}))
            publish()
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
            self.assertEqual(sum(x[:2]==['pr','create'] for x in seen),2, 'the next run reuses the open PR (the other create is the news fixture)')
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
            self.assertEqual(sum(x[:2]==['pr','create'] for x in seen),3, 'one data PR, the news fixture and one reused reconciliation PR')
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

class UpdateAppPublication(unittest.TestCase):
    """With the update app set up, the candidate is pushed and its PR opened with the
    app's token, and only codex-clean is dispatched, with the workflow token; a
    failed mint falls back to the workflow token and dispatches all four."""
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        tmp = self.tmp = Path(self.dir.name)
        self.remote, self.work = tmp / 'remote.git', tmp / 'work'
        self.sh('git', 'init', '--bare', str(self.remote), cwd=tmp)
        self.sh('git', 'clone', str(self.remote), str(self.work), cwd=tmp)
        for args in (['checkout', '-b', 'main'], ['config', 'user.name', 'Fixture'], ['config', 'user.email', 'fixture@example.invalid']):
            self.sh('git', *args)
        (self.work / 'source.txt').write_text('base\n')
        self.sh('git', 'add', '.'); self.sh('git', 'commit', '-m', 'base'); self.sh('git', 'push', '-u', 'origin', 'main')
        for name in ['scripts/push-update-pr.sh', '.github/actions/dispatch-ci-checks/dispatch.sh']:
            dest = self.work / name; dest.parent.mkdir(parents=True, exist_ok=True); shutil.copy(ROOT / name, dest)
        bin_dir = tmp / 'bin'; bin_dir.mkdir()
        (bin_dir / 'gh').write_text('''#!/usr/bin/env python3
import json, os, subprocess, sys
args=sys.argv[1:]
with open(os.environ['CALLS'], 'a') as f: f.write(json.dumps({'args': args, 'token': os.environ.get('GH_TOKEN')})+'\\n')
if args[:2]==['pr','create']: print('https://fixture.localhost/pr/1')
elif args[0]=='api': print(subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip())
''')
        (bin_dir / 'gh').chmod(0o755)
        key = tmp / 'app.pem'; key.write_text('not used by the stub\n')
        self.calls = tmp / 'calls'
        self.env = dict(os.environ, PATH=str(bin_dir)+os.pathsep+os.environ['PATH'],
                        GITHUB_ACTIONS='true', GITHUB_REPOSITORY='fixture/repo', GITHUB_RUN_ID='9', GITHUB_JOB='refresh',
                        GITHUB_WORKFLOW_REF='fixture/repo/.github/workflows/fetch-fixture.yml@refs/heads/main',
                        GH_TOKEN='workflow-token', CALLS=str(self.calls), GITHUB_ENV=str(tmp / 'env'), DISPATCH_SLEEP='0',
                        UPDATE_APP_ID='42', UPDATE_APP_KEY_FILE=str(key), UPDATE_APP_PUSH_URL=str(self.remote))
        (self.work / 'source.txt').write_text('updated\n')
        self.sh('git', 'commit', '-am', 'fixture update')
    def tearDown(self): self.dir.cleanup()
    def sh(self, *args, cwd=None, env=None, check=True):
        return subprocess.run(args, cwd=cwd or self.work, env=env, check=check, text=True, capture_output=True)
    def seen(self): return [json.loads(x) for x in self.calls.read_text().splitlines()]
    def test_app_token_opens_the_pr_and_only_codex_clean_is_dispatched(self):
        self.env['UPDATE_APP_TOKEN_CMD'] = 'echo app-token'
        out = self.sh('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=self.env)
        self.assertEqual(self.sh('git', '--git-dir', str(self.remote), 'show', 'automation/update-fetch-fixture-refresh:source.txt').stdout, 'updated\n')
        seen = self.seen()
        prs = [c for c in seen if c['args'][:1] == ['pr']]
        self.assertTrue(prs and all(c['token'] == 'app-token' for c in prs), 'PR list and create use the app token')
        runs = [c for c in seen if c['args'][:2] == ['workflow', 'run']]
        self.assertEqual([c['args'][2] for c in runs], ['codex-clean.yml'], 'only codex-clean is dispatched')
        self.assertTrue(all(c['token'] == 'workflow-token' for c in runs), 'and with the workflow token')
        merges = [c for c in seen if c['args'][:2] == ['pr', 'merge']]
        self.assertEqual(len(merges), 1, 'a routine update opened as the app turns on auto-merge')
        self.assertIn('--auto', merges[0]['args']); self.assertEqual(merges[0]['token'], 'app-token')
        self.assertIn('::add-mask::app-token', out.stdout)
    def test_news_update_is_left_out_of_auto_merge(self):
        self.env['UPDATE_APP_TOKEN_CMD'] = 'echo app-token'
        self.env['GITHUB_WORKFLOW_REF'] = 'fixture/repo/.github/workflows/weekly_housing_brief.yml@refs/heads/main'
        self.env['GITHUB_JOB'] = 'refresh-policy-briefs'
        self.sh('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=self.env)
        self.assertFalse(any(c['args'][:2] == ['pr', 'merge'] for c in self.seen()), 'the news refresh waits for review')
    def test_hud_designation_update_is_left_out_of_auto_merge(self):
        # A new QCT/DDA year changes place figures: it waits for review (figure changes need paul).
        self.env['UPDATE_APP_TOKEN_CMD'] = 'echo app-token'
        self.env['GITHUB_WORKFLOW_REF'] = 'fixture/repo/.github/workflows/cache-hud-gis-data.yml@refs/heads/main'
        self.env['GITHUB_JOB'] = 'cache-hud-gis'
        self.sh('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=self.env)
        seen = self.seen()
        self.assertFalse(any(c['args'][:2] == ['pr', 'merge'] for c in seen), 'the HUD designation cache waits for review')
        self.assertTrue(any(c['args'][:2] == ['pr', 'create'] for c in seen), 'the PR is still opened')
    def test_app_push_drops_the_checkout_token_header(self):
        # actions/checkout persists the workflow token as an http extraheader; the app's
        # push must not send it (Codex, #3599). A local server records what Git sends.
        import http.server, threading
        seen = []
        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(self.headers.get('Authorization'))
                self.send_response(403); self.end_headers()
            def log_message(self, *a): pass
        srv = http.server.HTTPServer(('127.0.0.1', 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        port = srv.server_address[1]
        try:
            self.sh('git', 'config', f'http.http://127.0.0.1:{port}/.extraheader', 'AUTHORIZATION: basic workflow-token')
            self.env['UPDATE_APP_TOKEN_CMD'] = 'echo app-token'
            self.env['UPDATE_APP_PUSH_URL'] = f'http://x-access-token:app-token@127.0.0.1:{port}/repo.git'
            self.env['GIT_TERMINAL_PROMPT'] = '0'
            self.sh('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=self.env, check=False)
        finally:
            srv.shutdown()
        self.assertTrue(seen, 'the push reached the server')
        self.assertFalse(any(h and 'workflow-token' in h for h in seen), f'the checkout header was sent: {seen}')
    def test_failed_mint_falls_back_to_the_workflow_token(self):
        self.env['UPDATE_APP_TOKEN_CMD'] = 'false'
        out = self.sh('bash', 'scripts/push-update-pr.sh', 'origin', 'HEAD:main', env=self.env)
        seen = self.seen()
        self.assertTrue(all(c['token'] == 'workflow-token' for c in seen))
        self.assertEqual(sum(c['args'][:2] == ['workflow', 'run'] for c in seen), 4)
        self.assertIn('Could not mint', out.stdout)

class UpdateAppToken(unittest.TestCase):
    """scripts/lib/update-app-token.sh signs a valid RS256 JWT for the app and asks for a
    token for this repository only."""
    def test_signs_a_jwt_and_scopes_the_token_to_the_repo(self):
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            key = tmp / 'k.pem'
            subprocess.run(['openssl', 'genrsa', '-out', str(key), '2048'], check=True, capture_output=True)
            pub = tmp / 'k.pub'
            subprocess.run(['openssl', 'rsa', '-in', str(key), '-pubout', '-out', str(pub)], check=True, capture_output=True)
            bin_dir = tmp / 'bin'; bin_dir.mkdir()
            (bin_dir / 'curl').write_text('''#!/usr/bin/env python3
import json, os, sys
a=sys.argv[1:]
with open(os.environ['CURLS'],'a') as f: f.write(json.dumps(a)+'\\n')
url=[x for x in a if x.startswith('http')][0]
print(json.dumps({'id': 77} if url.endswith('/installation') else {'token': 'ghs_fixture'}))
''')
            (bin_dir / 'curl').chmod(0o755)
            curls = tmp / 'curls'
            env = dict(os.environ, PATH=str(bin_dir)+os.pathsep+os.environ['PATH'], CURLS=str(curls),
                       UPDATE_APP_ID='42', UPDATE_APP_KEY_FILE=str(key), GITHUB_REPOSITORY='pggLLC/Housing-Analytics')
            out = subprocess.run(['bash', str(ROOT / 'scripts/lib/update-app-token.sh')], env=env, check=True, text=True, capture_output=True)
            self.assertEqual(out.stdout.strip(), 'ghs_fixture')
            calls = [json.loads(x) for x in curls.read_text().splitlines()]
            self.assertTrue(calls[0][-1].endswith('/repos/pggLLC/Housing-Analytics/installation'))
            self.assertTrue(calls[1][-1].endswith('/app/installations/77/access_tokens') or any(x.endswith('/app/installations/77/access_tokens') for x in calls[1]))
            self.assertIn('{"repositories":["Housing-Analytics"]}', calls[1])
            jwt = [x for x in calls[0] if x.startswith('Authorization: Bearer ')][0].split(' ', 2)[2]
            h, p, sig = jwt.split('.')
            import base64
            dec = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
            self.assertEqual(json.loads(dec(p))['iss'], '42')
            (tmp / 'data').write_bytes(f'{h}.{p}'.encode()); (tmp / 'sig').write_bytes(dec(sig))
            ok = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', str(pub), '-signature', str(tmp / 'sig'), str(tmp / 'data')], capture_output=True, text=True)
            self.assertIn('Verified OK', ok.stdout)

class UpdateAppWiring(unittest.TestCase):
    """Every workflow that sets up the bot push key also passes the update app, from the
    data-bots environment only (it holds the key; only main can use it)."""
    def test_every_bot_push_key_step_passes_the_app(self):
        import glob, re
        for p in glob.glob(str(ROOT / '.github/workflows/*.yml')):
            text = Path(p).read_text()
            steps = len(re.findall(r'uses: \./\.github/actions/bot-push-key', text))
            if not steps: continue
            self.assertEqual(text.count('app-key: ${{ secrets.UPDATE_APP_KEY }}'), steps, p)
            self.assertEqual(text.count('app-id: ${{ vars.UPDATE_APP_ID }}'), steps, p)
            self.assertIn("'data-bots'", text, p)
    def test_setup_writes_a_private_key_file_and_never_prints_the_key(self):
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            env = dict(os.environ, APP_ID='42', APP_KEY='-----BEGIN FIXTURE-----', RUNNER_TEMP=str(tmp), GITHUB_ENV=str(tmp / 'env'), BOT_KEY='')
            out = subprocess.run(['bash', str(ROOT / '.github/actions/bot-push-key/setup.sh')], env=env, check=True, text=True, capture_output=True)
            key = tmp / 'update-app-key.pem'
            self.assertEqual(key.read_text(), '-----BEGIN FIXTURE-----\n')
            self.assertEqual(oct(key.stat().st_mode & 0o777), '0o600')
            self.assertIn('UPDATE_APP_ID=42', (tmp / 'env').read_text())
            self.assertIn(f'UPDATE_APP_KEY_FILE={key}', (tmp / 'env').read_text())
            self.assertNotIn('BEGIN FIXTURE', out.stdout + out.stderr + (tmp / 'env').read_text())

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
            # load_allow maps each line to its code (HA #3668), so a 'form' line can be told from a 'moved' one.
            self.assertEqual(score.load_allow(str(allow), '3600'), {('*', 'link', 'B'): 'moved'})
            self.assertEqual(score.load_allow(str(allow), '3600,3504'), {('*', 'link', 'A'): 'moved', ('*', 'link', 'B'): 'moved'})
            self.assertEqual(score.load_allow(str(allow), ''), {})
            self.assertEqual(len(score.load_allow(str(allow), None)), 3)

    def test_workflow_adds_the_prs_queued_ahead(self):
        text = (ROOT / '.github/workflows/nothing-lost.yml').read_text()
        self.assertIn('merge_group.base_sha }}..HEAD', text)
        self.assertIn('pr="$pr,$ahead"', text)

if __name__ == '__main__':
    unittest.main()
