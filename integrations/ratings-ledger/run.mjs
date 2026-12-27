import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deepStrictEqual } from 'node:assert'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = join(here, '../..')
const library = 'yibo03884-collab/promptkit'
const version = '0.2.24'
const utf8 = new TextDecoder('utf-8', { fatal: true })
const read = path => utf8.decode(readFileSync(path))

// Materialize an isolated project; the host repository never receives nested manifests.
async function build(temp, online) {
  const merchant = join(temp, 'merchant')
  const ledger = join(merchant, 'ledger')
  mkdirSync(ledger, { recursive: true })
  writeFileSync(join(temp, 'package.json'), '{"private":true,"type":"module"}')
  cpSync(join(here, 'ledger.mbt'), join(ledger, 'ledger.mbt'))
  cpSync(join(here, 'moon.pkg.in'), join(ledger, 'moon.pkg'))
  const modulePath = join(merchant, 'moon.mod')
  const mod = read(join(here, 'moon.mod.in'))
  const moon = (...args) => execFileSync('moon', args, {
    cwd: merchant, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
  })
  const dependency = library + '@' + version
  if (online) {
    writeFileSync(modulePath, mod)
    moon('add', dependency)
    const downloaded = read(join(merchant, '.mooncakes', library, 'moon.mod'))
    if (!downloaded.split(/\r?\n/).some(line => line.trim() === 'version = "' + version + '"')) {
      throw new Error('安装的版本与 ' + dependency + ' 不符')
    }
  } else {
    writeFileSync(modulePath, mod + '\nimport {\n  "' + dependency + '",\n}\n')
    writeFileSync(join(temp, 'moon.work'), 'members = ["./merchant", "./library"]\n')
    const local = join(temp, 'library')
    mkdirSync(local)
    cpSync(join(root, 'moon.mod'), join(local, 'moon.mod'))
    cpSync(join(root, 'src'), join(local, 'src'), { recursive: true })
  }
  moon('check', '--target', 'js', '--deny-warn')
  const messages = moon('build', '--target', 'js', '--release', '--output-json', 'ledger')
  const artifact = messages.trim().split(/\r?\n/).map(line => JSON.parse(line)).find(item =>
    item.$message_type === 'artifact' && item.target_backend === 'js' &&
    item.package === 'shop/ratings-ledger/ledger')
  if (!artifact) throw new Error('未找到评分应用的 JS 输出')
  const { analyze } = await import(pathToFileURL(artifact.path).href)
  return (replies, originals) => JSON.parse(analyze(replies, originals))
}

async function run() {
  const args = process.argv.slice(2)
  const online = args[0] === '--registry'
  if (online) args.shift()
  const check = args.length === 1 && args[0] === '--check'
  const evidence = args.length === 1 && args[0] === '--evidence'
  if (!check && !evidence && (args.length !== 2 || args.some(s => s.startsWith('--')))) {
    throw new Error('用法 node run.mjs [--registry] (--check | --evidence | 回复.jsonl 原单.jsonl)')
  }

  const examples = join(root, 'examples/paired-run/data')
  const replies = read(check || evidence ? join(examples, 'ratings-large-b.jsonl') : args[0])
  const originals = read(check || evidence ? join(examples, 'ratings-reference.jsonl') : args[1])
  const temp = mkdtempSync(join(tmpdir(), 'pk-ratings-'))
  try {
    const analyze = await build(temp, online)
    if (check || evidence) {
      const { verify } = await import('./verify.mjs')
      const result = verify(analyze, replies, originals)
      if (check) {
        deepStrictEqual(result, JSON.parse(read(join(here, 'evidence.json'))))
        console.log('ratings-ledger OK (' + (online ? library + '@' + version : 'local') +
          '): 100 rows, 87 verified, 13 held, 3 wrong destinations. Simulated review: 34 follow-ups.')
      } else {
        console.log(JSON.stringify(result, null, 2))
      }
      return 0
    }
    const result = analyze(replies, originals)
    console.log(JSON.stringify(result, null, 2))
    return { ready: 0, hold: 1, invalid: 2 }[result.status] ?? 2
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

try {
  process.exitCode = await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
