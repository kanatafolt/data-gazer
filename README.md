# Data Gazer

[総合新着](https://kanatafolt.github.io/data-gazer/latest/) はトップの転送先です。公式動画・攻略動画（ショートとライブ含む）、公式記事・メディア記事を日本時間の新着順で48件ずつ表示します。ゲームを選択するとそのゲームの投稿に絞り込みます。複数のゲームに関連する同じリンクは1件にまとめます。

[Reel Shelf を開く](https://kanatafolt.github.io/data-gazer/reel-shelf/official/) · [攻略動画を開く](https://kanatafolt.github.io/data-gazer/reel-shelf/guides/) · [収集状況](https://github.com/kanatafolt/data-gazer/actions/workflows/youtube.yml) · [公開状況](https://github.com/kanatafolt/data-gazer/actions/workflows/pages.yml)

公式ゲーム動画を新着順・ゲーム別・シリーズ別・キャラ別に整理します。シリーズとキャラの個別ページでは「公開日時」を押すたびに新しい順（↓）と古い順（↑）が切り替わります。検索、ゲーム選択、グリッドとリスト、詳細ページ、分類編集を利用できます。表示タブ・ゲーム・動画種別は URL に反映され、再読み込みや共有時にも復元されます。「新着」は日本時間の朝5時を区切りに今日と昨日の投稿です。ショートとライブは初めて選んだときに読み込みます。タイトルにポインターを置くと概要の抜粋も確認できます。

## 攻略動画

Reel Shelf のヘッダーにある「攻略」から専用ページを開きます。「チャンネル別」→「編集」でゲームを選び、YouTube チャンネルの URL（@ハンドルまたは /channel/UC…）、@ハンドル、チャンネルIDのいずれかを追加します。↑↓で並べ替え、削除や元に戻す操作ができます。ゲームを切り替えて複数の変更をまとめて保存できます。編集キーと90日認証は公式と共通です。

- 上部には登録済みのゲーム、編集画面には全ゲームを表示します。保存後、新規登録は次の同期から収集します。収集待ちが続く場合はIDやハンドルを確認してください。削除はそのゲームにだけ即時反映します。
- [攻略用の同期](gazer/guides.py) はハンドルをIDに変換し、同じ投稿者の動画・ショート・ライブをまとめて取得します。日本語優先のタイトル全体を正規化し、登録したゲームの名称・略称に一致する組み合わせだけを保存します。複数タイトルに一致すればそれぞれに掲載し、全ゲームの新着順では1枚にまとめます。ゲーム名がない投稿は対象外で、比較や雑談の言及は含まれ得ます。
- guide_games はゲームごとの登録順と独立したキャラ分類、guide_sources は投稿者情報と確認日時・差分取得用の先頭ID、guide_blocks は投稿者×ゲーム×種別ごとの動画です。読み取り用ビューは guide_videos です。初期登録はゲーム作成時だけです。一括追加の対象は guide_imports に記録し、既存の順序を保って末尾に追加します。編集画面で削除したものは再デプロイしても復活しません。20日で期限切れの投稿者情報と動画を除外・削除し、手入力した登録リストは残します。
- 攻略側のキャラ別は共通辞書を初期値に使い、公式のPVからの自動登録は行いません。編集内容は攻略ページ内でゲーム単位に共有します。

### カテゴリ別

[攻略動画のカテゴリ別](https://kanatafolt.github.io/data-gazer/reel-shelf/guides/#categories) は、登録先のゲームごとにタイトルから1つのカテゴリを選びます。キャラやチャンネルの分類は独立しています。[標準の判定条件](gazer/categories.py) では、アップデート情報、個別コンテンツ、高難易度一般、装備、編成などの順に最初の一致を採用します。たとえば「裏庭のおすすめ編成」は「混沌の記憶（裏庭）」に入ります。武器と聖遺物など2種類の装備を併記した総合解説は「装備・ビルド総合」にまとめます。該当しない投稿は「その他」です。

「編集」から名前・条件・表示順を変更したり、動画ごとに振り分けを指定したりできます。条件や表示順は動画・ショート・ライブで共通です。表示順を変えても自動判定の優先順位は変わりません。手動指定は最優先で、「自動に戻す」で解除できます。Pages は読み込んだタイトルに判定を適用するので、過去の投稿にも反映され、追加の YouTube API 呼び出しは発生しません。

## Release Shelf

[公式記事](https://kanatafolt.github.io/data-gazer/release-shelf/all/) · [メディア記事](https://kanatafolt.github.io/data-gazer/release-shelf/media/) · [バージョン情報](https://kanatafolt.github.io/data-gazer/release-shelf/versions/)

[記事の取得先・見出しの分類と保存形式](RELEASES.md) を参照してください。動画とは独立した [GitHub Actions](.github/workflows/releases.yml) で収集します。

[メディア記事の収集](RELEASES.md#メディア記事) は公式記事や動画から独立して動きます。各タイトルの公式Xは公式記事ページの「公式X一覧」から開けます。両サイトの左上メニューで、端末に合わせる・ライト・ダークを選択できます。設定は同じブラウザの両サイトで共通です。

## 収集と更新

[Sync YouTube](.github/workflows/youtube.yml) は毎時17分の実行を予定しています。GitHub 側で遅延・スキップされる場合があります。手動実行の `refresh_previews` をオンにすると概要を含む全件を再取得します。

1. [収集処理](gazer/youtube.py) が YouTube Data API v3 の channels.list で公開状態と uploads 再生リストを確認します。playlistItems.list を50件ずつ既知の投稿が見つかるページまで読みます。
2. 新規ID、先頭15件、配信中・予定分を videos.list で最大50件ずつ再確認します。全件確認から24時間以上経ったチャンネルでは全ページを読み、一覧から消えた保存済みIDも含めて全動画を照合します。チャンネルごとの full_check は全件成功時だけ進みます。
3. 成功応答で見つからない動画、非公開・限定公開、チャンネル不一致を除外します。手動指定や自動登録元のIDも取り除きます。チャンネル自体が公開対象外なら関連データごと削除します。APIの通信エラー時は削除と区別し、成功した他チャンネルを反映してジョブを失敗にします。非公開化から確認までの時間差があります。
4. [同期処理](gazer/sync.py) は D1 の作業テーブルに変更を書き、チャンネルごとに旧版と入れ替えます。編集と競合した場合は上書きせず次回に再試行します。内容に変化がなければ動画を再保存しません。
5. [Worker](worker.mjs) は全件確認から **20日** 経ったチャンネルを応答から除外します。毎時41分の独立した Cron と収集開始時の両方で、チャンネル・分類編集・動画を削除します。作業中断データは1時間、未処理の登録依頼は7日で掃除対象です。復元後も期限切れデータを再公開しないでください。

**運用上の注意**　[公開リポジトリの定期実行](https://docs.github.com/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) は60日間活動がないと無効化される場合があります。Actions の失敗通知と最終成功日を確認してください。長期停止で期限が切れると編集内容も失われ、再登録が必要です。両方の実行基盤が止まった場合や制限超過時は物理削除を保証できません。D1 Console で期限を確認してください。

~~~sql
SELECT game, datetime(full_check,'unixepoch') AS verified_utc,
       datetime(full_check+20*86400,'unixepoch') AS expires_utc FROM channels;
~~~

## 保存内容と分類

D1 の名前は `data-gazer-official` です。[スキーマ](schema.sql) では channels に対象・チャンネル情報・分類設定を保持します。blocks は種別ごとに最大100動画を1行にまとめて読み取り行数を抑えます。公式用は1 DBで外部キーによる一括削除を利用します。攻略用も同じDBを使い、テーブル・配信URL・編集対象を分けています。

別ツールでは読み取り用ビューを使うと1動画1行で参照できます。metadata 内には言語、カテゴリ、配信状態、開始予定・実際の開始と終了など、API から得られた項目もあります。概要は空白と改行を半角スペースにまとめた先頭100文字です。動画と画像の実体、概要全文、APIの生レスポンス、視聴統計は保存しません。

~~~sql
SELECT game, video_id, title, published, duration_seconds, description_preview, thumbnail_url
FROM official_videos ORDER BY published DESC LIMIT 20;
~~~

- 公開日時は snippet.publishedAt、再生時間は contentDetails.duration を使用します。日本語のローカライズを優先します。公開日時と実際の配信開始時刻は別です。長さ未確定なら「--:--」です。
- 公開 [video リソース](https://developers.google.com/youtube/v3/docs/videos) に Shorts 専用フラグはありません。移行済みは旧分類を引き継ぎます。新規はライブ関連情報を優先します。次に [Shorts の条件](https://support.google.com/youtube/answer/15424877?hl=ja) を参考に、2024年10月15日以降は180秒以内、それより前は60秒以内の動画に限り、正方形または縦長をショートと推定します。videos.list で maxWidth を指定し、player.embedWidth と player.embedHeight を参照します。寸法が欠けた場合のみタイトルと説明の #shorts または #short で補います。プレーヤーの寸法と公開日時を使うため、実際の映像比率やアップロード日との差、音楽チャンネルの特例、プレミア公開などで誤判定し得ます。長さ不明で分類できないものは未判定です。
- [シリーズ条件](gazer/series.py)、[キャラ辞書](shared/characters.json)、[個人PVからの登録規則](gazer/discover.py) はゲームID単位です。キャラ別では声優メッセージなどを除外します。「アタッカーアグライア」「パールビルド」のようなカタカナ続きの名前は、収集処理と画面で共通の[前後の語のリスト](shared/character_context.json)を使って判定します。シリーズは1件、キャラは複数を指定できます。手動指定が最優先です。
- Git にはアプリ、ゲーム表示名、分類ルール、合成テストのみを置きます。旧リポジトリの移行用読み込みは終了しました。旧サイト・旧履歴・旧Actionsは独立しています。

## 管理

Cloudflare の D1 → data-gazer-official → Console で操作します。

**動画の振り分け**　編集を開いたときとゲームを変えたときの絞り込みは「未分類」です。一覧から開くと、検索結果を含めて画面の先頭に表示されたゲームと分類を選びます。シリーズは手動の表示順、キャラは最新動画の公開順です。個別ページからは開いている分類を選びます。キャラの「未分類」では振り分け先を選んでから操作してください。動画が0件の分類も手動で選べます。振り分け先のシリーズやキャラを切り替えても動画リストのスクロール位置を維持します。

**分類編集**　シリーズ別・キャラ別の「編集」から分類名、条件、並び順、動画別の割り当てを変更できます。「分類の編集」では選択中の分類が見える位置まで移動します。各行には選択中の動画種別での本数と最新動画のサムネイルを表示し、保存前の振り分けや条件変更も反映します。新しく追加した分類は、入力した名前を初期条件にします。条件を消すと手動のみになります。「自動に戻す」で指定を外せます。変更は保存までタブ内にだけあります。下記で管理用キーを取得し、公開サイトの「D1に保存」で入力します。GitHub トークンや Cloudflare トークンは入力しないでください。編集キーを知る人は全分類を変更できます。結果を共有せず、必要時は再発行してください。

**入力を省く**　自分専用の端末で「このブラウザで90日間、入力を省く」をオンにして保存すると、次からは公開の確認だけで保存できます。編集キー本体は保存しません。Worker が発行する編集用トークンをブラウザの localStorage に、照合用ハッシュと有効期限を D1 に保存します。期限は発行から90日で、自動延長しません。同じブラウザプロファイルの利用者や同じオリジン（kanatafolt.github.io）のスクリプトが使用できるため、共有端末ではオフにしてください。左メニューの「このブラウザの編集認証を解除」で失効し、キーを再発行すると全端末で失効します。ブラウザのデータ消去だけではコピー済みのトークンは無効になりません。

~~~sql
SELECT editor_key FROM settings WHERE id=1;
-- 漏えい時のみ再発行
-- UPDATE settings SET editor_key=lower(hex(randomblob(32))) WHERE id=1;
~~~

**登録**　下記の例の値を差し替えます。ゲームIDは一意です。表示名と辞書は [ゲーム一覧](shared/games.json) のIDに対応します。未登録名はチャンネル名で表示します。ハンドルの代わりにチャンネルIDも使えます。次の同期で解決して全件取得します。pending の同一ゲームへの重複登録は避けてください。

~~~sql
INSERT INTO pending(game,target,position) VALUES ('example-game','@example',100);
~~~

**並べ替え・削除**　position の昇順に表示します。削除は関連する動画・手動編集も消すため、対象を確認してから実行してください。

~~~sql
UPDATE channels SET position=50, revision=lower(hex(randomblob(8))) WHERE game='example-game';
-- DELETE FROM pending WHERE game='example-game';
-- DELETE FROM channels WHERE game='example-game';
~~~

## 配信と開発

[Deploy Data Gazer](.github/workflows/pages.yml) は main の push または手動実行でテストし、D1 を初期化して Worker と GitHub Pages を公開します。成功後に収集します。Pages の Source は GitHub Actions を選びます。必要な Actions Secrets は YOUTUBE_DATA_API_KEY、CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_TOKEN です。Cloudflare では D1 と Workers Scripts の編集、Account Settings の読み取りを使用します。無料プランで実行し、課金プランへの変更は行いません。

Pages の配布物は静的ファイルだけです。従来の JSON の取得先は [Worker](https://data-gazer-official.kanatafolt-data-gazer.workers.dev/versions.json) 配下の /versions.json、/feed.json、/short.json、/live.json に移りました。一覧の3種類はブラウザの HTTP キャッシュを利用します。毎回 Worker が D1 の公開対象と版を確認し、ETag が一致した場合だけ 304 を返します。版確認用 JSON と認証・編集応答は no-store です。分類の保存と認証解除には認証が必要です。初期表示では feed.json を先読みし、ショートやライブを開いた場合はその一覧も並行取得します。1分以上経過後のタブ復帰時と更新ボタンでは versions.json で版を確認します。保存時は版の一致も検証します。

Python 3.12 と Node.js 24 の標準ライブラリでテストします。

~~~sh
python -m unittest
node --test *.test.mjs
~~~

## 保持期限と無料枠

- [YouTube Developer Policies III.E.4](https://developers.google.com/youtube/terms/developer-policies) は所有者の認可を受けていない公開データを必要な範囲・量で一時保存し、最長30暦日で更新または削除するよう求めています。20日の期限に [D1 Free の Time Travel](https://developers.cloudflare.com/d1/platform/limits/) の7日を加えても余裕を持たせています。削除済みデータが復元履歴から即時消えるわけではありません。保持期間を守るだけで全条項への適合が確定するわけではありません。複数所有者の横断集約や派生データには別の制約があります。利用範囲を拡大する前に III.E.2、III.E.4 も確認してください。
- [YouTube のクォータ](https://developers.google.com/youtube/v3/determine_quota_cost) は使用する3種類の list が各1単位、標準枠はこれらを含めて日次10,000単位です。通常は公式と攻略を合計して1実行350リクエスト、攻略の初回取得・明示的な全件再取得時は800で停止します。攻略の全件照合は確認日時の古い順で、残枠に入りきらない見込みなら繰り越します。手動実行や別のアプリも合算されます。1日24回なら、差分23回×3＋全件1回（1＋投稿数を50で割って切り上げた数×2）が投稿者ごとの概算です。対象外のゲームも照合前の投稿数に含みます。大きなチャンネルの繰り越しが続く場合は上限を見直してください。
- [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) は日次読み取り500万行、書き込み10万行、合計5 GB、最大10 DB、1 DB 500 MB です。[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) は日次10万リクエスト、通常のHTTPリクエストでCPU 10 msです。アクセスが増えた場合は Cloudflare のメトリクスを確認してください。公開APIへのアクセスも消費に含まれます。
