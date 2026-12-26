import test from 'node:test'
import assert from 'node:assert/strict'
import {createSeedCompiler,sha} from '../packages/parser/node/seed-compiler.mjs'

const selection={
  minChars:3,maxChars:100,origins:['extraction','seeding'],kinds:['inquiry','unclassified'],
  ngram:2,nearDuplicateJaccard:0.75
}
const policy={
  selection,
  eligiblePage:page=>!page.hidden,
  isContextDependent:text=>text==='Notes',
  isExplicitPage:page=>page.manual===true,
  isDeniedLine:line=>line.includes('#skip'),
  textEligible:(text,title,{explicit,excerpt})=>text!==title && (explicit||/[.?]$/.test(text)) &&
    !(excerpt&&text.startsWith('Draft'))
}
const {extractPage,extractExcerpt,deduplicate,compileLibrary}=createSeedCompiler(policy)
const page={id:'a'.repeat(24),title:'Solar',updated:21,commitId:'snapshot-7'}
const first='🪐 Mercury orbits Solar.',second='Venus greets Mercury.'

test('source hashes use text only and offsets point into unmodified UTF-16 lines',()=>{
  const line={text:'  [* '+first+'   '+second+']  ',id:'line-1'}
  const lines=[page.title,line,'#ＭＡＰ #beta #MAP']
  const record=extractPage(page,lines,{links:['Zoo','Alpha','Zoo',0]})
  assert.equal(record.sourceHash,'80317eb22f84db0d752a8474e82bf6e8ddb2c519b0dd243ef8aa6f526a3b0633')
  assert.deepEqual(record.tags,['MAP','beta'])
  assert.deepEqual(record.terms,['mercury','solar','greets','orbits','venus'])
  assert.deepEqual(record.links,['Alpha','Zoo'])
  assert.deepEqual(record.seeds.map(s=>s.text),[first,second])
  assert.deepEqual(record.seeds[0],{
    id:'seed-30ea14de53c0bb38257011cf4543c060',articleId:page.id,text:first,
    kind:'unclassified',origin:'extraction',source:'synced-body',line:1,lineId:'line-1',
    start:5,end:29,sourceHash:record.sourceHash,sourceUpdated:21,sourceCommit:'snapshot-7'
  })
  for(const s of record.seeds)assert.equal(line.text.slice(s.start,s.end),s.text)
  const moved=extractPage(page,[page.title,'',line.text],{source:'stored-body'}).seeds[0]
  assert.equal(moved.id,record.seeds[0].id)
  assert.notEqual(moved.sourceHash,record.sourceHash)
  assert.equal(moved.line,2)
  assert.equal(moved.lineId,null)
  assert.equal(moved.source,'stored-body')
  assert.notEqual(extractPage(page,[page.title,second]).seeds[0].id,moved.id)
  const repeated=extractPage(page,[page.title,first,second,first])
  assert.deepEqual(repeated.seeds.map(s=>[s.text,s.line]),[[first,3],[second,2]])
})

test('policy filters metadata, pages and entire opted-out bodies without dropping provenance',()=>{
  const lines=[page.title,'code:x',' '+first,'table:y',' '+first,' Notes',' '+first,
    '#tag','[link]','https://example.org',second,'unfinished']
  assert.deepEqual(extractPage(page,lines).seeds.map(s=>s.text),[second])
  assert.throws(()=>extractPage({...page,hidden:true},lines),/Invalid source page/)
  assert.throws(()=>extractPage(page,[page.title,{}]),/Invalid source lines/)
  const denied=extractPage(page,[...lines,'#skip'])
  assert.deepEqual(denied.seeds,[])
  assert.deepEqual(denied.tags,['skip','tag'])
  assert.equal(denied.excludedReason,undefined)
  const mismatch=extractPage(page,['Old title',first])
  assert.deepEqual(mismatch.seeds,[])
  assert.equal(mismatch.excludedReason,'title-line-mismatch')
  assert.equal(mismatch.sourceHash,sha(JSON.stringify(['Old title',first])))
})

test('manual extraction bypasses sentence splitting while excerpts retain raw positions',()=>{
  const manual={...page,manual:true}
  const [seed]=extractPage(manual,[page.title,first+' Unfinished']).seeds
  assert.equal(seed.text,first+' Unfinished')
  assert.equal(seed.origin,'seeding')
  const raw='Draft sentence.   Does Mercury rotate? '
  const record=extractExcerpt(manual,raw)
  assert.equal(record.sourceHash,sha(raw))
  assert.equal(record.seeds.length,1)
  const [excerpt]=record.seeds
  assert.equal(excerpt.text,'Does Mercury rotate?')
  assert.equal(excerpt.kind,'inquiry')
  assert.equal(excerpt.source,'stored-excerpt')
  assert.equal(excerpt.origin,'extraction')
  assert.equal(excerpt.line,null)
  assert.equal(excerpt.lineId,null)
  assert.equal(raw.slice(excerpt.start,excerpt.end),excerpt.text)
})

test('deduplication honors manual priority, id order, normalization and the exact Jaccard boundary',()=>{
  const manual={id:'z',origin:'seeding',text:'abcd'}
  const exact={id:'a',origin:'extraction',text:'ＡＢＣＤ!'}
  const near={id:'b',origin:'extraction',text:'abcde'}
  const other={id:'c',origin:'extraction',text:'wxyz'}
  const inputs=Object.freeze([other,near,exact,manual])
  assert.deepEqual(deduplicate(inputs),[manual,other])
  assert.deepEqual(deduplicate([near,exact,other]),[exact,other])
  const strict=createSeedCompiler({...policy,selection:{...selection,nearDuplicateJaccard:0.76}})
  assert.deepEqual(strict.deduplicate(inputs),[manual,near,other])
  const trigrams=createSeedCompiler({...policy,selection:{...selection,ngram:3}})
  assert.deepEqual(trigrams.deduplicate(inputs),[manual,near,other])
})

test('compiled edges refer only to surviving pages and mode validation uses the supplied selection',()=>{
  const a=extractPage(page,[page.title,first],{links:['ＳＴＡＲ_map','Star Map','Solar','Empty','Missing']})
  const b=extractExcerpt({id:'b'.repeat(24),title:'Star Map'},second)
  const c=extractPage({id:'c'.repeat(24),title:'Empty'},['Empty','unfinished'])
  const state={asOf:100,pages:{c,b,a}}
  const library=compileLibrary(state,'bootstrap')
  assert.deepEqual(library.pages.map(p=>p.id),[a.id,b.id])
  assert.deepEqual(library.connections.edges,{[a.id]:{[b.id]:null}})
  assert.deepEqual(library.stats,{sourceArticles:3,eligibleArticles:2,seeds:2,seeded:0,extracted:2,body:1,excerpt:1})
  assert.throws(()=>compileLibrary(state))
  const limited=createSeedCompiler({...policy,selection:{...selection,maxChars:10}})
  assert.throws(()=>limited.compileLibrary(state,'bootstrap'))
})
