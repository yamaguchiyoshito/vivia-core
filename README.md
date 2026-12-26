# vivia-core

vivia. の知識処理をブラウザと Node.js で共有する ES モジュール。一文・抜粋・種子・記事間の関係、公開記事の匿名取得、ページ表題の比較とパス生成を扱う。通信は Node.js の匿名取得モジュールに限定する。UI、保存先、プロジェクト固有のデータは利用側で管理する。

[リリース v0.5.0](https://github.com/yamaguchiyoshito/vivia-core/releases/tag/v0.5.0) · [配布情報](manifest.json) · [テスト](tests)

## 抜粋の契約

```js
import {routeExcerpt} from './excerpt.js'
const rows = [{text:'題名'}, {text:'[[水面]]に'}, {text:'小さな波紋'}]
routeExcerpt(rows, 180, 2) // '水面に 小さな波紋'
```

- 入力は text を持つ行の配列。先頭は題名として読み飛ばす。本文だけを持つ呼び出し側は先頭に空のオブジェクトを補う。
- 既定は180文字、3行、区切りは半角空白。長さは区切りを含む JavaScript の UTF-16 コード単位で数える。上限を超えたときに末尾を「…」に置換する。
- コード・表本体、単独 URL、アイコン行などを除外し、リンクの表示名を残す。表示用の整形だけを行う。公開可否の判断と非公開行の除外は呼び出し側が担う。

初版は [Reader 795e7f0 の実装](https://github.com/yamaguchiyoshito/vivia-reader/blob/795e7f0743cfbf5e72f607a848ddc1b9bbc1ace2/apps/reader/src/data/articles.js#L9-L27) を変更せずに抽出した。書架は180文字・2行、地図は260文字・4行を指定する。画像、DOM、記事選択、プロジェクト固有の URL は Reader に残す。

## 一文と種子の契約

| 配布物 | API と責務 |
| --- | --- |
| [fragments.js](packages/parser/fragments.js) | `createFragmentParser({minChars,maxChars})` で本文・抜粋から一文を抽出し、IDと原文範囲を保存。索引の検査と抜粋からの復元に対応する。日本語の文区切りが利用できない環境では簡易分割する。 |
| [seeds.js](packages/model/seeds.js) | `normalizeWord`、`countChars`、`classifySeed` と `createSeedValidator(selection)`。字数・種別・由来の許容範囲を利用側から受け取る。 |
| [seed-compiler.mjs](packages/parser/node/seed-compiler.mjs) | Node.js 22 専用。原文から種子と出典を採取し、重複を除去してライブラリを生成する。[呼び出し例](tests/compiler.test.mjs) の各判定は利用側が実装する。 |
| [epistemic-seed.schema.json](packages/model/schemas/epistemic-seed.schema.json) | 種子1件の JSON Schema 2020-12。既存の v1 形式を維持する。 |

原文は `raw.slice(start,end)` で復元する。位置は UTF-16 のコード単位、字数は Unicode コードポイント。行番号は題名を0とし、抜粋では null。JSON Schema は ID 形式や12〜80文字など単体の制約を持つ。実行時検査は従来の ID 受理範囲を維持し、出典の存在・正規化後の重複・位置と本文長・同期モード・接続先も検査する。両方の契約を [試験](tests/seeds.test.mjs) で固定した。

Reader は公開対象、対象外タグ、手動指定、選定、履歴、表示時間を所有する。コアにプロジェクト固有のページ・同期状態・テスト用の実データは含めない。ブラウザ用7モジュールは単独利用可能。Node コンパイラは `../../model/seeds.js` を相対参照する。

## 有向リンクと引用

[connections.js](packages/graph/connections.js) と [relations.js](packages/graph/relations.js) はブラウザと Node.js で利用できる。合成データによる [契約試験](tests/graph.test.mjs) が解決順と省略位置を固定する。

```js
import {buildConnections} from './connections.js'
import {buildRelations} from './relations.js'
const index = [{id:'a',title:'川',links:['水面']},{id:'b',title:'水面',links:[]}]
const lines = [{text:'川'},{id:'line1',text:'光が[水面]に届く'}]
const graph = buildConnections(index,index,[{id:'a'},{id:'b',linked:1}],id=>id==='a'?lines:[])
const {pages,byId,incoming,outgoing} = buildRelations(index,graph)
outgoing.get('a').get('b') // ['line1','光が','水面','に届く']
```

- `buildConnections` は書架を題名索引・メタデータと照合する。題名の完全一致を優先し、正規化後の一致は一意に決まる場合に限る。自己参照と書架外を除外する。本文は呼び出し側が渡す同期関数 `linesFor(id)` で取得する。
- `citation` は題名とコード・表の内容を飛ばし、最初に一致したリンクの行ID、左64単位、元のラベル、右96単位を返す。位置は UTF-16 単位。該当行がない場合は null で、リンク自体を維持する。
- `buildRelations` は入力を変更せず書架順にページを複製し、ID索引、被リンク集合、出典別の有向リンクを作る。被リンク集合は入力の linked を引き継ぐ。閲覧可否、類似度、記事の取得、表示、履歴は利用側が決める。

## Cosense 公開データの匿名取得

[public-reader.mjs](packages/cosense/node/public-reader.mjs) は Node.js 22 から公開ページの一覧、題名・リンク索引、本文を取得する。通信先は scrapbox.io で、プロジェクトと User-Agent は利用側が指定する。以下は呼び出し例。試験時は `fetcher` と `delay` を差し替える。

```js
import {createPublicReader} from 'vivia-core/cosense/node/public-reader'
import {fetchLines} from 'vivia-core/cosense/public-page'

const reader = createPublicReader({project, userAgent})
const pages = await reader.listPages()
const links = await reader.listLinks()
const lines = await fetchLines(pages.get(id), {project, get: reader.fetchJSON})
```

- 許可した公開パスだけに GET を送る。資格情報を送信せず、リダイレクトを拒否する。各試行のタイムアウトは30秒。429・5xx・通信失敗・JSON解析失敗時は初回を含め最大4回。通常の待機は1・2・4秒、Retry-After が正の秒数なら最大60秒。ほかの4xxは直ちに中止する。
- 一覧とリンク索引は最大各1,000回、続きの取得前に350ミリ秒待機する。空・件数不一致の一覧、重複ID、不正なメタデータ、循環カーソルはエラーにする。ページ一覧と索引の突合、同期終了時の再確認、保存判断は利用側の責務。
- [public-page.js](packages/cosense/public-page.js) の `fetchLines` は書架向けにID・題名・更新時刻と各行のID・本文を確認する。種子同期では `publicPagePath` を用いて本文を取得し、別途コミットIDを検査する。
- [合成試験](tests/public-reader.test.mjs) は通信を発生させず、異常時の停止、待機時間、プロジェクト分離を確認する。

## Cosense の表題とページパス

[title.js](packages/cosense/src/title.js) は通信や保存を伴わない。表題の比較と遷移では入力に対する処理が異なる。

```js
import {canonicalTitle, pagePath} from 'vivia-core/cosense/src/title'
canonicalTitle('A_B')             // 'A B'
pagePath('notes', 'A_B')          // '/notes/A_B'
pagePath('notes', 'A B')          // '/notes/A%20B'
pagePath('notes', 'A/%2F')        // '/notes/A%2F%252F'
```

- 比較用の関数は文字列内の各アンダースコアを半角空白に置き換える。大文字小文字、連続空白、全角空白、Unicodeの合成状態を維持する。
- パスの関数には元の表題を渡す。プロジェクトは英数字、アンダースコア、ハイフンからなる1区間に限る。表題には encodeURIComponent を1回だけ適用する。
- 利用側は表題の入力検査（空、ドット区間、制御文字など）、許可するオリジンとプロジェクト、排他、認証、書き込み可否を管理する。[表題の試験](tests/title.test.mjs) は合成例で比較とパスを検証する。

## 配布と更新

Node.js 22 で `npm ci --ignore-scripts`、`npm test` を実行する。Ajv はスキーマの試験だけで使う。更新時は package.json と package-lock.json の版をそろえ、`npm run manifest` で配布情報を再生成する。

main の配布対象更新時に CI が GitHub Releases に10ファイルと manifest.json、SHA256SUMS を公開し、再ダウンロードして全バイトを照合する。既存リリースは上書きしない。利用側は版、コミット、配布ファイルのハッシュを固定する。ダウンロード後に `sha256sum -c SHA256SUMS` で確認し、manifest.json の各 `assets[file].path` に配置する。v0.1.0 の抜粋単独配布は継続利用できる。
