import test from 'node:test'
import assert from 'node:assert/strict'
import {createPublicReader} from '../packages/cosense/node/public-reader.mjs'
import {fetchLines, publicPagePath} from '../packages/cosense/public-page.js'

const project = 'sample-notes', userAgent = 'sample-reader/1.0'
const path = '/api/pages/sample-notes?sort=created&limit=100&skip=0'
const a = {id:'a'.repeat(24), title:'空 / ?#%', created:1, updated:2, commitId:'first'}
const b = {id:'b'.repeat(24), title:'川', created:2, updated:3}
const link = {id:a.id, title:a.title, links:[b.title]}

function reader(...responses) {
  const calls = [], waits = []
  const api = createPublicReader({project, userAgent,
    delay:async ms => { waits.push(ms) },
    fetcher:async (url, options) => {
      calls.push([String(url), options])
      const response = responses.shift()
      if (response instanceof Error) throw response
      assert.ok(response, 'unexpected request')
      return response
    }
  })
  return {...api, calls, waits}
}

test('anonymous GET uses the injected project and agent, refuses redirects and returns the cursor', async () => {
  const api = reader(Response.json([link], {headers:{'X-Following-Id':'A/B'}}))
  const result = await api.fetchJSON('/api/pages/sample-notes/search/titles')
  assert.deepEqual(result, {data:[link], following:'A/B'})
  const [[url, options]] = api.calls
  assert.equal(url, 'https://scrapbox.io/api/pages/sample-notes/search/titles')
  assert.equal(options.method ?? 'GET', 'GET')
  assert.equal(options.body, undefined)
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.ok(options.signal instanceof AbortSignal)
  const headers = new Headers(options.headers)
  assert.equal(headers.get('user-agent'), userAgent)
  assert.equal(headers.get('accept'), 'application/json')
  assert.equal(headers.has('authorization') || headers.has('cookie'), false)
  assert.deepEqual(await api.fetchJSON(path, async () => Response.json([])), {data:[], following:null})
  assert.equal(api.calls.length, 1)
})

test('off-project paths and unexpected endpoints are rejected before any network call', async () => {
  const api = reader()
  for (const invalid of [path.replace(project, 'other'), '/api/pages/other/search/titles',
    '/api/pages/v2/other/body', 'https://example.org'+path, '//example.org'+path,
    '/api/pages/sample-notes/unknown', '/api/pages/v2/sample-notes/../body',
    '/api/pages/v2/sample-notes/%2E%2E', path + '&more=true',
    '/api/pages/sample-notes/search/titles?followingId=a&more=true']) {
    await assert.rejects(async () => api.fetchJSON(invalid))
  }
  assert.deepEqual(api.calls, [])
  assert.deepEqual(api.waits, [])
})

test('only well-formed projects, titles and agents can form public read requests', () => {
  for (const invalid of ['', 'one/two', '..', 'a?b']) {
    assert.throws(() => createPublicReader({project:invalid,userAgent}))
    assert.throws(() => publicPagePath(invalid,a.title))
  }
  for (const invalid of ['', '.', '..']) assert.throws(() => publicPagePath(project,invalid))
  for (const invalid of ['', 'a\r\nb']) assert.throws(() => createPublicReader({project,userAgent:invalid}))
})

test('429 observes Retry-After in seconds, caps it at 60s, and falls back to exponential waits', async () => {
  const busy = seconds => new Response(null, {status:429, headers:{'Retry-After':seconds}})
  const api = reader(busy('2'), busy('120'), busy('invalid'), Response.json({ok:true}))
  assert.deepEqual((await api.fetchJSON(path)).data, {ok:true})
  assert.deepEqual(api.waits, [2000,60000,4000])
  assert.deepEqual(api.calls.map(([url]) => url), Array(4).fill('https://scrapbox.io' + path))
})

test('transient failures share one four-attempt budget and do not sleep after exhaustion', async () => {
  const api = reader(new Error('offline'), new Response(null,{status:502}),
    new Response('invalid json'), new Response(null,{status:503}))
  await assert.rejects(api.fetchJSON(path), /503/)
  assert.equal(api.calls.length, 4)
  assert.deepEqual(api.waits, [1000,2000,4000])
})

test('non-429 client errors stop immediately', async () => {
  for (const status of [401,403,404]) {
    const api = reader(new Response(null,{status}))
    await assert.rejects(api.fetchJSON(path), new RegExp(String(status)))
    assert.equal(api.calls.length, 1)
    assert.deepEqual(api.waits, [])
  }
})

