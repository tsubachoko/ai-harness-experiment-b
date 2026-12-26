// セッション。無効化されたユーザーは、再度有効になっても古いセッションでは操作できない。
module sessions {
  val USERS = Set("u", "v")
  val TOKENS = 1.to(4)

  var active: str -> bool
  var sessions: int -> str
  var used: Set[int]
  var loggedOut: Set[int]
  var revoked: Set[int]
  // 直前に成功した操作のトークンと、その時点で利用者が有効だったか
  var acted: { token: int, wasActive: bool }

  val NONE = { token: 0, wasActive: true }

  action init = all {
    active' = USERS.mapBy(_ => true), sessions' = Map(), used' = Set(),
    loggedOut' = Set(), revoked' = Set(), acted' = NONE,
  }
  action login(t: int, u: str): bool = all {
    not(used.contains(t)), active.get(u),
    sessions' = sessions.put(t, u), used' = used.union(Set(t)),
    active' = active, loggedOut' = loggedOut, revoked' = revoked, acted' = NONE,
  }
  action logout(t: int): bool = all {
    sessions.keys().contains(t),
    sessions' = sessions.keys().exclude(Set(t)).mapBy(k => sessions.get(k)),
    loggedOut' = loggedOut.union(Set(t)),
    active' = active, used' = used, revoked' = revoked, acted' = NONE,
  }
  action deactivate(u: str): bool = {
    val mine = sessions.keys().filter(t => sessions.get(t) == u)
    all {
      active' = active.put(u, false),
      sessions' = sessions.keys().exclude(mine).mapBy(k => sessions.get(k)),
      revoked' = revoked.union(mine),
      used' = used, loggedOut' = loggedOut, acted' = NONE,
    }
  }
  action reactivate(u: str): bool = all {
    active' = active.put(u, true),
    sessions' = sessions, used' = used, loggedOut' = loggedOut, revoked' = revoked, acted' = NONE,
  }
  action act(t: int): bool = all {
    sessions.keys().contains(t),
    acted' = { token: t, wasActive: active.get(sessions.get(t)) },
    active' = active, sessions' = sessions, used' = used, loggedOut' = loggedOut, revoked' = revoked,
  }
  action step = {
    nondet t = oneOf(TOKENS)
    nondet u = oneOf(USERS)
    any { login(t, u), logout(t), deactivate(u), reactivate(u), act(t) }
  }

  val inactiveNeverActs = acted.wasActive
  val loggedOutNeverActs = not(loggedOut.contains(acted.token))
  val revokedNeverActs = not(revoked.contains(acted.token))
  val inv = inactiveNeverActs and loggedOutNeverActs and revokedNeverActs

  run reactivatedUserMustLogInAgainTest =
    init.then(login(1, "u")).then(deactivate("u")).then(reactivate("u")).then(act(1).fail())
}
