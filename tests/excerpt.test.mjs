import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {routeExcerpt} from 'vivia-core/parser/excerpt'

const lines = (...body) => Object.freeze(['題名', ...body].map(text => Object.freeze({text})))
const read = name => readFileSync(new URL('../'+name,import.meta.url))

test('the release is one portable, dependency-free ESM entry',async () => {
  const bytes=read('packages/parser/excerpt.js')
  const {name,version}=JSON.parse(read('package.json'))
  assert.deepEqual(JSON.parse(read('manifest.json')),{
    schema:1,name,version,entry:'packages/parser/excerpt.js',export:'routeExcerpt',file:'excerpt.js',
    bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')
  })
  assert.doesNotMatch(bytes.toString(),/\b(?:import|require|document|window|location|process|localStorage|fetch)\b/)
  const mod=await import('data:text/javascript;base64,'+bytes.toString('base64'))
  assert.deepEqual(Object.keys(mod),['routeExcerpt'])
  assert.equal(mod.routeExcerpt(lines('本文')),'本文')
})

test('skip the first row, blank rows and unsupported standalone labels', () => {
  assert.equal(routeExcerpt([]),'')
  assert.equal(routeExcerpt(lines('','  ',undefined,null,'回答：','質問','ChatGPT:','[alice.icon]',' 本文 ')),'本文')
  assert.equal(routeExcerpt(lines('質問の続き','本文です')),'質問の続き 本文です')
})

test('resume after nested code and table contents at equal or smaller indent',()=>{
  const input=lines('導入',' code:js','  skip()','', '   skip()', ' 続き','table:例','\t除外','結論')
  assert.equal(routeExcerpt(input),'導入 続き 結論')
})

test('preserve link labels, skip bare URLs and file references',()=>{
  const input=lines('https://example.org','[https://example.org]','[/files/id]','[[表題]]',
    '[https://example.org 表示]','[逆順 https://example.org]','[** 強調]','[語句]')
  assert.equal(routeExcerpt(input,Infinity,5,'・'),'表題・表示・逆順・強調・語句')
})

test('honor the two Reader call contracts and do not mutate the input',()=>{
  const input=lines('一','二','三','四','五')
  assert.equal(routeExcerpt(input,180,2),'一 二')
  assert.equal(routeExcerpt(input,260,4),'一 二 三 四')
  assert.equal(routeExcerpt(input),'一 二 三')
  assert.equal(routeExcerpt(input,Infinity,Infinity,'\n'),'一\n二\n三\n四\n五')
})

test('exact lengths, separator cost, ellipsis and UTF-16 behavior stay compatible',()=>{
  for(const limit of [180,260]) {
    assert.equal(routeExcerpt(lines('文'.repeat(limit),'次'),limit),'文'.repeat(limit))
    assert.equal(routeExcerpt(lines('文'.repeat(limit+1)),limit),'文'.repeat(limit-1)+'…')
  }
  assert.equal(routeExcerpt(lines('ab','cd'),4,2,' '),'ab …')
  assert.equal(routeExcerpt(lines('😀abc'),4),'😀a…')
  assert.equal(routeExcerpt(lines('本文'),1),'…')
})
