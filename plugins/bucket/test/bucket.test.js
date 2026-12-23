import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')
const localTestShim = path.resolve(__dirname, '../../../../crunes-cli/src/test/index.js')

const { installCrunesTestHooks } = await import(
  fs.existsSync(localTestShim) ? pathToFileURL(localTestShim).href : '@darkrymit/crunes-cli/test'
)
installCrunesTestHooks({ pluginRoot: pluginDir })
const { parseReadme, toId } = await import('../src/bucket.js')

function runCrunes(cwd, args, env) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, env, encoding: 'utf8' })
}

describe('bucket.js (pure unit)', () => {
  it('normalizes ids and parses README title + summary', () => {
    assert.equal(toId('My Notes_v1!'), 'my-notes_v1')
    const parsed = parseReadme('# Project Alpha\n\n[![badge](url)]\n\nFirst paragraph summary.\n\nSecond paragraph.\n')
    assert.deepEqual(parsed, { title: 'Project Alpha', summary: 'First paragraph summary.' })
  })
})

describe('bucket.rune.js (E2E isolate)', () => {
  it('creates, registers, finds, labels, renames, and deletes buckets in isolated-vm', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-bucket-test-'))
    try {
      const storeDir = path.join(tmp, 'store')
      const homeDir = path.join(tmp, 'home')
      const workDir = path.join(tmp, 'work')
      fs.mkdirSync(storeDir, { recursive: true })
      fs.mkdirSync(homeDir, { recursive: true })
      fs.mkdirSync(path.join(workDir, '.crunes'), { recursive: true })
      fs.writeFileSync(
        path.join(storeDir, 'plugins.json'),
        JSON.stringify({
          format: '1',
          plugins: {
            'local@bucket': {
              version: '1.0.0',
              path: pluginDir,
              cacheDir: pluginDir,
              local: true,
              installedAt: new Date().toISOString(),
              consentedPermissions: {
                bucket: {
                  allow: [
                    'fs.read:**',
                    'fs.read:/**',
                    'fs.read:C:/**',
                    'fs.read:D:/**',
                    'fs.read:~/.bucket/buckets.json',
                    'fs.write:**',
                    'fs.write:/**',
                    'fs.write:C:/**',
                    'fs.write:D:/**',
                    'fs.write:~/.bucket/buckets.json',
                    'fs.mkdir:**',
                    'fs.mkdir:/**',
                    'fs.mkdir:C:/**',
                    'fs.mkdir:D:/**',
                    'fs.rm:**',
                    'fs.rm:/**',
                    'fs.rm:C:/**',
                    'fs.rm:D:/**',
                    'fs.glob:**::*',
                    'fs.glob:/**::*',
                    'fs.glob:C:/**::*',
                    'fs.glob:D:/**::*',
                    'shell.run:git *',
                  ],
                  deny: [],
                },
              },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(workDir, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          plugins: {
            'local@bucket': true,
          },
        }),
        'utf8'
      )

      const env = { ...process.env, CRUNES_STORE: storeDir, HOME: homeDir, USERPROFILE: homeDir }

      const newOut = runCrunes(workDir, ['-p', 'run', 'bucket', 'new', 'notes', '--label', 'docs'], env)
      assert.match(newOut, /notes/)
      assert.ok(fs.existsSync(path.join(homeDir, '.bucket', 'notes')))
      assert.ok(fs.existsSync(path.join(homeDir, '.bucket', 'buckets.json')))

      fs.writeFileSync(
        path.join(homeDir, '.bucket', 'notes', 'README.md'),
        '# Notes Bucket\n\nPersonal engineering notes.\n',
        'utf8'
      )

      const findOut = runCrunes(workDir, ['-p', 'run', 'bucket', 'find', 'engineering'], env)
      assert.match(findOut, /notes/)
      assert.match(findOut, /Notes Bucket/)

      const whereOut = runCrunes(workDir, ['-p', 'run', 'bucket', 'where', 'docs'], env)
      assert.match(whereOut, /\.bucket\/notes/)

      runCrunes(workDir, ['-p', 'run', 'bucket', 'label', 'add', 'notes', 'archive'], env)
      const labelList = runCrunes(workDir, ['-p', 'run', 'bucket', 'label', 'list'], env)
      assert.match(labelList, /archive\s+1/)

      // Same length, so only the time tells the README changed.
      const readme = path.join(homeDir, '.bucket', 'notes', 'README.md')
      fs.writeFileSync(readme, '# Notes Bucket\n\nPersonal gardening   notes.\n', 'utf8')
      fs.utimesSync(readme, new Date(), new Date(Date.now() + 5000))
      assert.match(runCrunes(workDir, ['-p', 'run', 'bucket', 'find', 'gardening'], env), /notes/)

      // Every refusal is checked with --dry-run, so a guard that fails here deletes nothing.
      const git = (dir, ...args) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', dir, ...args], { env, encoding: 'utf8', stdio: 'pipe' })
      const repo = name => {
        const dir = path.join(homeDir, 'repos', name)
        const remote = path.join(homeDir, 'remotes', name)
        fs.mkdirSync(dir, { recursive: true })
        execFileSync('git', ['init', '-q', '--bare', remote], { env })
        git(dir, 'init', '-q')
        fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
        git(dir, 'add', 'a.txt')
        git(dir, 'commit', '-qm', 'a')
        git(dir, 'remote', 'add', 'origin', remote)
        git(dir, 'push', '-q', 'origin', 'HEAD')
        return dir
      }
      const plan = dir => {
        const id = path.basename(dir)
        runCrunes(workDir, ['-p', 'run', 'bucket', 'register', dir], env)
        try {
          return runCrunes(workDir, ['-p', 'run', 'bucket', 'delete', id, '--dry-run'], { ...env, NO_COLOR: '1' })
        } catch (err) {
          return `${err.stdout}${err.stderr}`
        }
      }

      const pushed = repo('pushed')
      fs.writeFileSync(path.join(pushed, '.gitignore'), '.env\n')
      git(pushed, 'add', '.gitignore')
      git(pushed, 'commit', '-qm', 'ignore')
      git(pushed, 'push', '-q', 'origin', 'HEAD')
      assert.match(plan(pushed), /would delete/)

      const stashed = repo('stashed')
      fs.writeFileSync(path.join(stashed, 'a.txt'), 'changed\n')
      git(stashed, 'stash')
      assert.match(plan(stashed), /refusing to delete stashed: 1 stash/)

      const detached = repo('detached')
      git(detached, 'checkout', '-q', '--detach')
      git(detached, 'commit', '-q', '--allow-empty', '-m', 'b')
      assert.match(plan(detached), /refusing to delete detached: 1 commit/)

      const broken = repo('broken')
      fs.rmSync(path.join(broken, '.git', 'HEAD'))
      assert.match(plan(broken), /refusing to delete broken: git cannot read/)

      const outer = path.join(homeDir, 'outer')
      fs.mkdirSync(outer)
      fs.renameSync(repo('inner'), path.join(outer, 'inner'))
      fs.writeFileSync(path.join(outer, 'inner', 'new.txt'), 'new\n')
      assert.match(plan(outer), /refusing to delete outer: 1 uncommitted change.*outer\/inner/)

      assert.match(plan(tmp), /refusing to delete .*home folder/)

      const delOut = runCrunes(workDir, ['-p', 'run', 'bucket', 'delete', 'notes', '--yes'], env)
      assert.match(delOut, /deleted/)
      assert.ok(!fs.existsSync(path.join(homeDir, '.bucket', 'notes')))
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
