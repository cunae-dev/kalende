import { apiBase } from './server-address.ts';
import { t } from './i18n/index.ts';

type ApiFetch = (path: string, options: RequestInit) => Promise<Response>;

export function requestApi(path: `/${string}`, options: RequestInit = {}, fetcher: ApiFetch = fetch) {
  return fetcher(`${apiBase()}/api${path}`, options);
}

export interface User {
  id: string;
  /** Pseudo, chez soi seulement ; toujours null sur le service (#60). */
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  /** Adresse en attente de confirmation (changement d'adresse, ou membre invité). */
  pendingEmail: string | null;
  displayName: string;
  role: 'admin' | 'user';
  disabled: boolean;
  /** Faux pour un membre invité qui n'a pas encore choisi son mot de passe. */
  passwordSet: boolean;
  /** Mot de passe provisoire : la session ne sert qu'à le remplacer (#60). */
  mustChangePassword: boolean;
  /** Langue du compte (#83, !75) ; null : jamais choisie. */
  locale?: 'fr' | 'en' | null;
}

export type MemberAccess = 'invitation' | 'temporary_password';

export type NewMember = { displayName: string; role: User['role'] } & (
  | { access: 'invitation'; email: string }
  | { access: 'temporary_password'; username: string; email?: string }
);

export interface AccountChanges {
  username?: string;
  displayName?: string;
  email?: string | null;
  currentPassword?: string;
  locale?: 'fr' | 'en' | null;
}

export interface Setup {
  code: string;
  username: string;
  password: string;
  displayName: string;
  email?: string;
  householdName: string;
  currency: string;
  timezone: string;
  locale?: 'fr' | 'en';
}

export type UserSummary = Pick<User, 'id' | 'displayName'>;

export interface Session {
  token: string;
  expiresAt: string;
  user: User;
}

export interface Credentials {
  /** Adresse mail sur le service ; pseudo (ou adresse si SMTP) chez soi. */
  identifier: string;
  password: string;
}

export interface Signup {
  email: string;
  password: string;
  displayName: string;
  householdName: string;
  currency: string;
  timezone: string;
  locale?: 'fr' | 'en';
}

export type Mode = 'multi' | 'standalone';

/** Mode rendu par /meta : un serveur 0.4 dit encore service ou selfhost (#85). */
export function normalizeMode(mode: unknown): Mode | undefined {
  if (mode === 'multi' || mode === 'service') return 'multi';
  if (mode === 'standalone' || mode === 'selfhost') return 'standalone';
  return undefined;
}

export interface Meta {
  name: string;
  version: string;
  signupOpen: boolean;
  /** Absent avant la 0.4 : serveur trop ancien pour ce web (#44, #60). */
  mode?: Mode;
  setupRequired?: boolean;
  mailEnabled?: boolean;
  /** Bibliothèque d'icônes active (#81) ; absent avant la 0.5. */
  iconLibrary?: boolean;
  /** Démo (#65) : identifiants publics du compte de démonstration ; null ou absent hors démo. */
  demo?: { identifier: string; password: string } | null;
}

/**
 * Rejoindre l'espace qui invite un compte existant (#139) : ce que coûte le départ de l'espace actuel.
 * leave : il garde ses autres membres ; delete_household : seul membre, l'espace est supprimé avec ses
 * données ; last_admin : refusé tant qu'un autre administrateur n'est pas nommé.
 */
export interface JoinPreview {
  householdName: string;
  currentHouseholdName: string;
  role: User['role'];
  outcome: 'leave' | 'delete_household' | 'last_admin';
  /** Revenus dont le compte est le bénéficiaire dans l'espace quitté : supprimés au départ. */
  removedIncomes: number;
}

/** Réponse 202 identique dans tous les cas (pas d'énumération de comptes). */
export interface Accepted {
  status: 'accepted';
}

export type TokenScope = 'read' | 'write';

