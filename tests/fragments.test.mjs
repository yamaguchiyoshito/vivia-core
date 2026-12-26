import test from 'node:test'
import assert from 'node:assert/strict'
import {charCount, createFragmentParser} from '../packages/parser/fragments.js'

const selection = Object.freeze({minChars: 18, maxChars: 60})
const parser = createFragmentParser(selection)
const text = 'あ'.repeat(16) + '🌿。'
const page = {id: 'test', title: '見出し', excerpt: '  ' + text + 'い'.repeat(19)}
const raw = ' [** ' + text + ']'
const body = {id: 'test:stored-body:1:5:24:5c81208a', articleId: page.id, text,
  source: 'stored-body', line: 1, start: 5, end: 24}
const excerpt = {id: 'test:stored-excerpt:excerpt:2:21:5c81208a', articleId: page.id, text,
  source: 'stored-excerpt', line: null, start: 2, end: 21}

function checkBoundaries(p) {
  const next = '木'.repeat(17) + '！'
  const line = '  ' + text + ' ' + next + '途切れた文'
  for (const items of [p.extractBodyFragments(page, [page.title, line]),
    p.extractExcerptFragments({...page, excerpt: line})]) {
    assert.deepEqual(items.map(f => [f.text, f.start, f.end]), [[text, 2, 21], [next, 22, 40]])
    for (const f of items) assert.equal(line.slice(f.start, f.end), f.text)
  }
}

test('IDs and UTF-16 offsets refer to the unmodified source, including style markers', () => {
  checkBoundaries(parser)
  assert.equal(charCount(text), 18)
  assert.equal(raw.slice(body.start, body.end), text)
  assert.equal(page.excerpt.slice(excerpt.start, excerpt.end), text)
  for (const line of [raw, {text: raw}]) {
    assert.deepEqual(parser.extractBodyFragments(page, [page.title, line]), [body])
  }
  assert.deepEqual(parser.extractExcerptFragments(page), [excerpt])
  // The last location wins when the exact same sentence occurs twice.
  assert.deepEqual(parser.extractBodyFragments(page, [page.title, raw, raw]),
    [{...body, line: 2, id: 'test:stored-body:2:5:24:5c81208a'}])
})

test('code point limits are inclusive and isolated per parser for extraction and validation', () => {
  const short = createFragmentParser({minChars: 17, maxChars: 17})
  const lines = [17, 18, 60, 61].map(n => '文'.repeat(n - 2) + '🌿。')
  const extract = p => p.extractBodyFragments(page, [page.title, ...lines])
  const index = {entries: {test: extract(short)}}
  assert.deepEqual(index.entries.test.map(f => f.text), [lines[0]])
  assert.deepEqual(extract(parser).map(f => f.text), lines.slice(1, 3))
  assert.throws(() => parser.validateFragmentIndex([page], index))
  assert.deepEqual(short.validateFragmentIndex([page], index), index)
})

test('skip structural content, incomplete prose, titles and likely joins in excerpts', () => {
  const lines = [text, 'code:js', '  ' + text, 'table:表', ' ' + text, '回答：', ' ' + text,
    '> ' + text, '「' + text, 'https://example.test/ ' + text, '[語] ' + text, 'あ'.repeat(20)]
  assert.deepEqual(parser.extractBodyFragments(page, lines), [])
  assert.deepEqual(parser.extractBodyFragments({...page, title: text}, [text, text]), [])
  assert.deepEqual(parser.extractExcerptFragments({...page, excerpt: '改行 ' + text}), [])
})

test('index validation filters invalid references and locations, rejecting empty results', () => {
  const invalid = [null, {...body, articleId: 'other'}, {...body, id: 1}, {...body, line: 0},
    {...body, source: 'unknown'}, {...body, end: 23}, {...excerpt, line: 1},
    {...excerpt, start: 1, end: 20}]
  const index = {version: 1, entries: {unknown: [body], test: invalid}}
  assert.throws(() => parser.validateFragmentIndex([page], index))
  index.entries.test = [body, ...invalid, excerpt]
  assert.deepEqual(parser.validateFragmentIndex([page], index),
    {version: 1, entries: {test: [body, excerpt]}})
})

for (const [name, value] of [['is missing', undefined], ['throws', class { constructor() { throw Error() } }]]) {
  test('rebuild a validated excerpt index when Intl.Segmenter ' + name, async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')
    try {
      Object.defineProperty(Intl, 'Segmenter', {configurable: true, value})
      // Fresh module per scenario because the parser caches its first Segmenter.
      const mod = await import('../packages/parser/fragments.js?' + name)
      const fallback = mod.createFragmentParser(selection)
      checkBoundaries(fallback)
      assert.deepEqual(fallback.extractBodyFragments(page, [page.title, 'A'.repeat(20) + '.']), [])
      assert.deepEqual(fallback.extractBodyFragments(page, [page.title, raw]), [body])
      assert.deepEqual(fallback.excerptFallbackIndex([page, {id: 'empty', title: '空'}]),
        {version: 1, entries: {test: [excerpt]}, fallback: true})
      assert.throws(() => fallback.excerptFallbackIndex([{...page, excerpt: '未完'}]))
    } finally {
      if (descriptor) Object.defineProperty(Intl, 'Segmenter', descriptor)
      else delete Intl.Segmenter
    }
  })
}
