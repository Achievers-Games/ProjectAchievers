import type {
  BoardEntryKind,
  BoardPriority,
  BoardStatus,
  BoardType,
  FeedbackArea,
  FeedbackKind,
  FeedbackStatus,
} from '#prisma';

/**
 * Le board de l'équipe. Ses textes ne sont pas traduits : l'équipe et son Claude y écrivent en
 * français, et aucun joueur ne l'ouvre.
 */
export const BOARD_STATUS_LABELS: Record<BoardStatus, string> = {
  BACKLOG: 'Backlog',
  DOING: 'En cours',
  REVIEW: 'En review',
  DONE: 'Validé',
};
export const BOARD_TYPE_LABELS: Record<BoardType, string> = {
  FEATURE: 'Feature',
  BUG: 'Bug',
  CONTENT: 'Contenu',
  OTHER: 'Autre',
};
export const BOARD_PRIORITY_LABELS: Record<BoardPriority, string> = {
  HIGH: 'Haute',
  NORMAL: 'Normale',
  LOW: 'Basse',
};
export const BOARD_STATUSES = Object.keys(BOARD_STATUS_LABELS) as BoardStatus[];
export const BOARD_TYPES = Object.keys(BOARD_TYPE_LABELS) as BoardType[];
export const BOARD_PRIORITIES = Object.keys(BOARD_PRIORITY_LABELS) as BoardPriority[];

/** Le board tel que l'API l'envoie : les dates y sont du texte. */
export interface BoardFeedback {
  id: string;
  kind: FeedbackKind;
  area: FeedbackArea;
  status: FeedbackStatus;
  content: string;
  reply: string | null;
  userAgent: string | null;
  createdAt: string;
  taskId: number | null;
  user: { handle: string; displayName: string };
}
export interface BoardTask {
  id: number;
  title: string;
  details: string;
  type: BoardType;
  priority: BoardPriority;
  status: BoardStatus;
  link: string | null;
  createdAt: string;
  updatedAt: string;
  assignee: { handle: string; displayName: string } | null;
}
export interface BoardTaskDetail extends BoardTask {
  entries: {
    id: number;
    author: string;
    claude: boolean;
    kind: BoardEntryKind;
    text: string;
    createdAt: string;
  }[];
  feedback: BoardFeedback[];
}
export interface BoardToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}
export interface Board {
  revision: number;
  me: string;
  team: { handle: string; displayName: string }[];
  tasks: (BoardTask & { notes: number })[];
  feedback: BoardFeedback[];
  tokens: BoardToken[];
}

/** Un appel à l'API du board ; l'erreur porte le message à montrer. */
export async function boardApi<T>(method: string, path = '', body?: object): Promise<T> {
  const response = await fetch(`/api/board${path}`, {
    method,
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new Error('Le site ne répond pas. Vérifie ta connexion.');
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message ?? `Le site a répondu ${response.status}.`);
  return data as T;
}