/** Jeton personnel (#67) : le secret n'est rendu qu'à la création. */
export interface ApiToken {
  id: string;
  name: string;
  scope: TokenScope;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export type WebhookEvent = 'dueSoon' | 'limitExceeded';

export type WebhookStatus = {
  at: string;
  ok: boolean;
  code: number | null;
};

export type WebhookConfig = {
  url: string;
  active: boolean;
  events: Record<WebhookEvent, boolean>;
  hasSecret: boolean;
  lastStatus: WebhookStatus | null;
};

export type WebhookInput = {
  url: string;
  active: boolean;
  events: Record<WebhookEvent, boolean>;
  secret?: string | null;
};

export type WebhookTestResult = {
  ok: boolean;
  status: number | null;
  durationMs: number;
};

export interface Household {
  name: string;
  currency: string;
  timezone: string;
  monthlyLimitCents: number | null;
  /** Admin seulement : les façons d'ajouter un membre sur ce serveur. */
  memberAccess?: MemberAccess[];
  /** Option pro/perso du foyer (#105), désactivée par défaut. */
  proEnabled?: boolean;
}

/** Totaux séparés quand l'option pro/perso est active (#105) ; absents sinon. */
export interface ScopeTotals {
  personal: { expenseCents: number; incomeCents: number };
  professional: { expenseCents: number; incomeCents: number };
}

export interface Schedule {
  cycleUnit: 'week' | 'month' | 'year';
  cycleInterval: number;
  anchorDate: string;
}

export interface CommitmentInput {
  name: string;
  /** Marqueur pro (#105) ; absent : perso. */
  professional?: boolean;
  /** Devise de l'entrée (#82) ; absente : celle du foyer. */
  currency?: string;
  endDate: string | null;
  billing: { amountCents: number; schedule: Schedule };
  categoryId?: string | null;
  paymentMethodId?: string | null;
}

export interface RevisionInput {
  effectiveFrom: string;
  amountCents: number;
  schedule?: Schedule;
}

export interface Revision {
  id: string;
  effectiveFrom: string;
  amountCents: number;
  schedule: Schedule | null;
}

export interface Commitment {
  id: string;
  categoryId: string | null;
  paymentMethodId: string | null;
  name: string;
  currency: string;
  status: 'active' | 'ended';
  endDate: string | null;
  schedule: Schedule;
  nextOccurrence: { date: string; amountCents: number } | null;
  revisions: Revision[];
  /** Change à chaque nouvelle icône (#52) ; absent ou null sans icône. */
  iconVersion?: string | null;
  /** Marqueur pro (#105). */
  professional?: boolean;
}

export interface Reference {
  id: string;
  name: string;
}

export type ReferenceKind = 'income-types' | 'categories' | 'payment-methods';

type Beneficiary = { userId: string; beneficiaryName?: never }
  | { userId?: never; beneficiaryName: string };

export type IncomeUpdate = { name: string; endDate: string | null; incomeTypeId: string; currency?: string; professional?: boolean } & Beneficiary;
export type IncomeInput = IncomeUpdate & Pick<CommitmentInput, 'billing'>;

export interface Income extends Omit<Commitment, 'categoryId' | 'paymentMethodId' | 'iconVersion'> {
  userId: string | null;
  beneficiaryName: string | null;
  incomeTypeId: string;
}

export interface Occurrence {
  entryId: string;
  direction: 'expense' | 'income';
  name: string;
  date: string;
  amountCents: number;
  currency: string;
  /** Montant dans la devise du foyer au dernier taux connu (#82) ; null sans taux. */
  householdAmountCents: number | null;
  /** Marqueur pro de l'entrée (#105). */
  professional?: boolean;
}

/** Devises utilisables (#82) : celle du foyer, puis celles dont le serveur connaît le taux. */
export interface Currencies {
  householdCurrency: string;
  currencies: { code: string; rateDate: string | null }[];
}

export interface MonthTotal {
  month: string;
  currency: string;
  expenseCents: number;
  incomeCents: number;
  limitCents: number | null;
  overLimit: boolean;
  /** Au moins un montant converti d'une autre devise : afficher « ≈ » (#82). */
  approximate: boolean;
  /** « ≈ » sur la seule ligne concernée (#88, #137) ; absents d'un serveur plus ancien. */
  expenseApproximate?: boolean;
  incomeApproximate?: boolean;
  /** Date du plus ancien taux utilisé ; null sans conversion. */
  rateDate: string | null;
  /** Au moins une échéance sans taux, absente des totaux. */
  missingRates: boolean;
  byScope?: ScopeTotals;
}

/** GET /stats/annual (#15) : année civile, échéances futures comprises (estimation). */
export interface AnnualStats {
  year: number;
  computedOn: string;
  currency: string;
  expenseCents: number;
  incomeCents: number;
  byCategory: { categoryId: string | null; expenseCents: number }[];
  byMonth: { month: string; expenseCents: number; incomeCents: number }[];
  previousYear: { year: number; expenseCents: number; incomeCents: number };
  approximate: boolean;
  /** « ≈ » sur le seul total concerné (#88). */
  expenseApproximate: boolean;
  incomeApproximate: boolean;
  rateDate: string | null;
  missingRates: boolean;
  byScope?: ScopeTotals;
}

export interface FieldIssue {
  field: string;
  /** Code stable à traduire (!71) ; le message n'est qu'un texte français d'appoint. */
  code?: string;
  message: string;
  params?: Record<string, string | number>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly errors: FieldIssue[];

