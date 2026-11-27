export type AppView =
  | 'welcome'
  | 'discover'
  | 'room'
  | 'tournaments'
  | 'studio'
  | 'chat'
  | 'about'
  | 'contact'
  | 'admin';

export type CardTheme = 'gold' | 'silver' | 'bronze' | 'special' | 'elite';

export type PitchPosition = 'GK' | 'DEF' | 'MID' | 'FWD' | 'SUB';

export type TeamSide = 'home' | 'away' | 'bench';

export interface PlayerCardPreset {
  name: string;
  pos: PitchPosition;
  ovr: number;
  jersey: number;
  club: string;
  theme: CardTheme;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
  photoData?: string;
}

export interface RosterSlot {
  id: string;
  team: TeamSide;
  pos: PitchPosition;
  order: number;
  status: 'empty' | 'occupied';
  uid: string | null;
  name: string;
  jersey: number;
  ovr: number;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
  theme: CardTheme;
  photoData: string;
  paid: boolean;
  joinedAt?: number;
}

export interface MatchRoom {
  id: string;
  title: string;
  region: string;
  district: string;
  pitchName: string;
  matchDate: string;
  startTime: string;
  endTime: string;
  matchAt: number;
  matchEndAt: number;
  capacity: 10 | 12 | 14 | 16;
  formation: string;
  pitchPrice: number;
  homeTeam: string;
  awayTeam: string;
  ibanOwner?: string;
  iban?: string;
  description?: string;
  hasPin: boolean;
  roomPinSalt?: string;
  roomPinHash?: string;
  ownerUid: string;
  ownerName: string;
  occupiedCount: number;
  roster: Record<string, RosterSlot>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  uid: string;
  sender: string;
  photoData?: string;
  roomId?: string;
  text: string;
  createdAt?: unknown;
}

export interface TournamentTeam {
  name: string;
  players: string[];
}

export interface TournamentMatch {
  id: string;
  round: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
  played: boolean;
}

export interface Tournament {
  id: string;
  title: string;
  location?: string;
  status: 'active' | 'completed';
  ownerUid: string;
  ownerName: string;
  teams: Record<string, TournamentTeam>;
  matches: Record<string, TournamentMatch>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MatchHistoryItem {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  pitchName?: string;
  tournamentId?: string;
  recordedByUid: string;
  playedAt?: string;
  createdAt?: unknown;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  photoData?: string;
  role: 'user' | 'admin';
  savedCard?: PlayerCardPreset | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  title: string;
  message: string;
  read: boolean;
  createdAt?: unknown;
}

export interface ContactMessageItem {
  id: string;
  uid: string;
  name: string;
  email: string;
  message: string;
  status: 'new' | 'reviewed';
  createdAt?: unknown;
}

export interface SponsorItem {
  id: string;
  title: string;
  imageUrl?: string;
  linkUrl?: string;
  description?: string;
  active: boolean;
  createdAt?: unknown;
}

export interface AnnouncementData {
  text: string;
  active: boolean;
  updatedByUid: string;
  updatedAt?: unknown;
}
