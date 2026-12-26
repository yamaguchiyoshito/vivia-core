import test from 'node:test'
import assert from 'node:assert/strict'
import {citation, buildConnections} from '../packages/graph/connections.js'
import {buildRelations} from '../packages/graph/relations.js'

const page = (id, title, links = []) => ({id, title, links})
const lines = (...texts) => texts.map((text, i) => ({id: 'line-' + i, text}))
const sky = page('sky', 'Blue Sky')

test('citation skips the title, missing IDs, nested code and tables, then resumes at equal indent', () => {
  const source = lines('[Blue Sky]', '[Blue Sky]', ' code:[Blue Sky]', '  [Blue Sky]', '',
    '    [Blue Sky]', ' table:例', '\t\t[Blue Sky]', ' [[Blue Sky]]', '前 [Ｂｌｕｅ_Sky] 後',
    '別の [Blue Sky]')
  delete source[1].id
  assert.deepEqual(citation(source, sky), ['line-9', '前', 'Ｂｌｕｅ_Sky', '後'])
  assert.deepEqual(citation(lines('題', ' code:x', '  [Blue Sky]', ' [Blue Sky]'), sky),
    ['line-3', '', 'Blue Sky', ''])
})

test('use the first matching link, keep its original label and strip nearby markup and URLs', () => {
  const source = lines('題', 'https://example.org [** 前]　#Blue_Sky [後] [Blue Sky] http://example.org')
  assert.deepEqual(citation(source, sky), ['line-1', '前', 'Blue_Sky', '後 Blue Sky'])
  assert.deepEqual(citation(lines('題', '#blue_sky'), sky), ['line-1', '', 'blue_sky', ''])
  assert.equal(citation(lines('題', '文中#Blue_Sky', '[[Blue Sky]]', '[Blue Sky!]', '#Blue_SkyX'), sky), null)
  assert.equal(citation([], sky), null)
})

test('clip visible context at 64 left and 96 right UTF-16 units, marking only overflow', () => {
  const left = '🌱'.repeat(32), right = '🌳'.repeat(48)
  for (const prefix of ['', '先']) {
    for (const suffix of ['', '末']) {
      const source = lines('題', prefix + left + '[Blue Sky]' + right + suffix)
      assert.deepEqual(citation(source, sky),
        ['line-1', (prefix ? '…' : '') + left, 'Blue Sky', right + (suffix ? '…' : '')])
    }
  }
})

test('exact titles win, ambiguous normalized keys are skipped, and only shelf pages count', () => {
  const books = [page('a', 'Home', ['Blue Sky', 'ＢＬＵＥ_Sky', ' rain day ']),
    page('b', 'Next', ['blue sky', 'ＮＥＸＴ', 'Missing', 'Outside']),
    sky, page('alt', 'ＢＬＵＥ_Sky'), page('rain', 'Rain_Day')]
  const index = [...books, page('x', 'Outside', ['Home']), page('y', 'RAIN DAY')]
  const calls = []
  const result = buildConnections(books, index, index, id => {
    calls.push(id)
    return []
  })
  assert.deepEqual(result, {edges: {a: {sky: null, alt: null, rain: null}}, linked: []})
  assert.deepEqual(calls, ['a'])
})

test('an identical title resolves to its last exact index entry, never an ambiguous alias', () => {
  const books = [page('a', 'Home', ['Same']), page('b', 'Same'), page('c', 'Same'),
    page('d', 'Other', ['same'])]
  const {edges} = buildConnections(books, books, books, () => [])
  assert.deepEqual(edges, {a: {c: null}})
})

test('directed targets retain first occurrence order, and linked IDs follow positive shelf metadata', () => {
  const books = [page('a', 'Home', ['C', 'Home', 'B', 'c', 'A missing title']),
    page('b', 'B'), page('c', 'C', ['B'])]
  const metadata = [{id: 'x', linked: 8}, {id: 'c', linked: 1}, {id: 'a', linked: 3}, {id: 'b', linked: 0}]
  const calls = []
  const connections = buildConnections(books, books, metadata, id => {
    calls.push(id)
    return id === 'a' ? lines('題', '前 [B] 後') : []
  })
  assert.deepEqual(calls, ['a', 'c'])
  assert.deepEqual(Object.keys(connections.edges.a), ['c', 'b'])
  assert.deepEqual(connections, {linked: ['c', 'a'],
    edges: {a: {c: null, b: ['line-1', '前', 'B', '後']}, c: {b: null}}})
  const {pages, incoming, outgoing} = buildRelations(books, connections)
  assert.deepEqual(pages.map(p => p.links), [['C', 'B'], [], ['B']])
  assert.deepEqual([...incoming], ['c', 'a', 'b'])
  assert.deepEqual([...outgoing.keys()], ['a', 'c'])
  assert.deepEqual([...outgoing.get('a')], [['c', null], ['b', ['line-1', '前', 'B', '後']]])
})

test('duplicate or unrelated rows cannot stand in for missing title or metadata IDs', () => {
  const books = [page('a', 'A'), page('b', 'B')]
  const incomplete = [books[0], books[0], page('x', 'X')]
  const read = () => assert.fail('no outgoing links')
  assert.throws(() => buildConnections(books, incomplete, books, read), /title index/)
  assert.throws(() => buildConnections(books, books, incomplete, read), /metadata/)
  assert.deepEqual(buildConnections([], [], [], read), {edges: {}, linked: []})
})

test('relations preserve shelf order and linked hints, skip missing endpoints and leave input intact', () => {
  const books = [page('b', 'B', ['stale']), page('a', 'A'), page('c', 'C')]
  const connections = {linked: ['external', 'c', 'c'],
    edges: {absent: {a: null}, a: {missing: null, b: null}, c: {missing: null}}}
  const before = structuredClone({books, connections})
  const {pages, byId, incoming, outgoing} = buildRelations(books, connections)
  assert.deepEqual(pages, [page('b', 'B'), page('a', 'A', ['B']), page('c', 'C')])
  assert.deepEqual([...byId.keys()], ['b', 'a', 'c'])
  pages.forEach((p, i) => {
    assert.equal(byId.get(p.id), p)
    assert.notEqual(p, books[i])
  })
  assert.deepEqual([...incoming], ['external', 'c', 'b'])
  assert.deepEqual(outgoing, new Map([['a', new Map([['b', null]])], ['c', new Map()]]))
  assert.deepEqual({books, connections}, before)
})
