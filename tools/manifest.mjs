import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename} from 'node:path'

const read = path => readFileSync(new URL('../'+path,import.meta.url))
const {name,version,exports:entries}=JSON.parse(read('package.json'))
const assets={}
for(const [key,entry] of Object.entries(entries)){
  const path=entry.slice(2), file=basename(path)
  if(!entry.startsWith('./packages/') || path.includes('..') || assets[file]) throw Error(entry)
  const bytes=read(path)
  assets[file]={path,export:key,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
}
const expected=JSON.stringify({schema:2,name,version,assets},null,2)+'\n'
if(process.argv[2]==='--write') writeFileSync(new URL('../manifest.json',import.meta.url),expected)
else if(read('manifest.json').toString()!==expected) throw Error('Rebuild with npm run manifest')
