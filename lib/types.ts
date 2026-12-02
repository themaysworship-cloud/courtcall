export type Profile = {
  id: string;
  full_name: string;
  /** Only your own number, or everyone's for admins (migration 007). Not on other people's profiles. */
  phone?: string;
  avatar_url: string | null;
  skill_level: string | null;
  bio: string | null;
  chat_alerts?: boolean;
};

export type Session = {
  id: string;
  play_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM:SS
  end_time: string | null;
  location: string;
  capacity: number;
  notes: string | null;
  created_by: string;
};

export type Signup = { session_id: string; user_id: string; created_at: string };

export type Message = {
  id: number;
  group_id?: string;
  /** Empty means club-wide (club chat, or a combined day's shared chat). */
  squad_id?: string | null;
  room: string;
  user_id: string;
  body: string;
  image_url?: string | null;
  created_at: string;
};

/** An admin's pin on a chat message. It stays until an admin unpins it. */
export type Pin = {
  message_id: number;
  group_id: string;
  squad_id: string | null;
  room: string;
  pinned_by: string | null;
  pinned_at: string;
};

export type Reaction = { message_id: number; user_id: string; emoji: string };

export type DayRsvp = {
  group_id?: string;
  squad_id?: string | null;
  play_date: string; // YYYY-MM-DD
  user_id: string;
  status: "in" | "out";
  /** A 3.5 – 4.0 member playing on a 3.0 – 3.5 day. Set by the database. */
  guest?: boolean;
  updated_at: string; // set by the database clock
};

export type Role = "admin" | "member";

export type SquadSlug = "30-35" | "35-40";

export type Squad = { id: string; group_id: string; slug: SquadSlug; name: string; fits: string[]; sort: number };

export type SquadMember = { squad_id: string; user_id: string; status: "approved" | "pending" };

export type Group = {
  id: string;
  slug: string | null;
  name: string;
  invite_code: string;
  has_ryvl: boolean;
  created_by: string | null;
};

/** The club's About page text. Members read it; admins edit it. */
export type AboutRow = {
  group_id: string;
  body: string;
  updated_by: string | null;
  updated_at: string;
};
