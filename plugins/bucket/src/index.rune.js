import { rune, section } from '@utils'
import {
  createBucket,
  deleteBucketPlan,
  deregisterBucket,
  infoBucket,
  labelCounts,
  listBuckets,
  registerBucket,
  relabelBucket,
  removeBucket,
  renameBucket,
  resolveBucket,
  searchBuckets,
  withRegistry,
} from './bucket.js'

const REGISTRY_LOCATION = '~/.bucket/buckets.json'
const DEFAULT_ROOT = '~/.bucket'

function bucketTable(buckets) {
  return {
    type: 'table',
    columns: ['ID', 'Labels', 'Path', 'Title', 'Summary'],
    rows: buckets.map(b => [b.id, b.labels.join(','), b.path, b.readme?.title ?? '', b.readme?.summary ?? '']),
  }
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function asArray(val) {
  if (!val) return []
  return Array.isArray(val) ? val : [val]
}


export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('new', 'Create a folder for a new bucket and register it', c => {
      c.positional('<id>', 'Bucket id')
       .option('--in <dir>', 'Parent folder (default: ~/.bucket)')
       .option('--git', 'Run git init in the new folder', false)
       .option('-l, --label <name>', 'Label to attach (repeatable)')
    })
    .command('register', 'Index an existing folder; nothing is moved', c => {
      c.positional('<dir>', 'Folder path')
       .option('--id <id>', 'Bucket id (default: folder name)')
       .option('-l, --label <name>', 'Label to attach (repeatable)')
    })
    .command('deregister', 'Drop a bucket from the index; its folder is untouched', c => {
      c.positional('<id>', 'Bucket id')
    })
    .command('delete', 'Delete the folder and deregister; refuses while it holds git work found nowhere else', c => {
      c.positional('<id>', 'Bucket id')
       .option('--dry-run', 'Show what would be deleted, delete nothing', false)
       .option('-y, --yes', 'Confirm deletion', false)
    })
    .command('rename', 'Change a bucket id (folder is not renamed)', c => {
      c.positional('<id>', 'Current bucket id')
       .positional('<newId>', 'New bucket id')
    })
    .command('info', 'Path, labels, README title and summary, git state', c => {
      c.positional('<id>', 'Bucket id')
       .option('--json', 'Print JSON', false)
    })
    .command('where', 'Print the path of the bucket whose id or label matches', c => {
      c.positional('<name>', 'Bucket id or label')
       .option('-l, --label <name>', 'Filter by label')
    })
    .command('find', 'Search ids, labels, and README titles/summaries', c => {
      c.positional('<words...>', 'Search terms')
       .option('-n, --limit <number>', 'Maximum results', '20')
       .option('-l, --label <name>', 'Filter by label')
       .option('--json', 'Print JSON', false)
    })
    .command('list', 'List registered buckets', c => {
      c.option('-l, --label <name>', 'Filter by label')
       .option('--json', 'Print JSON', false)
    })
    .command('label', 'Add, remove, and list labels', c => {
      c.command('add', 'Attach labels to a bucket', s => {
        s.positional('<id>', 'Bucket id').positional('<labels...>', 'Labels to add')
      })
       .command('rm', 'Remove labels from a bucket', s => {
         s.positional('<id>', 'Bucket id').positional('<labels...>', 'Labels to remove')
       })
       .command('list', 'Every label with its bucket count', s => {
         s.option('--json', 'Print JSON', false)
       })
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command

  return withRegistry(REGISTRY_LOCATION, async reg => {
    const labels = asArray(parsed.label)

    if (cmd === 'new') {
      const b = await createBucket(reg, {
        id: parsed.id,
        parent: parsed.in,
        defaultRoot: DEFAULT_ROOT,
        git: Boolean(parsed.git),
        labels,
      })
      return [section.create('bucket:new', { type: 'text', content: b.path, bucket: b })]
    }

    if (cmd === 'register') {
      const b = await registerBucket(reg, { dir: parsed.dir, id: parsed.id, labels })
      return [section.create('bucket:register', { type: 'markdown', content: `${b.id} -> ${b.path}`, bucket: b })]
    }

    if (cmd === 'deregister') {
      const b = deregisterBucket(reg, parsed.id)
      return [section.create('bucket:deregister', { type: 'markdown', content: `deregistered ${b.id} (folder kept: ${b.path})` })]
    }

    if (cmd === 'delete') {
      const plan = await deleteBucketPlan(reg, parsed.id)
      const size = `${plan.files} files, ${plan.capped ? 'over ' : ''}${fmtBytes(plan.bytes)}`
      if (parsed['dry-run'] || parsed.dryRun) {
        return [section.create('bucket:delete', { type: 'markdown', content: `would delete ${plan.bucket.path} (${size})` })]
      }
      if (!parsed.yes) {
        throw new Error('pass --yes to delete (or --dry-run to preview)')
      }
      await removeBucket(reg, parsed.id)
      return [section.create('bucket:delete', { type: 'markdown', content: `deleted ${plan.bucket.path}` })]
    }

    if (cmd === 'rename') {
      const b = await renameBucket(reg, parsed.id, parsed.newId)
      return [section.create('bucket:rename', { type: 'markdown', content: `${parsed.id} -> ${b.id}`, bucket: b })]
    }

    if (cmd === 'info') {
      const b = await infoBucket(reg, parsed.id)
      if (parsed.json) {
        return [section.create('bucket:info', { type: 'json', value: b })]
      }
      const pairs = [['id', b.id], ['labels', b.labels.join(',') || '-'], ['path', b.path]]
      if (b.readme?.title) pairs.push(['title', b.readme.title])
      if (b.readme?.summary) pairs.push(['summary', b.readme.summary])
      if (b.git) {
        pairs.push(['git', b.git.unreadable ? 'cannot be read' : `${b.git.branch || '-'} · ${b.git.dirty} uncommitted · ${b.git.unpushed} unpushed · ${b.git.stashes} stashed · ${b.git.remote || 'no remote'}`])
      }
      return [section.create('bucket:info', { type: 'kv', pairs, bucket: b })]
    }

    if (cmd === 'where') {
      const hits = await resolveBucket(reg, parsed.name, labels)
      if (hits.length === 1) {
        return [section.create('bucket:where', { type: 'text', content: hits[0].path, bucket: hits[0] })]
      }
      if (!hits.length) {
        throw new Error(`no bucket with id or label "${parsed.name}"`)
      }
      throw new Error(`"${parsed.name}" matches ${hits.length} buckets; use an id`)
    }

    if (cmd === 'find') {
      const query = Array.isArray(parsed.words) ? parsed.words.join(' ') : String(parsed.words || '')
      const hits = await searchBuckets(reg, query, Number(parsed.limit) || 20, labels)
      if (parsed.json) {
        return [section.create('bucket:find', { type: 'json', value: hits })]
      }
      if (!hits.length) throw new Error('no matching buckets')
      return [section.create('bucket:find', { ...bucketTable(hits), buckets: hits })]
    }

    if (cmd === 'list') {
      const rows = await listBuckets(reg, labels)
      if (parsed.json) {
        return [section.create('bucket:list', { type: 'json', value: rows })]
      }
      if (!rows.length) return [section.create('bucket:list', { type: 'markdown', content: 'no buckets', buckets: rows })]
      return [section.create('bucket:list', { ...bucketTable(rows), buckets: rows })]
    }

    if (cmd === 'label add') {
      const b = await relabelBucket(reg, parsed.id, { add: asArray(parsed.labels) })
      return [section.create('bucket:label', { type: 'markdown', content: `${b.id}: ${b.labels.join(',')}`, bucket: b })]
    }

    if (cmd === 'label rm') {
      const b = await relabelBucket(reg, parsed.id, { remove: asArray(parsed.labels) })
      return [section.create('bucket:label', { type: 'markdown', content: `${b.id}: ${b.labels.join(',') || '(no labels)'}`, bucket: b })]
    }

    if (cmd === 'label list') {
      const counts = labelCounts(reg)
      if (parsed.json) {
        return [section.create('bucket:label', { type: 'json', value: counts })]
      }
      if (!counts.length) return [section.create('bucket:label', { type: 'markdown', content: 'no labels', counts })]
      return [section.create('bucket:label', { type: 'kv', pairs: counts.map(c => [c.label, c.count]), counts })]
    }

    return rune.helpSection()
  })
}
