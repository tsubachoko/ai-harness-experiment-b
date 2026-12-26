// エントリの作成・更新・削除・復元・公開・非公開・担当者変更と、追記専用の履歴。
module entries {
  // publishedVersion は、非公開を 0 で表す
  type Entry = { name: int, slug: str, owner: str, publishedVersion: int }
  type Record = { id: int, op: str, actor: str, entry: Entry, version: int }

  val IDS = 1.to(3)
  val SLUGS = Set("a", "b")
  val NAMES = 1.to(2)
  val EDITORS = Set("e1", "e2")
  val ACTORS = EDITORS.union(Set("admin"))

  // 生存エントリ。version は生存・削除を問わず最後の番号を versions に残す
  var live: int -> Entry
  var versions: int -> int
  // 公開エンドポイントが返す内容（公開版の写し）
  var served: int -> int
  var history: List[Record]
  // 編集できるユーザー。無効化・降格されると外れる（F-OWN-5）
  var able: Set[str]
  // 直前の状態（操作ごとの変化を検査するため）
  var prevLive: int -> Entry
  var prevVersions: int -> int
  var prevServed: int -> int
  var prevHistory: List[Record]

  def without(m: int -> a, id: int): int -> a = m.keys().exclude(Set(id)).mapBy(i => m.get(i))

  def slugFree(slug: str, id: int): bool =
    live.keys().forall(i => i == id or live.get(i).slug != slug)

  def mayChange(actor: str, owner: str): bool =
    able.contains(actor) and (actor == "admin" or actor == owner)

  // 削除済みのエントリの最後の状態。担当者は削除時点のもの
  def lastState(id: int): Entry =
    history.foldl({ name: 0, slug: "", owner: "", publishedVersion: 0 }, (acc, r) =>
      if (r.id == id) r.entry else acc)

  // 履歴を古い順に適用する（F-HIST-6）。公開状態と担当者を含む
  def replay(h: List[Record]): int -> Entry =
    h.foldl(Map(), (acc, r) => if (r.op == "delete") without(acc, r.id) else acc.put(r.id, r.entry))

  action record(op: str, actor: str, id: int, e: Entry, v: int): bool = all {
    history' = history.append({ id: id, op: op, actor: actor, entry: e, version: v }),
    versions' = versions.put(id, v),
    able' = able,
    prevLive' = live, prevVersions' = versions, prevServed' = served, prevHistory' = history,
  }

  action init = all {
    live' = Map(), versions' = Map(), served' = Map(), history' = List(), able' = ACTORS,
    prevLive' = Map(), prevVersions' = Map(), prevServed' = Map(), prevHistory' = List(),
  }

  action create(actor: str, id: int, name: int, slug: str): bool = {
    val e = { name: name, slug: slug, owner: actor, publishedVersion: 0 }
    all {
      able.contains(actor),
      not(versions.keys().contains(id)),
      slugFree(slug, id),
      live' = live.put(id, e), served' = served,
      record("create", actor, id, e, 1),
    }
  }

  action update(actor: str, id: int, name: int, slug: str, readVersion: int): bool = all {
    live.keys().contains(id),
    mayChange(actor, live.get(id).owner),
    readVersion == versions.get(id),
    slugFree(slug, id),
    val e = { ...live.get(id), name: name, slug: slug }
    all {
      live' = live.put(id, e), served' = served,
      record("update", actor, id, e, versions.get(id) + 1),
    },
  }

  action publish(actor: str, id: int, readVersion: int): bool = all {
    live.keys().contains(id),
    mayChange(actor, live.get(id).owner),
    readVersion == versions.get(id),
    val e = { ...live.get(id), publishedVersion: versions.get(id) }
    all {
      live' = live.put(id, e), served' = served.put(id, e.name),
      record("publish", actor, id, e, versions.get(id)),
    },
  }

  action unpublish(actor: str, id: int): bool = all {
    live.keys().contains(id),
    mayChange(actor, live.get(id).owner),
    live.get(id).publishedVersion != 0,
    val e = { ...live.get(id), publishedVersion: 0 }
    all {
      live' = live.put(id, e), served' = without(served, id),
      record("unpublish", actor, id, e, versions.get(id)),
    },
  }

  action assignOwner(actor: str, id: int, owner: str): bool = all {
    live.keys().contains(id),
    actor == "admin", able.contains(owner), live.get(id).owner != owner,
    val e = { ...live.get(id), owner: owner }
    all {
      live' = live.put(id, e), served' = served,
      record("owner", actor, id, e, versions.get(id)),
    },
  }

  action delete(actor: str, id: int): bool = all {
    live.keys().contains(id),
    mayChange(actor, live.get(id).owner),
    live' = without(live, id), served' = without(served, id),
    record("delete", actor, id, { ...live.get(id), publishedVersion: 0 }, versions.get(id)),
  }

  // 履歴 index 番目の時点の内容に戻す。slug・公開状態・担当者は現在のまま。削除済みなら、
  // slug は削除時のもの、担当者は復元した人になる
  action restore(actor: str, index: int): bool = all {
    index >= 0, index < history.length(),
    val r = history[index]
    val alive = live.keys().contains(r.id)
    val current = if (alive) live.get(r.id) else lastState(r.id)
    val e = { ...current, name: r.entry.name, owner: if (alive) current.owner else actor }
    all {
      mayChange(actor, current.owner),
      slugFree(e.slug, r.id),
      live' = live.put(r.id, e), served' = served,
      record("restore", actor, r.id, e, versions.get(r.id) + 1),
    },
  }

