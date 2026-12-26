import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import {normalizeWord, countChars, classifySeed, createSeedValidator} from '../packages/model/seeds.js'

const schema = new URL('../packages/model/schemas/epistemic-seed.schema.json', import.meta.url)
const validSeed = new Ajv2020().compile(JSON.parse(readFileSync(schema, 'utf8')))
const selection = Object.freeze({
  minChars: 12, maxChars: 80, origins: ['extraction', 'seeding'],
  kinds: ['inquiry', 'inversion', 'hypothesis', 'analogy', 'definition', 'unclassified']
})
const validate = createSeedValidator(selection)
const page = {id: 'a'.repeat(24), title: '合成', terms: [], tags: []}
const other = 'b'.repeat(24)
const sentence = n => '森'.repeat(n - 2) + '🌿。'
const seed = (text = sentence(12)) => ({
  id: 'seed-' + 'a'.repeat(32), articleId: page.id, text, start: 2, end: 2 + text.length,
  source: 'stored-body', line: 1, sourceHash: '1'.repeat(64), kind: 'unclassified', origin: 'extraction'
})
const library = (...seeds) => ({version: 1, mode: 'bootstrap', asOf: 1, pages: [page], seeds})

test('normalize width, case and punctuation, and preserve classification precedence', () => {
  assert.equal(normalizeWord('　Ａ b、Ｃ！\n'), 'abc')
  const examples = ['なぜ森ではなく空か？', '森ではなく空かもしれない。', '朝かもしれない。',
    '葉に似ている。', '森とは、木の集まり。', '木が育つ。']
  assert.deepEqual(examples.map(classifySeed), selection.kinds)
})

test('both contracts count code points, while source offsets use UTF-16', () => {
  for (const n of [11, 12, 80, 81]) {
    const s = seed(sentence(n))
    assert.equal(countChars(s.text), n)
    assert.equal(s.end - s.start, n + 1)
    const expected = n === 12 || n === 80
    assert.equal(validSeed(s), expected)
    const data = library(s)
    if (expected) assert.equal(validate(data), data)
    else assert.throws(() => validate(data))
  }
})

test('each validator uses its own bounds, origins and kinds', () => {
  const custom = createSeedValidator({minChars: 9, maxChars: 9, origins: ['custom'], kinds: ['new']})
  const s = {...seed(sentence(9)), origin: 'custom', kind: 'new'}
  assert.doesNotThrow(() => custom(library(s)))
  for (const patch of [{origin: 'extraction'}, {kind: 'inquiry'}, {text: sentence(8), end: 11},
    {text: sentence(10), end: 13}]) {
    assert.throws(() => custom(library({...s, ...patch})))
  }
  assert.throws(() => validate(library(s)))
  assert.doesNotThrow(() => validate(library(seed())))
})

test('v1 schema constrains identifier syntax and optional metadata beyond runtime checks', () => {
  for (const patch of [{id: 'legacy'}, {lineId: 1}, {sourceUpdated: '1'}, {sourceCommit: 1},
    {articleId: 'g'.repeat(24)}]) {
    const s = {...seed(), ...patch}
    assert.equal(validSeed(s), false)
    assert.doesNotThrow(() => validate({...library(s), pages: [{...page, id: s.articleId}]}))
  }
})

test('runtime adds source, line, offset and page relationships to per-seed schema checks', () => {
  const s = seed()
  for (const patch of [{line: null}, {source: 'stored-excerpt'}, {articleId: other}, {end: s.end - 1}]) {
    const invalid = {...s, ...patch}
    assert.equal(validSeed(invalid), true)
    assert.throws(() => validate(library(invalid)))
  }
  assert.doesNotThrow(() => validate(library({...s, source: 'stored-excerpt', line: null})))
  assert.throws(() => validate({...library(s), mode: 'synced'}))
  assert.doesNotThrow(() => validate({...library({...s, source: 'synced-body'}), mode: 'synced'}))
  for (const patch of [{sourceHash: 'bad'}, {source: 'unknown'}, {kind: 'new'}, {origin: 'custom'}]) {
    assert.equal(validSeed({...s, ...patch}), false)
    assert.throws(() => validate(library({...s, ...patch})))
  }
})

test('reject duplicate pages, seed IDs and normalized text independently', () => {
  const s = seed()
  assert.throws(() => validate({...library(s), pages: [page, {...page}]}))
  assert.throws(() => validate(library(s, seed(sentence(13)))))
  const duplicate = {...seed(s.text.replace('。', '！')), id: 'seed-' + 'b'.repeat(32)}
  assert.equal(validSeed(duplicate), true)
  assert.throws(() => validate(library(s, duplicate)))
})

test('edges must connect distinct, known pages in either direction', () => {
  const graph = (from, to) => ({...library(seed()), connections: {edges: {[from]: {[to]: {}}}}})
  for (const [from, to] of [[page.id, page.id], [page.id, other], [other, page.id]]) {
    assert.throws(() => validate(graph(from, to)))
  }
  assert.doesNotThrow(() => validate({...graph(page.id, other), pages: [page, {...page, id: other}]}))
})
