import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { maskConfig, maskUrlCredentials, maskValue } from '../src/mask.js'
import { keyNames, keyStatus, parseEnv, scrub } from '../src/env.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, encoding: 'utf8' })
}

describe('mask (pure unit)', () => {
  it('masks short and long sensitive values and scrubs URL credentials', () => {
    assert.equal(maskValue('abc'), '••••')
    assert.equal(maskValue('supersecret123'), 'su••••••23')
    assert.equal(
      maskUrlCredentials('postgres://admin:hunter2@db.internal:5432/app'),
      'postgres://admin:••••@db.internal:5432/app'
    )
  })

  it('masks .env and .json configs and filters by wanted keys', () => {
    const env = [
      '# service config',
      'PORT=8080',
      'API_KEY=sk-1234567890abcdef',
      'DATABASE_URL=postgres://user:pass123@localhost:5432/db',
    ].join('\n')

    const maskedEnv = maskConfig(env, '.env')
    assert.match(maskedEnv, /PORT=8080/)
    assert.match(maskedEnv, /API_KEY=sk••••••ef/)
    assert.match(maskedEnv, /DATABASE_URL=postgres:\/\/user:••••@localhost:5432\/db/)
    assert.doesNotMatch(maskedEnv, /pass123/)

    const filteredJson = maskConfig(
      JSON.stringify({ port: 3000, apiSecret: 'topsecret99', host: 'localhost' }),
      'config.json',
      ['port', 'apisecret']
    )
    const parsed = JSON.parse(filteredJson)
    assert.deepEqual(parsed, { port: 3000, apiSecret: 'to••••••99' })
  })

  it('masks commented assignments and keeps the rest of the comment readable', () => {
    const out = maskConfig(
      [
        '# service config',
        '# DB_PASSWORD=fakecommentedpw',
        '#;  OLD_API_KEY=fakeoldvalue1',
        '; WEBHOOK_SECRET = fakehookvalue',
        '# PORT=8080',
        '# Run with: ./mvnw quarkus:dev',
        '# Auth: see the wiki',
        '# Secret: stored in vault',
      ].join('\n'),
      '.env'
    )
    for (const leak of ['fakecommentedpw', 'fakeoldvalue1', 'fakehookvalue']) assert.ok(!out.includes(leak), leak)
    assert.match(out, /^# service config$/m)
    assert.match(out, /^# DB_PASSWORD=fa••••••pw$/m)
    assert.match(out, /^#; {2}OLD_API_KEY=fa••••••e1$/m)
    assert.match(out, /^# PORT=8080$/m)
    assert.match(out, /^# Run with: \.\/mvnw quarkus:dev$/m)
    assert.match(out, /^# Auth: see the wiki$/m)
    assert.match(out, /^# Secret: stored in vault$/m)
  })

  it('treats names that are or end in key as sensitive, but not words that merely contain it', () => {
    const out = maskConfig(
      ['PROD_ELEVEN_KEY=fakevalue-one', 'key=fakevalue-two', 'app.signing.key=fakevalue-three', 'KEYBOARD=qwerty-layout', 'MONKEY=banana-split'].join('\n'),
      'app.properties'
    )
    assert.doesNotMatch(out, /fakevalue/)
    assert.match(out, /^KEYBOARD=qwerty-layout$/m)
    assert.match(out, /^MONKEY=banana-split$/m)
  })

  it('masks known token shapes under any name, in comments, plain lines and JSON', () => {
    const tokens = ['sk_1a2b3c4d5e6f7a8b9c0d', 'ghp_1a2b3c4d5e6f7a8b9c0d', 'AIza1a2b3c4d5e6f7a8b9c0d', 'tvly-dev-1a2b3c4d5e6f7a8b', 'eyJ1a2b3c4d5e6f.7a8b9c0d']
    const env = tokens.flatMap((t, i) => [`THING_${i}=${t}`, `# previously ${t} was used`, `  ${t}`]).join('\n')
    const out = maskConfig(env, '.env')
    const json = maskConfig(JSON.stringify({ thing: tokens[0], list: tokens }), 'config.json')
    for (const t of tokens) {
      assert.ok(!out.includes(t), t)
      assert.ok(!json.includes(t), t)
    }
    assert.match(out, /^# previously sk••••••0d was used$/m)
    assert.equal(maskConfig('NAME=risk_assessment_module', '.env'), 'NAME=risk_assessment_module')
  })

  // xLEAKx stands for the secret; each of these is a real config format, printed in full or in part before.
  const leaks = {
    'a URL password without a user name': ['.env', 'CACHE=redis://:xLEAKx@h:6379'],
    'a token in place of the user name': ['.env', 'REPO=https://xLEAKx@github.com/a/b'],
    'a URL password holding an @': ['.env', 'DB=postgres://bob:ab@xLEAKx@h/db'],
    'a URL password holding a slash': ['.env', 'DB=postgres://bob:ab/xLEAKx@h/db'],
    'a password parameter in a URL': ['.env', 'DB=jdbc:postgresql://h/db?user=a&password=xLEAKx&ssl=true'],
    'a connection string': ['.env', 'CONN=Server=h;User=a;Password=xLEAKx;Pooling=true'],
    'an account key ending in =': ['.env', 'CONN=AccountName=a;AccountKey=xLEAKx==;Suffix=b'],
    'a passphrase': ['.env', 'KEY_PASSPHRASE=xLEAKxabcd'],
    'a short pass name': ['.env', 'DB_PASS=xLEAKxabcd'],
    'a camel-case key': ['a.properties', 'app.encryptionKey=xLEAKxabcd'],
    'a quoted value over several lines': ['.env', 'API_SECRET="first\nxLEAKx\nxLEAKx=2"\nPORT=1'],
    'a continued line': ['a.properties', 'db.password=first\\\n  xLEAKx\\\n  xLEAKx=2\nport=1'],
    'JSON inside a value': ['.env', 'CONFIG={"user":"a","password":"xLEAKx"}'],
    'a space-separated directive': ['redis.conf', 'requirepass xLEAKx'],
    'a space-separated directive whose value holds a colon': ['redis.conf', 'requirepass ab:xLEAKx'],
    'a YAML block': ['a.yml', 'password: |\n  xLEAKx\n  xLEAKx: 2\nport: 1'],
    'a YAML list': ['a.yml', 'tokens:\n  - xLEAKx\n- xLEAKx\nport: 1'],
    'a YAML map': ['a.yml', 'credentials:\n  value: xLEAKx\nport: 1'],
    'a YAML name and value pair': ['a.yml', 'env:\n  - name: API_KEY\n    value: xLEAKx\n  - name: MODE\n    value: fast'],
    'a flag and its value in a YAML list on one line': ['compose.yml', 'command: ["node", "s.js", "--token", "xLEAKx"]\nport: 1'],
    'a flag and its value on two YAML list lines': ['compose.yml', 'command:\n  - --token\n  - xLEAKx\nport: 1'],
    'a flag and its value in a JSON list': ['a.json', '{"args":["--port","80","--token","xLEAKx"]}'],
    'a braced block': ['a.tfvars', 'secrets = {\n  github = "xLEAKx"\n  more = { a = "xLEAKx" }\n}\nport = 1'],
    'a Kubernetes Secret': ['s.yml', 'apiVersion: v1\nkind: Secret\ndata:\n  a: xLEAKx\nstringData:\n  plain: xLEAKx\nport: 1'],
    'a netrc line': ['.netrc', 'machine h login ada password xLEAKx'],
    'a commented redis password': ['redis.conf', '# requirepass xLEAKx\nport=1'],
    'a redis user': ['redis.conf', 'user alice on >xLEAKx ~* +@all'],
    'a Dockerfile ENV': ['Dockerfile', 'FROM node:24\nENV DB_PASSWORD xLEAKx'],
    'an nginx header': ['nginx.conf', 'proxy_set_header Authorization "Bearer xLEAKx1abc";'],
    'a bearer or basic credential under any name': ['.env', 'HEADER_A=Bearer xLEAKx12\nHEADER_B=Basic eLEAK6eA=='],
    'the credentials of a curl call': ['run.sh', 'curl -s -u joe:xLEAKx https://h/a'],
    'a number in JSON': ['a.json', '{"password": 8675309}'],
    'a JSON name and value pair': ['a.json', '{"env":[{"name":"API_KEY","value":"xLEAKx"},{"name":"MODE","value":"fast"}]}'],
    'JSON nested under a sensitive name': ['a.json', '{"credentials":{"value":"xLEAKx","pins":[8675309]}}'],
  }
  for (const [name, [file, text]] of Object.entries(leaks)) {
    it(`masks ${name}`, () => {
      const out = maskConfig(text, file)
      assert.doesNotMatch(out, /LEAK|8675309/)
      if (/port[=:] ?1/i.test(text)) assert.match(out, /^port= ?1$/im)
      if (text.includes('fast')) assert.match(out, /fast/)
    })
  }

  it('keeps what is not secret readable', () => {
    const plain = [
      'SITE=https://example.com:8080/a?page=2',
      'REPO=ssh://git@github.com/a/b.git',
      'HOSTS=postgres://a.example,b.example',
      'WIN_PATH=C:\\dir\\',
      "MOTD='it is fine",
      'NOTE=Basic setup, bearer of news',
      'CMD=["node", "--port", "80"]',
      'labels={',
      'team="core"',
      '}',
      'NEXT=visible',
    ].join('\n')
    assert.equal(maskConfig(plain, '.env'), plain)
    assert.equal(maskConfig("PASSWORD='unclosed-value\nNEXT=visible", '.env').split('\n')[1], 'NEXT=visible')
    assert.equal(
      maskConfig('DB=postgres://a:xx@h1,postgres://b:yy@h2', '.env'),
      'DB=postgres://a:••••@h1,postgres://b:••••@h2'
    )
    assert.match(maskConfig('{"secure":true,"password":null,"port":80}', 'a.json'), /"secure": true,\s+"password": null,\s+"port": 80/)
  })

  it('reads author as a word of its own, not as auth', () => {
    const json = JSON.stringify({ author: { name: 'Ada Example', url: 'https://ada.example' } }, null, 2)
    assert.equal(maskConfig(json, 'package.json'), json)
    assert.doesNotMatch(maskConfig('{"Authorization":"Bearer-xLEAKx"}', 'a.json'), /LEAK/)
  })

  it('stays fast on a very long value', () => {
    const started = Date.now()
    maskConfig(`A=${'a'.repeat(200_000)}\nB=http://${'a:'.repeat(20_000)}`, '.env')
    assert.ok(Date.now() - started < 1000)
  })

  it('does not quote the file when its JSON is broken', () => {
    assert.throws(() => maskConfig('{"password": xLEAKx}', 'a.json'), err => !/LEAK/.test(err.message) && /not valid JSON/.test(err.message))
  })

  it('masks private key blocks whole', () => {
    const block = ['-----BEGIN PRIVATE KEY-----', 'ZmFrZWtleWJvZHk=', 'c2Vjb25kbGluZQ==', '-----END PRIVATE KEY-----']
    const out = maskConfig(['A=1', ...block, 'B=2', `CERT="${block.join('\n')}"`, 'C=3'].join('\n'), '.env')
    assert.doesNotMatch(out, /ZmFrZWtleWJvZHk|c2Vjb25kbGluZQ/)
    assert.match(out, /^A=1$/m)
    assert.match(out, /^B=2$/m)
    assert.match(out, /^C=3$/m)
    assert.doesNotMatch(maskConfig(JSON.stringify({ pem: block.join('\n') }), 'a.json'), /ZmFrZWtleWJvZHk/)
    assert.equal(maskConfig(['A=1', ...block, 'B=2'].join('\n'), '.env', ['b']), 'B=2')
  })
})

describe('env (pure unit)', () => {
  it('parses quotes, comments, export, empty values and lets the last assignment win', () => {
    const env = parseEnv(
      [
        '# OLD=commented',
        'A=first',
        'export B = "two words" # note',
        "C='single # kept'",
        'EMPTY=',
        'NOTE= # only a comment',
        'HASH=ab#cd # trailing',
        'PEM="line1\\nline2"',
        'MULTI="one',
        'two"',
        'A=last',
      ].join('\r\n')
    )
    assert.deepEqual(Object.fromEntries(env), {
      A: 'last', B: 'two words', C: 'single # kept', EMPTY: '', NOTE: '', HASH: 'ab#cd', PEM: 'line1\nline2', MULTI: 'one\r\ntwo',
    })
    assert.deepEqual(['A', 'EMPTY', 'OLD', 'a'].map(k => keyStatus(env, k)), ['set', 'empty', 'missing', 'missing'])
  })

  it('joins --key and --keys without duplicates and keeps their case', () => {
    assert.deepEqual(keyNames('A', ' b, A ,'), ['A', 'b'])
    assert.deepEqual(keyNames(undefined, undefined), [])
  })

  it('scrubs every occurrence, longest value first, and leaves very short values', () => {
    assert.equal(scrub('x fake-key-12 y fake-key-12', ['fake-key-12']), 'x *** y ***')
    assert.equal(scrub('fake-key-12', ['fake', 'fake-key-12']), '***')
    assert.equal(scrub('first-line\nsecond-line', ['first-line\r\nsecond-line']), '***\n***')
    assert.equal(scrub('port 80', ['80']), 'port 80')
  })
})

describe('secret.rune.js (E2E isolate)', () => {
  it('checks keys and runs a command with only the named keys, never printing a value', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-secret-run-'))
    const fail = args => {
      try {
        runCrunes(tmp, args)
      } catch (err) {
        return `${err.stdout}${err.stderr}`
      }
      return assert.fail(`expected a failure: ${args.join(' ')}`)
    }
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'secret'), { recursive: true })
      const manifest = JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8'))
      const { permissions } = manifest.runes.secret.run
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({ format: '1', runes: { secret: { run: { command: '.crunes/runes/secret/index.rune.js', permissions } } } })
      )
      fs.writeFileSync(path.join(tmp, '.env'), 'FAKE_A=fake-value-one\nFAKE_B=fake-value-two\nFAKE_EMPTY=\n')
      fs.writeFileSync(
        path.join(tmp, 'show.js'),
        "console.log('A', process.env.FAKE_A, 'B', process.env.FAKE_B); console.error('err', process.env.FAKE_A); process.exit(Number(process.argv[2] || 0))"
      )
      const secret = (...args) => ['-p', 'run', 'secret', ...args]

      const check = runCrunes(tmp, secret('check', '.env', '--keys', 'FAKE_A,FAKE_EMPTY,FAKE_NONE'))
      assert.match(check, /FAKE_A: set\nFAKE_EMPTY: empty\nFAKE_NONE: missing/)
      assert.doesNotMatch(check, /fake-value/)

      const ok = runCrunes(tmp, secret('run', '.env', '--key', 'FAKE_A', 'node show.js'))
      assert.match(ok, /A \*\*\* B undefined/)
      assert.match(ok, /err \*\*\*/)
      assert.doesNotMatch(ok, /fake-value/)

      const expanded = runCrunes(tmp, secret('run', '.env', '--key', 'FAKE_A', 'echo "got $FAKE_A"'))
      assert.match(expanded, /got \*\*\*/)

      const failed = fail(secret('run', '.env', '--keys', 'FAKE_A,FAKE_B', 'node show.js 3'))
      assert.match(failed, /exited with code 3/)
      assert.match(failed, /A \*\*\* B \*\*\*/)
      assert.doesNotMatch(failed, /fake-value/)

      assert.match(fail(secret('run', '.env', '--keys', 'FAKE_A,FAKE_EMPTY', 'node show.js')), /not set in \.env: FAKE_EMPTY/)
      assert.match(fail(secret('run', '.env', 'node show.js')), /--key/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('reads .env and .json files with masking and --key / --keys filtering', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-secret-test-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'secret'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            secret: {
              run: {
                command: '.crunes/runes/secret/index.rune.js',
                permissions: JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8')).runes.secret.run.permissions,
              },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(tmp, '.env'),
        'HOST=localhost\nDB_PASSWORD=mysecretpassword\nREDIS_URL=redis://default:s3cr3t@cache:6379\n',
        'utf8'
      )
      fs.writeFileSync(
        path.join(tmp, 'app.json'),
        JSON.stringify({ port: 8080, token: 'ghp_1234567890abcdef' }),
        'utf8'
      )

      const envOut = runCrunes(tmp, ['-p', 'run', 'secret', 'read', '.env'])
      assert.match(envOut, /HOST=localhost/)
      // Installed with -g it serves any folder, so a place outside the current one has to work too.
      const far = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-far-'))
      try {
        fs.writeFileSync(path.join(far, '.env'), 'HOST=distant\n')
        assert.match(runCrunes(tmp, ['-p', 'run', 'secret', 'read', path.join(far, '.env')]), /HOST=distant/)
      } finally {
        fs.rmSync(far, { recursive: true, force: true })
      }
      assert.match(runCrunes(tmp, ['-p', 'run', 'secret', 'read', '.crunes/../.env']), /HOST=localhost/)
      assert.match(envOut, /DB_PASSWORD=my••••••rd/)
      assert.match(envOut, /REDIS_URL=redis:\/\/default:••••@cache:6379/)
      assert.doesNotMatch(envOut, /mysecretpassword/)
      assert.doesNotMatch(envOut, /s3cr3t/)

      const keyOut = runCrunes(tmp, ['-p', 'run', 'secret', 'read', '.env', '--key', 'HOST'])
      assert.match(keyOut, /HOST=localhost/)
      assert.doesNotMatch(keyOut, /DB_PASSWORD/)

      const jsonOut = runCrunes(tmp, ['-p', 'run', 'secret', 'read', 'app.json', '--keys', 'port,token'])
      assert.match(jsonOut, /"port": 8080/)
      assert.match(jsonOut, /"token": "gh••••••ef"/)
      assert.doesNotMatch(jsonOut, /ghp_1234567890abcdef/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