  // 無効化・降格と、その取り消し。エントリには何も起きない（F-OWN-5）
  action toggleAble(user: str): bool = all {
    able' = if (able.contains(user)) able.exclude(Set(user)) else able.union(Set(user)),
    live' = live, versions' = versions, served' = served, history' = history,
    prevLive' = live, prevVersions' = versions, prevServed' = served, prevHistory' = history,
  }

  action step = {
    nondet actor = oneOf(ACTORS)
    nondet editor = oneOf(EDITORS)
    nondet id = oneOf(IDS)
    nondet name = oneOf(NAMES)
    nondet slug = oneOf(SLUGS)
    nondet index = oneOf(0.to(30))
    // 最新の version か、1 つ古い version を読んでいたことにする。無関係な番号を選ぶと、更新と公開が
    // ほとんど成立せず、公開後の状態を確かめられない
    nondet lag = oneOf(Set(0, 1))
    val v = (if (versions.keys().contains(id)) versions.get(id) else 1) - lag
    any {
      create(actor, id, name, slug), update(actor, id, name, slug, v), publish(actor, id, v),
      unpublish(actor, id), assignOwner(actor, id, editor), delete(actor, id),
      restore(actor, index), toggleAble(editor),
    }
  }

  val replayMatches = replay(history) == live
  val slugUnique = tuples(live.keys(), live.keys()).forall(((i, j)) =>
    i == j or live.get(i).slug != live.get(j).slug)
  val historyMonotonic = history.length() >= prevHistory.length() and
    prevHistory.indices().forall(i => history[i] == prevHistory[i])

  // 直前の操作。何も記録しない操作（無効化）の後は検査の対象が無い
  val recorded = history.length() > prevHistory.length()
  val last = history[history.length() - 1]
  // 内容を保存する操作だけが version をちょうど 1 進め、他のエントリには触れない
  val versionIncrements = not(recorded) or {
    val before = if (prevVersions.keys().contains(last.id)) prevVersions.get(last.id) else 0
    val saves = Set("create", "update", "restore").contains(last.op)
    and {
      last.version == (if (saves) before + 1 else before),
      prevVersions.keys().exclude(Set(last.id)).forall(i => versions.get(i) == prevVersions.get(i)),
    }
  }
  // 公開版は、その version を保存した時点の内容で、編集中の内容より新しくない（F-PUB-1、F-PUB-3）
  val servedIsPublishedVersion = live.keys().forall(i => {
    val p = live.get(i).publishedVersion
    and {
      p <= versions.get(i),
      (p != 0) == served.keys().contains(i),
      p == 0 or history.indices().exists(k => {
        val r = history[k]
        r.id == i and r.version == p and r.op == "publish" and r.entry.name == served.get(i)
      }),
    }
  }) and served.keys().subseteq(live.keys())
  // 配信内容を変えるのは、公開・非公開・削除だけ（F-ENTRY-6、F-PUB-6、F-OWN-4）
  val onlyPublishingChangesServed = not(recorded) or
    Set("publish", "unpublish", "delete").contains(last.op) or served == prevServed
  // 既存のエントリを変えたのは、その時点の担当者か admin だけ（F-OWN-2、F-OWN-7）
  val onlyOwnerChanges = not(recorded) or last.op == "create" or last.actor == "admin" or {
    if (prevLive.keys().contains(last.id)) prevLive.get(last.id).owner == last.actor
    else prevHistory.foldl("", (acc, r) => if (r.id == last.id) r.entry.owner else acc) == last.actor
  }
  val inv = replayMatches and slugUnique and historyMonotonic and versionIncrements and
    servedIsPublishedVersion and onlyPublishingChangesServed and onlyOwnerChanges

  run deleteThenReuseSlugBlocksRestoreTest =
    init.then(create("e1", 1, 1, "a")).then(delete("e1", 1)).then(create("e1", 2, 2, "a"))
      .then(restore("e1", 0).fail())

  run restoreDeletedIsUnpublishedTest =
    init.then(create("e1", 1, 1, "a")).then(publish("e1", 1, 1)).then(delete("e1", 1))
      .then(restore("admin", 1))
      .expect(live.get(1).publishedVersion == 0 and versions.get(1) == 2 and
        live.get(1).owner == "admin" and not(served.keys().contains(1)))

  run restorePublishedKeepsServingTest =
    init.then(create("e1", 1, 1, "a")).then(update("e1", 1, 2, "a", 1)).then(publish("e1", 1, 2))
      .then(restore("e1", 0))
      .expect(served.get(1) == 2 and live.get(1).name == 1 and
        live.get(1).publishedVersion == 2 and versions.get(1) == 3)

  run staleUpdateIsRejectedTest =
    init.then(create("e1", 1, 1, "a")).then(update("admin", 1, 2, "a", 1))
      .then(update("e1", 1, 1, "a", 1).fail())

  run stalePublishIsRejectedTest =
    init.then(create("e1", 1, 1, "a")).then(update("admin", 1, 2, "a", 1))
      .then(publish("e1", 1, 1).fail())

  run formerOwnerCannotChangeTest =
    init.then(create("e1", 1, 1, "a")).then(assignOwner("admin", 1, "e2"))
      .then(publish("e1", 1, 1).fail())

  run creatorCannotRestoreOthersDeletedTest =
    init.then(create("e1", 1, 1, "a")).then(assignOwner("admin", 1, "e2")).then(delete("e2", 1))
      .then(restore("e1", 0).fail())

  run disabledOwnerIsReplacedByAdminTest =
    init.then(create("e1", 1, 1, "a")).then(toggleAble("e1"))
      .then(publish("e1", 1, 1).fail())
}
