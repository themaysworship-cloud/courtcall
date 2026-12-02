"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { supabase, isConfigured } from "@/lib/supabase";
import type { Group, Profile, Role, Squad, SquadMember } from "@/lib/types";
import { pickSquad, viewableSquads, type SquadView } from "@/lib/squads";
import { cached, clearCache, remember } from "@/lib/cache";
import { takePendingInvite, savePendingInvite, inviteFromPath } from "@/lib/invite";
import { clubAccess } from "@/lib/approval";
import { unreadCount, type DmThread } from "@/lib/dm";
import { announceWaiting } from "@/lib/push";

/** Profile columns everyone may read. Phone numbers come from my_phone() and, for admins, club_phones(). */
export const PROFILE_COLS = "id, full_name, avatar_url, skill_level, bio, chat_alerts";

type Ctx = {
  ready: boolean;
  auth: AuthSession | null;
  me: Profile | null;
  /** Members of the group I'm looking at. */
  members: Record<string, Profile>;
  refreshMembers: () => Promise<void>;
  groups: Group[];
  group: Group | null;
  groupsLoaded: boolean;
  isOwner: boolean;
  switchGroup: (id: string) => void;
  refreshGroups: () => Promise<Group[]>;
  joinGroup: (code: string) => Promise<string | null>;
  /** The club's squads, and everyone's squad memberships (approved and pending). */
  squads: Squad[];
  squadMembers: SquadMember[];
  /** Squads I'm approved in. */
  mySquadIds: string[];
  /** Squads I can look at on the week screen (my own, plus 3.0 – 3.5 as a guest for 3.5 – 4.0 members). */
  squadViews: SquadView[];
  /** The squad the week screen shows. */
  squad: Squad | null;
  switchSquad: (id: string) => void;
  role: Role;
  isAdmin: boolean;
  /** Everyone's role in the club. */
  roles: Record<string, Role>;
  refreshSquads: () => Promise<void>;
  /** join: no club yet. waiting: an admin hasn't let me in yet. in: approved. */
  access: "join" | "waiting" | "in";
  /** Clubs I'm waiting to get into. */
  waitingGroups: Group[];
  /** Phone numbers I'm allowed to see: my own, and everyone's if I'm an admin. */
  phones: Record<string, string>;
  /** My 1 on 1 conversations, newest first. */
  dmThreads: DmThread[];
  dmUnread: number;
  refreshDms: () => Promise<void>;
};

