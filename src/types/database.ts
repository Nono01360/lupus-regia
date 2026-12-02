export type PlatformRole = 'user' | 'support_agent' | 'super_admin';
export type MaintenanceMode = 'normal' | 'soft' | 'hard';
export type GameStatus = 'setup' | 'night' | 'resolution' | 'day' | 'vote' | 'finished';
export type GmRole = 'regisseur' | 'terrain' | 'regie_son';
export type WakeFrequency = 'every_night' | 'first_night' | 'even_nights' | 'odd_nights' | 'passive' | 'on_death';

export interface RoleAbility {
  type:
    | 'KILL'
    | 'ABSOLUTE_KILL'
    | 'PROTECT'
    | 'HEAL'
    | 'INSPECT_ROLE'
    | 'INSPECT_CAMP'
    | 'LINK_PLAYERS'
    | 'CONVERT_CAMP'
    | 'BLOCK_ABILITY'
    | 'MODIFY_VOTE_WEIGHT'
    | 'CUSTOM_NARRATIVE';
  target_count: number;
  allow_self?: boolean;
  max_uses_per_game?: number | null;
  params?: Record<string, unknown>;
}

export interface PassiveTrigger {
  event: 'ON_DEATH_BY_VOTE' | 'ON_DEATH_BY_WOLVES' | 'ON_ANY_DEATH';
  action: string;
  params?: Record<string, unknown>;
}

export interface RoleCatalogItem {
  id: string;
  parent_role_id: string | null;
  version: number;
  is_official: boolean;
  is_archived: boolean;
  creator_id: string | null;
  pack_name: string;
  name: string;
  slug: string;
  camp: string;
  custom_camp_name: string | null;
  icon_key: string;
  icon_url: string | null;
  public_description: string;
  mj_guide: string;
  wake_frequency: WakeFrequency;
  wake_priority: number;
  abilities: RoleAbility[];
  passive_triggers: PassiveTrigger[];
}

export interface PlayerRecord {
  id: string;
  game_id: string;
  badge_number: string | null;
  full_name: string;
  pseudo_rp: string | null;
  photo_url: string | null;
  costume_notes: string | null;
  zone: string | null;
  role_id: string | null;
  current_camp: string;
  is_alive: boolean;
  death_reason: string | null;
  death_turn: number | null;
  status_tags: string[];
  remaining_charges: Record<string, number>;
  mj_private_notes: string | null;
}

export interface GameRecord {
  id: string;
  join_code: string;
  mj_pin: string;
  title: string;
  owner_id: string;
  status: GameStatus;
  turn_number: number;
  timer_ends_at: string | null;
  timer_remaining_seconds: number | null;
  global_modifiers: {
    village_powers_disabled: boolean;
    [key: string]: unknown;
  };
  settings: {
    reveal_role_on_death: boolean;
    allow_offline_queue: boolean;
    [key: string]: unknown;
  };
}