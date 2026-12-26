import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createSeedCompiler} from 'vivia-core/parser/node/seed-compiler'
import {createPublicReader} from 'vivia-core/cosense/node/public-reader'

test('ship only the ten public assets, with standalone browser modules', async () => {
  const {assets}=JSON.parse(readFileSync(new URL('../manifest.json',import.meta.url)))
  assert.deepEqual(Object.keys(assets).sort(),['connections.js','epistemic-seed.schema.json','excerpt.js','fragments.js','public-page.js','public-reader.mjs','relations.js','seed-compiler.mjs','seeds.js','title.js'])
  assert.equal(typeof createPublicReader,'function')
  assert.equal(typeof createSeedCompiler,'function')
  for (const file of ['fragments.js','seeds.js','relations.js','connections.js','public-page.js','title.js']) {
    const asset=assets[file]
    const bytes=readFileSync(new URL('../'+asset.path,import.meta.url))
    assert.doesNotMatch(bytes.toString().replace(/^\s*\/\/.*$/gm,''),/\b(?:import|require|document|window|location|process|localStorage|fetch)\b/)
    const portable=await import('data:text/javascript;base64,'+bytes.toString('base64'))
    const installed=await import('vivia-core/'+asset.export.slice(2))
    assert.deepEqual(Object.keys(portable),Object.keys(installed))
  }
})
