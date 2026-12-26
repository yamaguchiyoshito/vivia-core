import test from 'node:test'
import assert from 'node:assert/strict'
import {canonicalTitle, pagePath} from 'vivia-core/cosense/src/title'

test('only underscores and ordinary spaces compare equally', () => {
  assert.equal(canonicalTitle(' _Ａ__夕方_ '), '  Ａ  夕方  ')
  assert.equal(canonicalTitle('a_ b'), canonicalTitle('a__b'))
  for (const [a,b] of [['a_b','a__b'],['空_白','空　白'],['Ab','ab'],['é','e\u0301'],
    ['夕','夕 '],['x%20y','x y'],['Ａ','A'],['+',' ']]) {
    assert.notEqual(canonicalTitle(a),canonicalTitle(b))
  }
})

test('navigation uses the original spelling and encodes one path segment exactly once', () => {
  for (const [title,encoded] of [['a_b','a_b'],['a b','a%20b'],['水 / 雨','%E6%B0%B4%20%2F%20%E9%9B%A8'],
    ['%2F#?%/','%252F%23%3F%25%2F'],['+ &','%2B%20%26'],['🌿','%F0%9F%8C%BF']]) {
    const path=pagePath('notes-1',title)
    assert.equal(path,'/notes-1/'+encoded)
    assert.equal(decodeURIComponent(path.split('/')[2]),title)
  }
  assert.equal(pagePath('another','a_b'),'/another/a_b')
  assert.throws(()=>pagePath('notes','\ud800'),URIError)
})

test('project must be a single path component and cannot set an origin', () => {
  for (const p of [null,undefined,'','.', '..','x/y','x\\y','x#y','x?y','%2F','//example.org','x y']) {
    assert.throws(()=>pagePath(p,'Title'),/Invalid project/)
  }
})
