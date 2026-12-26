// エントリの作成・更新・削除・復元・公開切替と、追記専用の履歴。
module entries {
  type Content = { name: int, published: bool, slug: str }
  type Entry = { id: int, op: str, slug: str, content: Content, version: int }

  val IDS = 1.to(3)
  val SLUGS = Set("a", "b")
  val NAMES = 1.to(2)

  // 生存エントリ。version は生存・削除を問わず最後の番号を versions に残す
  var live: int -> Content
  var versions: int -> int
  var history: List[Entry]
  // 直前の状態（単調増加と version の増分を検査するため）
  var prevHistory: List[Entry]
  var prevVersions: int -> int

  def slugFree(slug: str, id: int): bool =
    live.keys().forall(i => i == id or live.get(i).slug != slug)

  // 履歴を古い順に適用する
  def replay(h: List[Entry]): int -> Content =
    h.foldl(Map(), (acc, r) =>
      if (r.op == "delete") acc.keys().exclude(Set(r.id)).mapBy(i => acc.get(i))
      else acc.put(r.id, r.content))

  action record(op: str, id: int, c: Content, v: int): bool = all {
    history' = history.append({ id: id, op: op, slug: c.slug, content: c, version: v }),
    versions' = versions.put(id, v),
    prevHistory' = history,
    prevVersions' = versions,
  }

  action init = all {
    live' = Map(), versions' = Map(), history' = List(),
    prevHistory' = List(), prevVersions' = Map(),
  }

  action create(id: int, name: int, slug: str): bool = {
    val c = { name: name, published: false, slug: slug }
    all {
      not(versions.keys().contains(id)),
      slugFree(slug, id),
      live' = live.put(id, c),
      record("create", id, c, 1),
    }
  }

  action update(id: int, name: int, slug: str, readVersion: int): bool = all {
    live.keys().contains(id),
    readVersion == versions.get(id),
    slugFree(slug, id),
    val c = { ...live.get(id), name: name, slug: slug }
    all { live' = live.put(id, c), record("update", id, c, versions.get(id) + 1) },
  }

  action togglePublish(id: int): bool = all {
    live.keys().contains(id),
    val c = { ...live.get(id), published: not(live.get(id).published) }
    all { live' = live.put(id, c), record("update", id, c, versions.get(id) + 1) },
  }

  action delete(id: int): bool = all {
    live.keys().contains(id),
    live' = live.keys().exclude(Set(id)).mapBy(i => live.get(i)),
    record("delete", id, live.get(id), versions.get(id)),
  }

  // 履歴 index 番目の時点の内容に戻す。slug は現在のもの（削除済みなら削除時のもの）
  action restore(index: int): bool = all {
    index >= 0, index < history.length(),
    val r = history[index]
    val alive = live.keys().contains(r.id)
    val slug = if (alive) live.get(r.id).slug
      else history.foldl("", (acc, h) => if (h.id == r.id) h.slug else acc)
    val published = if (alive) live.get(r.id).published else false
    val c = { name: r.content.name, published: published, slug: slug }
    all {
      slugFree(slug, r.id),
      live' = live.put(r.id, c),
      record("restore", r.id, c, versions.get(r.id) + 1),
    },
  }

  action step = {
    nondet id = oneOf(IDS)
    nondet name = oneOf(NAMES)
    nondet slug = oneOf(SLUGS)
    nondet index = oneOf(0.to(30))
    nondet v = oneOf(1.to(30))
    any {
      create(id, name, slug), update(id, name, slug, v), togglePublish(id), delete(id), restore(index),
    }
  }

  val replayMatches = replay(history) == live
  val slugUnique = tuples(live.keys(), live.keys()).forall(((i, j)) =>
    i == j or live.get(i).slug != live.get(j).slug)
  val historyMonotonic = history.length() >= prevHistory.length() and
    prevHistory.indices().forall(i => history[i] == prevHistory[i])
  // 削除以外の操作は対象の version をちょうど 1 進め、他のエントリには触れない
  val versionIncrements = history.length() == 0 or {
    val last = history[history.length() - 1]
    val before = if (prevVersions.keys().contains(last.id)) prevVersions.get(last.id) else 0
    and {
      last.version == (if (last.op == "delete") before else before + 1),
      prevVersions.keys().exclude(Set(last.id)).forall(i => versions.get(i) == prevVersions.get(i)),
    }
  }
  val inv = replayMatches and slugUnique and historyMonotonic and versionIncrements

  run deleteThenReuseSlugBlocksRestoreTest =
    init.then(create(1, 1, "a")).then(delete(1)).then(create(2, 2, "a")).then(restore(0).fail())

  run restoreDeletedIsUnpublishedTest =
    init.then(create(1, 1, "a")).then(togglePublish(1)).then(delete(1)).then(restore(1))
      .expect(live.get(1).published == false and versions.get(1) == 3)

  run staleUpdateIsRejectedTest =
    init.then(create(1, 1, "a")).then(update(1, 2, "a", 1)).then(update(1, 1, "a", 1).fail())
}
