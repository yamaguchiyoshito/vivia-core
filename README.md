# vivia-core

vivia. の知識処理をブラウザと Node.js で共有する ES モジュール。最初の配布単位は [routeExcerpt](packages/parser/excerpt.js)。UI、DOM、通信、保存先、記事データへの依存はない。

[リリース v0.1.0](https://github.com/yamaguchiyoshito/vivia-core/releases/tag/v0.1.0) · [配布情報](manifest.json) · [テスト](tests/excerpt.test.mjs)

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

## 配布と更新

Node.js 22 で `npm test` を実行する。依存パッケージのインストールは不要。main の配布対象の更新時に CI が試験し、GitHub Releases に excerpt.js、manifest.json、SHA256SUMS を公開する。既存リリースを上書きせず、ダウンロードしたファイルを再照合する。

変更時は package.json と manifest.json の版、ファイルサイズと SHA-256 を更新する。利用側で版、コミット、配布ファイルのハッシュを固定し、検証済みのファイルを同梱する。新しいリリースだけで製品が自動的に更新されることはない。
