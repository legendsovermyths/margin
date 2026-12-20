import type { ChessComGame } from '../types';

export interface ExplorerRequest {
  db: 'masters' | 'lichess';
  fen: string;
  speeds?: ('ultraBullet' | 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence')[];
  ratings?: number[];
}

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
  opening?: { eco: string; name: string };
}

export interface ExplorerResult {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  topGames: { id: string; white: string; black: string; whiteRating?: number; blackRating?: number; year?: number; winner?: 'white' | 'black' | null; uci: string }[];
  opening?: { eco: string; name: string };
}

export type ExplorerResponse = { status: 'ok'; result: ExplorerResult } | { status: 'needs-token' } | { status: 'error'; message: string };

export type MonthResponse =
  | { status: 'ok'; games: ChessComGame[]; etag?: string }
  | { status: 'not-modified' }
  | { status: 'error'; message: string };

export type ArchivesResponse = { status: 'ok'; urls: string[] } | { status: 'error'; message: string };
