"""A reviewed source-only merge must produce valid publication manifests."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class GeneratedPublication(unittest.TestCase):
    def test_ci_and_deploy_prepare_their_checkout(self):
        for name in ('ci-checks.yml', 'deploy.yml'):
            parsed = subprocess.run(['node', '-e',
                "process.stdout.write(JSON.stringify(require('js-yaml').load(require('fs').readFileSync(process.argv[1], 'utf8'))))",
                str(ROOT/'.github/workflows'/name)], cwd=ROOT, capture_output=True, text=True, check=True)
            workflow = json.loads(parsed.stdout)
            jobs = workflow['jobs']
            relevant = [job for job in jobs.values() if any(
                'prepare-generated-artifacts.sh' in step.get('run', '')
                for step in job.get('steps', []))]
            self.assertTrue(relevant, name)
            for job in relevant:
                steps = job['steps']
                prepare = next(i for i, step in enumerate(steps)
                    if 'prepare-generated-artifacts.sh' in step.get('run', ''))
                self.assertNotIn('if', steps[prepare], name)
                if name == 'deploy.yml':
                    build = next(i for i, step in enumerate(steps)
                        if 'scripts/build-public-site.mjs' in step.get('run', ''))
                    self.assertLess(prepare, build)

    def test_source_only_update_is_prepared_for_publication(self):
        with tempfile.TemporaryDirectory() as folder:
            tree = Path(folder) / 'repo'
            def run(*args, check=True):
                return subprocess.run(args, cwd=tree, capture_output=True, text=True, check=check)
            subprocess.run(['git','clone','--quiet','--shared',str(ROOT),str(tree)],check=True)
            shutil.copy(ROOT/'scripts/prepare-generated-artifacts.sh',tree/'scripts/prepare-generated-artifacts.sh')
            source = tree/'data/update-pr-publication-fixture.json'
            source.write_text(json.dumps({'fixture':'reviewed source update'})+'\n')
            run('git','add','data/update-pr-publication-fixture.json')
            run('git','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','source-only fixture')
            committed = run('git','rev-parse','HEAD').stdout.strip()
            old = (tree/'data/manifest.json').read_bytes()
            prepared = run('bash','scripts/prepare-generated-artifacts.sh',check=False)
            self.assertEqual(prepared.returncode,0,prepared.stdout+prepared.stderr)
            self.assertEqual(run('git','rev-parse','HEAD').stdout.strip(),committed)
            self.assertNotEqual((tree/'data/manifest.json').read_bytes(),old)
            manifest=json.loads((tree/'data/manifest.json').read_text())
            self.assertEqual(manifest['files']['data/update-pr-publication-fixture.json']['bytes'],source.stat().st_size)
            self.assertEqual(source.read_text(),json.dumps({'fixture':'reviewed source update'})+'\n')
            self.assertEqual(run('node','test/file-manifest.test.js',check=False).returncode,0)
            self.assertEqual(run('node','test/data-source-inventory-drift.test.js',check=False).returncode,0)
            self.assertEqual(run('git','diff','--name-only','--','data/update-pr-publication-fixture.json').stdout,'')

if __name__ == '__main__':
    unittest.main()