  constructor(status: number, code?: string, errors: FieldIssue[] = []) {
    super(`Erreur API (HTTP ${status})`);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

interface ApiOptions {
  token?: string;
  onUnauthorized?: () => void;
  fetcher?: ApiFetch;
}

export function createApi({ token, onUnauthorized, fetcher }: ApiOptions = {}) {
  async function send(path: `/${string}`, options: RequestInit & { headers: Headers }) {
    if (token) options.headers.set('Authorization', `Bearer ${token}`);
    const response = await requestApi(`/v1${path}`, { redirect: 'error', ...options }, fetcher);

    if (!response.ok) {
      if (response.status === 401 && token) onUnauthorized?.();
      const problem = await response.json().catch(() => null);
      const errors = response.status === 422 && Array.isArray(problem?.errors)
        ? problem.errors.filter((issue: FieldIssue) =>
          typeof issue?.field === 'string' && typeof issue.message === 'string')
        : [];
      throw new ApiError(response.status, typeof problem?.code === 'string' ? problem.code : undefined, errors);
    }
    return response;
  }

  async function call<Result>(path: `/${string}`, method = 'GET', body?: object): Promise<Result> {
    const headers = new Headers({ Accept: 'application/json, application/problem+json' });
    if (body) headers.set('Content-Type', 'application/json');
    const response = await send(path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    return response.status === 204 ? undefined as Result : response.json();
  }

  return {
    meta: async () => {
      const meta = await call<Meta>('/meta');
      const mode = normalizeMode(meta.mode);
      return mode ? { ...meta, mode } : meta;
    },
    signup: (input: Signup) => call<Accepted>('/auth/signup', 'POST', input),
    setup: (input: Setup) => call<Session>('/setup', 'POST', input),
    // Inscription : 201 avec une session ; confirmation d'une nouvelle adresse : 204, sans session.
    // Inscription (#75) : le mot de passe choisi est redemandé ; sans lui, 422 password_required.
    verifyLink: (token: string, password?: string) =>
      call<Session | undefined>('/auth/verify', 'POST', password === undefined ? { token } : { token, password }),
    verifyCode: (email: string, code: string, password: string) => call<Session>('/auth/verify', 'POST', { email, code, password }),
    resendVerification: (email: string) => call<Accepted>('/auth/verify/resend', 'POST', { email }),
    forgotPassword: (identifier: string) => call<Accepted>('/auth/password/forgot', 'POST', { identifier }),
    resetPassword: (token: string, newPassword: string) =>
      call<void>('/auth/password/reset', 'POST', { token, newPassword }),
    login: (input: Credentials) => call<Session>('/auth/login', 'POST', input),
    // Rejoindre un autre espace (#139) : avec la session du compte invité ; la session reste ouverte.
    joinPreview: (token: string) => call<JoinPreview>('/auth/join/preview', 'POST', { token }),
    join: (token: string, deleteHousehold = false) =>
      call<{ user: User }>('/auth/join', 'POST', deleteHousehold ? { token, deleteHousehold } : { token }),
    me: () => call<User>('/auth/me'),
    updateMe: (input: AccountChanges) => call<User>('/auth/me', 'PATCH', input),
    // Jetons personnels (#67, écran #113) : gérés avec une session, jamais avec un jeton.
    tokens: () => call<ApiToken[]>('/auth/tokens'),
    addToken: (input: { name: string; scope: TokenScope; expiresAt: string | null }) =>
      call<ApiToken & { token: string }>('/auth/tokens', 'POST', input),
    removeToken: (id: string) => call<void>(`/auth/tokens/${encodeURIComponent(id)}`, 'DELETE'),
    // Administration (#112, contrat de l’API) : actions destructives, mot de passe ou nom du foyer exigés.
    // Contrat de !127 : le foyer part avec DELETE /auth/me { deleteHousehold: true } (admin), ou de
    // lui-même quand le dernier membre supprime son compte ; la purge attend { confirm: nom du foyer }.
    deleteMe: (password: string, deleteHousehold = false) =>
      call<void>('/auth/me', 'DELETE', deleteHousehold ? { password, deleteHousehold: true } : { password }),
    // Purge durcie (#115, !129) : nom du foyer et mot de passe ; mauvais mot de passe : 422 invalid_password.
    purgeHousehold: (householdName: string, password: string) =>
      call<void>('/household/purge', 'POST', { confirm: householdName, password }),
    sendEmailConfirmation: () => call<Accepted>('/auth/email/verification', 'POST'),
    changePassword: (currentPassword: string, newPassword: string) =>
      call<void>('/auth/password', 'PUT', { currentPassword, newPassword }),
    users: () => call<(User | UserSummary)[]>('/users'),
    // Invitation : 202 identique ; mot de passe provisoire (chez soi) : 201, montré une seule fois.
    addMember: (input: NewMember) =>
      call<Accepted | { user: User; temporaryPassword: string }>('/users', 'POST', input),
    temporaryPassword: (id: string) =>
      call<{ temporaryPassword: string }>(`/users/${encodeURIComponent(id)}/temporary-password`, 'POST'),
    updateUser: (id: string, input: Partial<Pick<User, 'displayName' | 'role' | 'disabled'>> & { username?: string }) =>
      call<User>(`/users/${encodeURIComponent(id)}`, 'PATCH', input),
    logout: () => call<void>('/auth/logout', 'POST'),
    references: (kind: ReferenceKind) => call<Reference[]>(`/references/${kind}`),
    addReference: (kind: ReferenceKind, name: string) =>
      call<Reference>(`/references/${kind}`, 'POST', { name }),
    removeReference: (kind: ReferenceKind, id: string) =>
      call<void>(`/references/${kind}/${encodeURIComponent(id)}`, 'DELETE'),
    incomes: () => call<Income[]>('/incomes'),
    addIncome: (input: IncomeInput) => call<Income>('/incomes', 'POST', input),
    updateIncome: (id: string, input: IncomeUpdate) =>
      call<Income>(`/incomes/${encodeURIComponent(id)}`, 'PATCH', input),
    deleteIncome: (id: string) => call<void>(`/incomes/${encodeURIComponent(id)}`, 'DELETE'),
    household: () => call<Household>('/household'),
    setProEnabled: (proEnabled: boolean) => call<Household>('/household', 'PATCH', { proEnabled }),
    setLimit: (monthlyLimitCents: number | null) =>
      call<Household>('/household', 'PATCH', { monthlyLimitCents }),
    commitments: () => call<Commitment[]>('/commitments'),
    addCommitment: (input: CommitmentInput) => call<Commitment>('/commitments', 'POST', input),
    deleteCommitment: (id: string) => call<void>(`/commitments/${encodeURIComponent(id)}`, 'DELETE'),
    updateCommitment: (id: string, input: Omit<CommitmentInput, 'billing'>) =>
      call<Commitment>(`/commitments/${encodeURIComponent(id)}`, 'PATCH', input),
    addRevision: (id: string, input: RevisionInput) =>
      call<Revision>(`/entries/${encodeURIComponent(id)}/revisions`, 'POST', input),
    replaceRevision: (id: string, revisionId: string, input: RevisionInput) =>
      call<Revision>(`/entries/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}`, 'PUT', input),
    deleteRevision: (id: string, revisionId: string) =>
      call<void>(`/entries/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}`, 'DELETE'),
    // Icône (#52) : fichier brut à l'envoi ; à la lecture, le navigateur revérifie son cache (ETag).
    setIcon: async (id: string, file: Blob, type: string) => {
      const headers = new Headers({ Accept: 'application/json, application/problem+json', 'Content-Type': type });
      const response = await send(`/commitments/${encodeURIComponent(id)}/icon`, { method: 'PUT', headers, body: file });
      return response.json() as Promise<Commitment>;
    },
    // Bibliothèque d'icônes (#81) : la recherche reste sur le serveur, qui télécharge l'icône choisie.
    searchIcons: (q: string) => call<{ results: { name: string }[] }>(`/icon-library?${new URLSearchParams({ q })}`),
    // Aperçu d'une icône (#93) : route publique du serveur, affichée dans une <img> de même origine.
    // Le nom est celui de la recherche ; le serveur refuse tout le reste.
    iconPreview: (name: string) => `${apiBase()}/api/v1/icon-library/${encodeURIComponent(name)}/preview`,
    setIconFromLibrary: (id: string, name: string) =>
      call<Commitment>(`/commitments/${encodeURIComponent(id)}/icon/library`, 'PUT', { name }),
    deleteIcon: (id: string) => call<Commitment>(`/commitments/${encodeURIComponent(id)}/icon`, 'DELETE'),
    icon: async (id: string) => {
      const response = await send(`/commitments/${encodeURIComponent(id)}/icon`, { headers: new Headers(), cache: 'no-cache' });
      return response.blob();
    },
    // Export CSV (#100) : lu avec le jeton, comme les icônes, puis proposé au téléchargement.
    exportEntries: async (separator: CsvSeparator, options?: { signal?: AbortSignal }) => {
      const response = await send(`/export/entries.csv?${new URLSearchParams({ separator })}`, {
        headers: new Headers({ Accept: 'text/csv' }),
        cache: 'no-store',
        ...(options?.signal ? { signal: options.signal } : {}),
      });
      return { blob: await response.blob(), name: csvFileName(response.headers.get('Content-Disposition')) };
    },
    currencies: () => call<Currencies>('/currencies'),
    occurrences: (from: string, to: string) =>
      call<Occurrence[]>(`/occurrences?${new URLSearchParams({ from, to })}`),
    // scope (#131) : bilan d'un seul périmètre, calculé par le serveur ; absent = tout le foyer.
    annual: (year: number, scope?: 'personal' | 'professional') =>
      call<AnnualStats>(`/stats/annual?${new URLSearchParams({ year: String(year), ...(scope ? { scope } : {}) })}`),
    month: (month: string) => call<MonthTotal[]>(
      `/stats/monthly?${new URLSearchParams({ from: month, to: month })}`,
    ),
    // Notifications par webhook (#133) : admin seulement, session (pas de jeton d'API), refusé en démo.
    webhook: () => call<WebhookConfig | null>('/notifications/webhook'),
    saveWebhook: (input: WebhookInput) => call<WebhookConfig>('/notifications/webhook', 'PUT', input),
    deleteWebhook: () => call<void>('/notifications/webhook', 'DELETE'),
    testWebhook: () => call<WebhookTestResult>('/notifications/webhook/test', 'POST'),
  };
}

export type KalendeApi = ReturnType<typeof createApi>;

export type CsvSeparator = 'semicolon' | 'comma';

/**
 * Nom du fichier donné par le serveur (kalende-AAAA-MM-JJ.csv) ; sans en-tête lisible (serveur
 * distant de l'app mobile sans Access-Control-Expose-Headers), même forme avec la date du jour.
 */
export function csvFileName(disposition: string | null, today = new Date()) {
  const name = /filename="(kalende-\d{4}-\d{2}-\d{2}\.csv)"/.exec(disposition ?? '')?.[1];
  if (name) return name;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `kalende-${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}.csv`;
}

export function apiMessage(error: unknown, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'first_revision') return t('error.first_revision');
  if (error.code === 'name_taken') return t('error.name_taken');
  if (error.code === 'last_admin') return t('error.last_admin');
  if (error.code === 'email_not_verified') return t('error.email_not_verified');
  if (error.code === 'invalid_code') return t('error.invalid_code');
  if (error.code === 'password_required') return t('error.password_required');
  if (error.code === 'invalid_password') return t('error.invalid_password');
  if (error.code === 'too_many_attempts') return t('error.too_many_attempts');
  if (error.code === 'limit_reached') return t('error.limit_reached');
  if (error.code === 'invalid_token') return t('error.invalid_token');
  if (error.code === 'wrong_account') return t('error.wrong_account');
  if (error.code === 'already_member') return t('error.already_member');
  if (error.code === 'signup_closed') return t('error.signup_closed');
  if (error.code === 'username_taken') return t('error.username_taken');
  if (error.code === 'email_taken') return t('error.email_taken');
  if (error.code === 'mail_disabled') return t('error.mail_disabled');
  if (error.code === 'email_required') return t('error.email_required');
  if (error.code === 'invalid_setup_code') return t('error.invalid_setup_code');
  if (error.code === 'setup_unavailable') return t('error.setup_unavailable');
  if (error.code === 'password_change_required') return t('error.password_change_required');
  if (error.code === 'own_account') return t('error.own_account');
  if (error.code === 'already_verified') return t('error.already_verified');
  if (error.code === 'demo_mode') return t('error.demo_mode');
  if (error.code === 'icon_library_disabled') return t('error.icon_library_disabled');
  if (error.code === 'icon_library_unavailable') return t('error.icon_library_unavailable');
  if (error.code === 'icon_too_large') return t('error.icon_too_large');
  if (error.errors.some((issue) => issue.code === 'unknown_icon')) return t('field.unknown_icon');
  if (error.status === 413) return t('error.413');
  if (error.code === 'unsupported_icon_type') return t('error.unsupported_icon_type');
  if (error.code === 'invalid_icon') return t('error.invalid_icon');
  if (error.code === 'token_forbidden') return t('error.token_forbidden');
  if (error.status === 403) return t('error.403');
  if (error.status === 429) return t('error.429');
  if (error.code === 'unsupported_currency') return t('error.unsupported_currency');
  if (error.code === 'no_exchange_rate') return t('error.no_exchange_rate');
  if (error.code === 'duplicate_effective_date') return t('error.duplicate_effective_date');
  if (error.code === 'before_first_revision') return t('error.before_first_revision');
  if (error.code === 'anchor_before_effective') return t('error.anchor_before_effective');
  if (error.status === 422) return t('error.422');
  return fallback;
}
