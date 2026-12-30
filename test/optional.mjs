// Rewild's optional plugins (K1071): every plugin the code looks up by name is declared in paper-plugin.yml as
// optional, so the server loads it first when present, and Rewild still starts alone when it is missing.
//   node optional.mjs 26.3            (LanternGraves jar: LG_JAR=/path/to/LanternGraves.jar, else skipped)
// Boots Rewild with no optional plugin, then with each optional plugin the cache has, one at a time.
import path from 'node:path'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { freshServer, Server, CACHE, REPO, check, note, report } from './harness.mjs'
import { testConfig } from './configs.mjs'

const VERSION = process.argv[2] || '26.3'
const P = n => path.join(CACHE, 'p26', n)
const JAR = path.join(REPO, 'build/libs', readdirSync(path.join(REPO, 'build/libs')).find(f => /^Rewild-[\d.]+\.jar$/.test(f)))
const VIA = [P('ViaVersion-5.12.2.jar'), P('ViaBackwards-5.12.2.jar')]

console.log('# Static: every plugin name the code looks up is declared optional in paper-plugin.yml')
const yml = readFileSync(path.join(REPO, 'src/main/resources/paper-plugin.yml'), 'utf8')
const declared = new Map()
const each = (re, text) => { const out = []; let m; while ((m = re.exec(text)) !== null) out.push(m); return out }
for (const m of each(/^ {4}([A-Za-z0-9_-]+):\n((?: {6}.*\n)+)/gm, yml)) declared.set(m[1], m[2])
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
const looked = new Set()
for (const f of walk(path.join(REPO, 'src/main/java')).filter(f => f.endsWith('.java'))) {
  const text = readFileSync(f, 'utf8')
  for (const m of each(/getPlugin\("([^"]+)"\)/g, text)) looked.add(m[1])
  for (const m of each(/EXPECTED_PROVIDERS\s*=\s*List\.of\(([^)]*)\)/g, text)) for (const n of each(/"([^"]+)"/g, m[1])) looked.add(n[1])
}
check('the code looks up at least one plugin by name', looked.size > 0, [...looked].join(', '))
for (const n of looked) {
  const body = declared.get(n)
  check(`${n} is declared, optional, loaded before Rewild`, !!body && /required: false/.test(body) && /load: BEFORE/.test(body))
}

const LG = process.env.LG_JAR || path.join(REPO, '../LanternGraves/build/libs/LanternGraves-0.4.0.jar')
const GP = VERSION === '26.3' ? P('GriefPrevention.jar') : path.join(CACHE, 'p26old', 'GriefPrevention.jar')
const cases = [
  { name: 'no optional plugin', plugins: [], enabling: [] },
  { name: 'GriefPrevention', plugins: [GP], enabling: ['GriefPrevention'] },
  { name: 'Multiverse-Core', plugins: [P('multiverse-core-5.8.2.jar')], enabling: ['Multiverse-Core'] },
  { name: 'BlueMap', plugins: [P('bluemap-5.29-paper.jar')], enabling: ['BlueMap'] },
  { name: 'LanternGraves', plugins: [LG], enabling: ['LanternGraves'] },
]
for (const c of cases) {
  console.log(`\n# Paper ${VERSION}: Rewild with ${c.name}`)
  const missing = c.plugins.filter(j => !existsSync(j))
  if (missing.length) { note(`${c.name}: skipped`, 'jar not in the test cache: ' + path.basename(missing[0])); continue }
  const s = new Server(freshServer(VERSION, { plugins: [JAR, ...VIA, ...c.plugins], config: testConfig({ claims: 'none' }) }))
  try {
    await s.start()
    const rewild = s.log.search(/Enabling Rewild v/)
    check(`${c.name}: Rewild enables`, rewild >= 0)
    check(`${c.name}: no load or enable error for Rewild`, !/Could not load.*Rewild|Error occurred while enabling Rewild|Unknown dependency/i.test(s.log))
    for (const dep of c.enabling) {
      const at = s.log.search(new RegExp(`Enabling ${dep} v`))
      check(`${c.name}: ${dep} enables before Rewild`, at >= 0 && at < rewild)
    }
    const out = await s.cmd('rewild plugins', /Rewild|plugins|Usage/i)
    check(`${c.name}: /rewild plugins answers`, out.length > 0)
  } finally {
    await s.stop(); s.remove()
  }
}
process.exit(report(path.join(REPO, 'build/optional-results.json')) ? 1 : 0)
