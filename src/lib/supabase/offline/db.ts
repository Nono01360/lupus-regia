import Dexie, { type Table } from 'dexie';
import type { GameRecord, PlayerRecord, RoleCatalogItem } from '@/types/database';

export interface OutboxMutation {
  id?: number;
  mutation_uuid: string;
  game_id: string;
  table_name: 'players' | 'game_events_log' | 'games' | 'night_action_locks';
  operation: 'INSERT' | 'UPDATE' | 'UPSERT';
  payload: Record<string, unknown>;
  created_at: number;
  retry_count: number;
  status: 'pending' | 'syncing' | 'failed';
  error_message?: string;
}

export class LupusOfflineDB extends Dexie {
  games!: Table<GameRecord, string>;
  players!: Table<PlayerRecord, string>;
  roles!: Table<RoleCatalogItem, string>;
  outbox!: Table<OutboxMutation, number>;

  constructor() {
    super('LupusRegiaOfflineDB');
    this.version(1).stores({
      games: 'id, join_code, status',
      players: 'id, game_id, badge_number, zone, is_alive',
      roles: 'id, slug, camp, wake_priority, is_official',
      outbox: '++id, mutation_uuid, game_id, status, created_at',
    });
  }
}

export const offlineDb = new LupusOfflineDB();