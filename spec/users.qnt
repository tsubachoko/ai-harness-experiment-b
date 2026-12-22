// ユーザー管理。自分自身の変更禁止だけで「有効な admin が 0 人」を防げるかも含めて確認する。
module users {
  type User = { role: str, active: bool }
  val NAMES = Set("a", "b", "c")
  val ROLES = Set("admin", "editor", "viewer")

  var users: str -> User
  var lastActor: str
  var lastTarget: str

  def isAdmin(name: str): bool =
    users.keys().contains(name) and users.get(name).active and users.get(name).role == "admin"
  def activeAdmins(us: str -> User): Set[str] =
    us.keys().filter(n => us.get(n).active and us.get(n).role == "admin")

  action init = all {
    users' = Map("a" -> { role: "admin", active: true }), lastActor' = "", lastTarget' = "",
  }

  action create(actor: str, name: str, role: str): bool = all {
    isAdmin(actor), not(users.keys().contains(name)),
    users' = users.put(name, { role: role, active: true }), lastActor' = "", lastTarget' = "",
  }

  action change(actor: str, name: str, u: User): bool = {
    val updated = users.put(name, u)
    all {
      // 操作の時点で操作者が有効な admin であることを確認し直す
      isAdmin(actor), users.keys().contains(name), actor != name,
      activeAdmins(updated).size() > 0,
      users' = updated, lastActor' = actor, lastTarget' = name,
    }
  }
  action changeRole(actor: str, name: str, role: str): bool = all {
    users.keys().contains(name), change(actor, name, { ...users.get(name), role: role }),
  }
  action setActive(actor: str, name: str, active: bool): bool = all {
    users.keys().contains(name), change(actor, name, { ...users.get(name), active: active }),
  }

  action step = {
    nondet actor = oneOf(NAMES)
    nondet name = oneOf(NAMES)
    nondet role = oneOf(ROLES)
    nondet active = oneOf(Set(true, false))
    any { create(actor, name, role), changeRole(actor, name, role), setActive(actor, name, active) }
  }

  val adminExists = activeAdmins(users).size() > 0
  val noSelfChange = lastActor == "" or lastActor != lastTarget
  val inv = adminExists and noSelfChange

  run mutualDeactivationTest =
    init.then(create("a", "b", "admin")).then(setActive("a", "b", false))
      .then(setActive("b", "a", false).fail())
}