test('list pages in response order using actual offsets and pause only between batches', async () => {
  const api = reader(Response.json({count:2,pages:[b]}), Response.json({count:2,pages:[a]}))
  assert.deepEqual([...await api.listPages()], [[b.id,b],[a.id,a]])
  assert.deepEqual(api.calls.map(([url]) => url), ['https://scrapbox.io'+path,
    'https://scrapbox.io/api/pages/sample-notes?sort=created&limit=100&skip=1'])
  assert.deepEqual(api.waits, [350])
})

test('reject invalid metadata, duplicate IDs, count changes, empty and incomplete lists', async () => {
  const {listPages} = reader()
  const first = {count:2,pages:[a]}
  for (const parts of [
    [{count:1,pages:null}], [{count:0,pages:[]}], [{count:1,pages:[a,b]}],
    [first,{count:2,pages:[]}], [first,{count:2,pages:[a]}], [first,{count:3,pages:[b]}],
    ...[{id:'invalid'},{title:'  '},{created:null},{updated:Infinity}].map(p => [{count:1,pages:[{...a,...p}]}])
  ]) {
    await assert.rejects(listPages(async () => ({data:parts.shift()})))
  }
})

test('title index preserves order and escapes cursors as a single query value', async () => {
  const next = {id:b.id,title:b.title,links:[]}
  const api = reader(Response.json([link], {headers:{'X-Following-Id':'a/+&='}}), Response.json([next]))
  assert.deepEqual([...await api.listLinks()], [[a.id,link],[b.id,next]])
  const base = 'https://scrapbox.io/api/pages/sample-notes/search/titles'
  assert.deepEqual(api.calls.map(([url]) => url), [base,base+'?followingId=a%2F%2B%26%3D'])
  assert.deepEqual(api.waits,[350])
})

test('reject malformed link indexes and duplicate pages across batches', async () => {
  const {listLinks} = reader()
  for (const data of [null,{},[{...link,id:'invalid'}],[{...link,title:null}],
    [{...link,links:'bad'}],[{...link,links:[null]}]]) {
    await assert.rejects(listLinks(async () => ({data})))
  }
  let calls = 0
  await assert.rejects(listLinks(async () => ({data:[link], following:++calls === 1 ? 'next' : null})))
  assert.equal(calls, 2)
})

test('detect a non-adjacent cursor cycle before another request', async () => {
  const cursors = ['one','two','one',null]
  await assert.rejects(reader().listLinks(async () => ({data:[],following:cursors.shift()})), /cursor/i)
  assert.deepEqual(cursors, [null])
})

test('page and cursor limits reject unbounded traversals without returning partial results', async () => {
  const {listPages,listLinks} = reader()
  let batch = 0, cursor = 0
  await assert.rejects(listPages(async () => {
    const id = (++batch).toString(16).padStart(24,'0')
    return {data:{count:1001,pages:[{...a,id}]}}
  }))
  await assert.rejects(listLinks(async () => ({data:[],following:++cursor <= 1000 ? String(cursor) : null})))
  assert.equal(batch,1000)
  assert.equal(cursor,1000)
})

test('shelf detail uses the encoded title, preserves original lines and permits differing commit IDs', async () => {
  const expected = '/api/pages/v2/sample-notes/' + encodeURIComponent(a.title)
  assert.equal(publicPagePath(project,a.title), expected)
  const lines = [{id:'1',text:a.title},{id:'2',text:' 本文 '},{id:'3',text:''}]
  const api = reader(Response.json({...a,commitId:'second',lines}))
  const result = await fetchLines(a,{project,get:api.fetchJSON})
  assert.equal(api.calls[0][0], 'https://scrapbox.io'+expected)
  assert.deepEqual(result, lines)
})

test('shelf detail rejects metadata drift, missing lines and invalid line fields', async () => {
  const detail = {...a,lines:[{id:'1',text:a.title}]}
  for (const delta of [{id:b.id},{title:b.title},{updated:b.updated},{lines:null},{lines:[]},
    {lines:[null]},{lines:[{text:a.title}]},{lines:[...detail.lines,{id:'2',text:3}]}]) {
    await assert.rejects(fetchLines(a,{project,get:async () => ({data:{...detail,...delta}})}))
  }
})