const AuthContext = createContext<Ctx>({
  ready: false,
  auth: null,
  me: null,
  members: {},
  refreshMembers: async () => {},
  groups: [],
  group: null,
  groupsLoaded: false,
  isOwner: false,
  switchGroup: () => {},
  refreshGroups: async () => [],
  joinGroup: async () => null,
  squads: [],
  squadMembers: [],
  mySquadIds: [],
  squadViews: [],
  squad: null,
  switchSquad: () => {},
  role: "member",
  isAdmin: false,
  roles: {},
  refreshSquads: async () => {},
  access: "join",
  waitingGroups: [],
  phones: {},
  dmThreads: [],
  dmUnread: 0,
  refreshDms: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

const GROUP_KEY = "cc-group";
const SQUAD_KEY = "cc-squad";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [auth, setAuth] = useState<AuthSession | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [members, setMembers] = useState<Record<string, Profile>>({});
  const [groups, setGroups] = useState<Group[]>(() => cached<Group[]>("groups") ?? []);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(GROUP_KEY),
  );
  const [isOwner, setIsOwner] = useState(false);
  const [squads, setSquads] = useState<Squad[]>([]);
  const [squadMembers, setSquadMembers] = useState<SquadMember[]>([]);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [waitingGroups, setWaitingGroups] = useState<Group[]>([]);
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [dmThreads, setDmThreads] = useState<DmThread[]>(() => cached<DmThread[]>("dms") ?? []);
  const [squadId, setSquadId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : localStorage.getItem(SQUAD_KEY),
  );
  const userId = auth?.user.id;

  const group = groups.find((g) => g.id === groupId) ?? groups[0] ?? null;

  const switchGroup = useCallback((id: string) => {
    localStorage.setItem(GROUP_KEY, id);
    setGroupId(id);
  }, []);

  const refreshGroups = useCallback(async () => {
    if (!userId) return [];
    type Row = { group_id: string; status?: "approved" | "pending" };
    let res: { data: Row[] | null; error: unknown } = await supabase
      .from("group_members")
      .select("group_id, status")
      .eq("user_id", userId);
    // Before migration 007 there is no status column: everyone in a club is in.
    if (res.error) res = await supabase.from("group_members").select("group_id").eq("user_id", userId);
    if (res.error) return groups; // offline or a hiccup: keep what we have
    const mine = res.data ?? [];
    const ids = mine.map((r) => r.group_id);
    let all: Group[] = [];
    if (ids.length) {
      const { data } = await supabase.from("groups").select("*").in("id", ids).order("created_at");
      all = (data ?? []) as Group[];
    }
    const waitingIds = new Set(mine.filter((r) => r.status === "pending").map((r) => r.group_id));
    const list = all.filter((g) => !waitingIds.has(g.id));
    setWaitingGroups(all.filter((g) => waitingIds.has(g.id)));
    setGroups(remember("groups", list));
    setGroupsLoaded(true);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const gid = group?.id;
  const refreshMembers = useCallback(async () => {
    if (!userId) return;
    const [{ data: mine }, { data: myPhone, error: phoneError }] = await Promise.all([
      supabase.from("profiles").select(PROFILE_COLS).eq("id", userId).single(),
      supabase.rpc("my_phone"),
    ]);
    // If my_phone() fails, keep the number this phone already had (or leave it unknown) instead of a blank one,
    // so the Profile screen never saves a blank over the real number.
    if (mine)
      setMe((prev) =>
        remember("me", {
          ...(mine as Profile),
          phone: phoneError ? (prev?.id === userId ? prev.phone : undefined) : ((myPhone as string | null) ?? ""),
        }),
      );
    if (!gid) return;
    type MRow = { user_id: string; role: Role; status?: string };
    let rowsRes: { data: MRow[] | null; error: unknown } = await supabase
      .from("group_members")
      .select("user_id, role, status")
      .eq("group_id", gid);
    if (rowsRes.error) rowsRes = await supabase.from("group_members").select("user_id, role").eq("group_id", gid);
    // People still waiting show only on the admins' Waiting for approval card, not as members.
    const rows = (rowsRes.data ?? []).filter((r) => r.status !== "pending");
    const roleMap: Record<string, Role> = {};
    (rows ?? []).forEach((r) => (roleMap[r.user_id as string] = (r.role as Role) ?? "member"));
    if (rowsRes.data) setRoles(remember(`roles:${gid}`, roleMap));
    const ids = rows.map((r) => r.user_id as string);
    if (!ids.length) return;
    const [{ data }, { data: phoneRows }] = await Promise.all([
      supabase.from("profiles").select(PROFILE_COLS).in("id", ids).order("full_name"),
      // Admins only; everyone else gets an empty list from the database.
      supabase.rpc("club_phones", { g: gid }),
    ]);
    if (!data) return;
    const map: Record<string, Profile> = {};
    (data as unknown as Profile[]).forEach((p) => (map[p.id] = p));
    setMembers(remember(`members:${gid}`, map));
    const ph: Record<string, string> = {};
    ((phoneRows ?? []) as { user_id: string; phone: string }[]).forEach((r) => (ph[r.user_id] = r.phone));
    setPhones(ph);
  }, [userId, gid]);

  const refreshSquads = useCallback(async () => {
    if (!userId || !gid) return;
    const { data: sq, error } = await supabase.from("squads").select("*").eq("group_id", gid).order("sort");
    // Before migration 005 runs there is no squads table: the app keeps working without squads.
    if (error || !sq) return;
    const list = sq as Squad[];
    setSquads(remember(`squads:${gid}`, list));
    if (!list.length) return setSquadMembers([]);
    const { data: sm } = await supabase
      .from("squad_members")
      .select("squad_id, user_id, status")
      .in(
        "squad_id",
        list.map((x) => x.id),
      );
    if (sm) setSquadMembers(remember(`squadMembers:${gid}`, sm as SquadMember[]));
  }, [userId, gid]);

  const refreshDms = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.rpc("my_dm_threads");
    if (!error && Array.isArray(data)) setDmThreads(remember("dms", data as DmThread[]));
  }, [userId]);

  const joinGroup = useCallback(
    async (code: string) => {
      const { data, error } = await supabase.rpc("join_group", { code });
      if (error) throw new Error(error.message);
      const id = data as string;
      await refreshGroups();
      switchGroup(id);
      announceWaiting(id);
      return id;
    },
    [refreshGroups, switchGroup],
  );

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    // Opened from an invite link: keep the code until the person is signed in.
    const code = inviteFromPath(window.location.pathname);
    if (code) savePendingInvite(code);
    // Opened from a notification for a certain group: switch to it.
    const g = new URLSearchParams(window.location.search).get("g");
    if (g) {
      localStorage.setItem(GROUP_KEY, g);
      setGroupId(g);
    }
  }, []);

  useEffect(() => {
    if (!isConfigured) {
      setReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setAuth(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") {
        clearCache();
        localStorage.removeItem(GROUP_KEY);
        localStorage.removeItem(SQUAD_KEY);
        setSquads([]);
        setSquadMembers([]);
        setRoles({});
        setGroups([]);
        setGroupsLoaded(false);
        setMe(null);
        setIsOwner(false);
        setWaitingGroups([]);
        setPhones({});
        setDmThreads([]);
      }
      setAuth(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // When the signed-in person changes: use any pending invite, then load their groups.
  useEffect(() => {
    if (!userId) {
      setMembers({});
      return;
    }
    setMe((m) => m ?? cached<Profile>("me") ?? null);
    (async () => {
      const code = takePendingInvite();
      if (code) {
        const { data } = await supabase.rpc("join_group", { code });
        if (data) {
          localStorage.setItem(GROUP_KEY, data as string);
          setGroupId(data as string);
          announceWaiting(data as string);
        }
      }
      await refreshGroups();
      const { data: owner } = await supabase.from("app_owners").select("user_id").eq("user_id", userId).maybeSingle();
      setIsOwner(Boolean(owner));
    })();
  }, [userId, refreshGroups]);

  // My own profile, even before I'm in a club (the waiting screen shows my photo and skill).
  useEffect(() => {
    if (!userId || gid) return;
    refreshMembers();
  }, [userId, gid, refreshMembers]);

  // My 1 on 1 conversations: kept fresh for the unread count on the Chat tab.
  const approved = groups.length > 0;
  useEffect(() => {
    if (!userId || !approved) return;
    refreshDms();
    const ch = supabase
      .channel(`dms-${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "dm_messages" }, () => refreshDms())
      .on("postgres_changes", { event: "*", schema: "public", table: "dm_reads" }, () => refreshDms())
      .subscribe();
    const onShow = () => document.visibilityState === "visible" && refreshDms();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      supabase.removeChannel(ch);
    };
  }, [userId, approved, refreshDms]);

  // Waiting for approval: notice the moment an admin lets me in.
  const waiting = waitingGroups.length > 0 && groups.length === 0;
  useEffect(() => {
    if (!userId || !waiting) return;
    const ch = supabase
      .channel(`approval-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `user_id=eq.${userId}` }, () =>
        refreshGroups(),
      )
      .subscribe();
    const t = setInterval(() => refreshGroups(), 20 * 1000);
    const onShow = () => document.visibilityState === "visible" && refreshGroups();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
      supabase.removeChannel(ch);
    };
  }, [userId, waiting, refreshGroups]);

  // Members and squads of the club I'm looking at.
  useEffect(() => {
    if (!userId || !gid) return;
    setMembers(cached<Record<string, Profile>>(`members:${gid}`) ?? {});
    setRoles(cached<Record<string, Role>>(`roles:${gid}`) ?? {});
    setSquads(cached<Squad[]>(`squads:${gid}`) ?? []);
    setSquadMembers(cached<SquadMember[]>(`squadMembers:${gid}`) ?? []);
    refreshMembers();
    refreshSquads();
    // Squad approvals show up without reopening the app.
    const ch = supabase
      .channel(`squads-${gid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "squad_members" }, () => refreshSquads())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [userId, gid, refreshMembers, refreshSquads]);

  const mySquadIds = useMemo(
    () => squadMembers.filter((m) => m.user_id === userId && m.status === "approved").map((m) => m.squad_id),
    [squadMembers, userId],
  );
  const squadViews = useMemo(() => viewableSquads(squads, mySquadIds), [squads, mySquadIds]);
  const squad = pickSquad(squadViews, squadId);
  const switchSquad = useCallback((id: string) => {
    localStorage.setItem(SQUAD_KEY, id);
    setSquadId(id);
  }, []);
  const role: Role = (userId && roles[userId]) || "member";
  const isAdmin = isOwner || role === "admin";
  const access = clubAccess([
    ...groups.map(() => ({ status: "approved" as const })),
    ...waitingGroups.map(() => ({ status: "pending" as const })),
  ]);
  const myPhones = useMemo(
    () => (userId && me?.phone ? { ...phones, [userId]: me.phone } : phones),
    [phones, me, userId],
  );

  return (
    <AuthContext.Provider
      value={{
        ready,
        auth,
        me,
        members,
        refreshMembers,
        groups,
        group,
        groupsLoaded: groupsLoaded || groups.length > 0,
        isOwner,
        switchGroup,
        refreshGroups,
        joinGroup,
        squads,
        squadMembers,
        mySquadIds,
        squadViews,
        squad,
        switchSquad,
        role,
        isAdmin,
        roles,
        refreshSquads,
        access,
        waitingGroups,
        phones: myPhones,
        dmThreads,
        dmUnread: unreadCount(dmThreads),
        refreshDms,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
