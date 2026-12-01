"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { supabase, isConfigured } from "@/lib/supabase";
import type { Group, Profile, Role, Squad, SquadMember } from "@/lib/types";
import { pickSquad, viewableSquads, type SquadView } from "@/lib/squads";
import { cached, clearCache, remember } from "@/lib/cache";
import { takePendingInvite, savePendingInvite, inviteFromPath } from "@/lib/invite";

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
    const { data: mine, error } = await supabase.from("group_members").select("group_id").eq("user_id", userId);
    if (error) return groups; // offline or a hiccup: keep what we have
    const ids = (mine ?? []).map((r) => r.group_id as string);
    let list: Group[] = [];
    if (ids.length) {
      const { data } = await supabase.from("groups").select("*").in("id", ids).order("created_at");
      list = (data ?? []) as Group[];
    }
    setGroups(remember("groups", list));
    setGroupsLoaded(true);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const gid = group?.id;
  const refreshMembers = useCallback(async () => {
    if (!userId) return;
    const { data: mine } = await supabase.from("profiles").select("*").eq("id", userId).single();
    if (mine) setMe(remember("me", mine as Profile));
    if (!gid) return;
    const { data: rows } = await supabase.from("group_members").select("user_id, role").eq("group_id", gid);
    const roleMap: Record<string, Role> = {};
    (rows ?? []).forEach((r) => (roleMap[r.user_id as string] = (r.role as Role) ?? "member"));
    if (rows) setRoles(remember(`roles:${gid}`, roleMap));
    const ids = (rows ?? []).map((r) => r.user_id as string);
    if (!ids.length) return;
    const { data } = await supabase.from("profiles").select("*").in("id", ids).order("full_name");
    if (!data) return;
    const map: Record<string, Profile> = {};
    data.forEach((p) => (map[p.id] = p as Profile));
    setMembers(remember(`members:${gid}`, map));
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

  const joinGroup = useCallback(
    async (code: string) => {
      const { data, error } = await supabase.rpc("join_group", { code });
      if (error) throw new Error(error.message);
      const id = data as string;
      await refreshGroups();
      switchGroup(id);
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
        }
      }
      await refreshGroups();
      const { data: owner } = await supabase.from("app_owners").select("user_id").eq("user_id", userId).maybeSingle();
      setIsOwner(Boolean(owner));
    })();
  }, [userId, refreshGroups]);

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
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
