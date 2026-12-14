// Kalende mobile : même parcours que le web (+page.svelte) — serveur, connexion, puis cinq
// sections dans un menu en bas (Accueil, Revenus, Calendrier, Bilan, Paramètres).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as NativeAppState, BackHandler, Linking, Pressable, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { loadStorage } from './boot';
import { AppContext, type AppState, type Overview, type ServerInfo } from './context';
import { docUrl } from './help-url';
import { HelpIcon, NavIcon, type Section } from './icons';
import { overviewStartDates, readOverviewEntries } from './incomes-reads';
import { createLatestRequest } from './latest-request';
import { readLocalNotificationPrefs } from './local-notifications';
import { clearLocalNotifications, syncLocalNotifications } from './native-notifications';
import { readSession, saveSession } from './session';
import { closeLocalSession, performLogout, scheduleSessionExpiry } from './session-logic';
import {
  ApiError, apiMessage, createApi, detectLocale, emptyMonth, householdDate, mayOnboard, needsOnboarding, readSkipped, readTourDone, saveSkipped, saveTourDone, isLocale, locale, readServer, setLocale, t, type Income, type ScopeFilter, type Session, type User,
} from './shared';
import { ThemeProvider, useTheme } from './theme';
import { Button, Heading, Message, Txt, styles as ui } from './ui';
import { Login } from './screens/Login';
import { Setup } from './screens/Setup';
import { ForcedPassword } from './screens/ForcedPassword';
import { Home } from './screens/Home';
import { Incomes } from './screens/Incomes';
import { CalendarScreen } from './screens/Calendar';
import { Annual } from './screens/Annual';
import { Settings } from './screens/Settings';
import { Onboarding } from './screens/Onboarding';
import { GuidedTour } from './screens/GuidedTour';
import { ErrorBoundary } from './ErrorBoundary';
import { Opening } from './Opening';

const sections: Section[] = ['accueil', 'revenus', 'calendrier', 'bilan', 'parametres'];

function deviceLocale() {
  try {
    const language = Intl.DateTimeFormat().resolvedOptions().locale;
    return detectLocale(null, language ? [language.replaceAll('_', '-')] : []);
  } catch {
    return 'fr';
  }
}

export default function App() {
  const [ready, setReady] = useState(false);
  // Ouverture (Opening.tsx) : le mot « Kalende » couvre l'app jusqu'à ce que Root ait vérifié
  // le serveur et la session, puis disparaît en fondu sur l'écran déjà rendu.
  const [opened, setOpened] = useState(false);
  const [openingShown, setOpeningShown] = useState(true);
  const markOpened = useCallback(() => setOpened(true), []);
  const hideOpening = useCallback(() => setOpeningShown(false), []);
  useEffect(() => {
    void loadStorage().then(() => {
      // La langue choisie sur l'appareil, sinon celle du système (sans l'enregistrer).
      const saved = localStorage.getItem('kalende.locale');
      setLocale(isLocale(saved) ? saved : deviceLocale(), isLocale(saved) ? undefined : null);
      setReady(true);
    });
  }, []);
  return (
    <SafeAreaProvider>
      {ready ? (
        <View style={ui.flex} importantForAccessibility={openingShown ? 'no-hide-descendants' : 'auto'}>
          <ThemeProvider>
            <Root onOpened={markOpened} />
          </ThemeProvider>
        </View>
      ) : null}
      {openingShown ? (
        <Opening ready={ready && opened} label={t('app.loading', {}, ready ? locale() : deviceLocale())} onDone={hideOpening} />
      ) : null}
    </SafeAreaProvider>
  );
}

function Root({ onOpened }: { onOpened: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [, setLocaleVersion] = useState(0);
  const [opening, setOpening] = useState(true);
  // Première ouverture : l'écran Opening couvre l'app ; ensuite (réessayer, changer de serveur),
  // le texte « Chargement de Kalende… » revient.
  const [openedOnce, setOpenedOnce] = useState(false);
  useEffect(() => {
    if (opening || openedOnce) return;
    setOpenedOnce(true);
    onOpened();
  }, [opening, openedOnce, onOpened]);
  const [openingError, setOpeningError] = useState('');
  const [needServer, setNeedServer] = useState(!readServer());
  const [server, setServer] = useState<ServerInfo | null>(null);
  const [serverProblem, setServerProblem] = useState<'' | 'old' | 'setup'>('');
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState('');
  // Fermeture de session en cours (#142) : couvre tout l'écran tant que l'effacement n'est pas confirmé.
  const [closing, setClosing] = useState<{ message: string; failed: boolean } | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [section, setSection] = useState<Section>('accueil');
  const [refresh] = useState(createLatestRequest);
  const cancelExpiry = useRef<(() => void) | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const serverRef = useRef<ServerInfo | null>(null);
  serverRef.current = server;

  const relocalize = useCallback(() => setLocaleVersion((v) => v + 1), []);

  const closeLocal = useCallback(async (message: string) => {
    setClosing({ message, failed: false });
    try {
      await closeLocalSession(() => saveSession(null), clearLocalNotifications);
      setNotice(message);
      setClosing(null);
    } catch (cause) {
      console.warn('[kalende] échec de suppression de la session', cause);
      setClosing({ message, failed: true });
    }
  }, []);

  const endSession = useCallback((message = ''): Promise<void> => {
    sessionRef.current = null;
    refresh.invalidate();
    cancelExpiry.current?.();
    cancelExpiry.current = null;
    setSession(null);
    setOverview(null);
    setOnboarding(false);
    setTourOpen(false);
    setScopeFilter('all');
    setLoadError('');
    setSection('accueil');
    setNotice('');
    return closeLocal(message);
  }, [closeLocal, refresh]);

  const api = useMemo(() => {
    const token = session?.token;
    return createApi({
      token,
      onUnauthorized: () => {
        if (token && sessionRef.current?.token === token) void endSession(t('session.expired'));
      },
    });
  }, [session?.token, endSession]);

  const loadOverview = useCallback(async (active: Session, sharedIncomes?: Promise<Income[]>) => {
    const token = active.token;
    if (sessionRef.current?.token !== token) return;
    const isCurrent = refresh.start();
    const client = createApi({
      token,
      onUnauthorized: () => {
        if (sessionRef.current?.token === token) void endSession(t('session.expired'));
      },
    });
    setLoadError('');
    try {
      const [household, commitments, incomes] = await readOverviewEntries(client, sharedIncomes);
      if (!isCurrent()) return;
      const today = householdDate(household.timezone);
      const month0 = today.slice(0, 7);
      // Accueil d'un nouveau foyer (#104) : liste des moyens lue seulement si l'écran reste possible.
      const context = {
        admin: active.user.role === 'admin', demo: !!serverRef.current?.demo,
        commitments: commitments.length, skipped: readSkipped(active.user.id),
      };
      const [[summary], paymentMethods] = await Promise.all([
        client.month(month0),
        mayOnboard(context) ? client.references('payment-methods').then((list) => list.length, () => null) : null,
      ]);
      if (isCurrent()) {
        const month = summary ?? emptyMonth(month0, household.currency, household.monthlyLimitCents);
        setOverview((previous) => ({
          household, month, commitments, today,
          startDates: overviewStartDates(commitments, incomes, previous?.startDates),
        }));
        setOnboarding(needsOnboarding({ ...context, paymentMethods }));
        void syncLocalNotifications({
          api: client,
          today,
          demo: !!serverRef.current?.demo,
          prefs: readLocalNotificationPrefs(active.user.id),
        }).catch(() => undefined);
      }
    } catch (cause) {
      if (isCurrent()) setLoadError(apiMessage(cause, t('app.refreshFailed')));
    }
  }, [endSession, refresh]);

  const startSession = useCallback((active: Session, info: ServerInfo) => {
    const accountLocale = active.user.locale;
    if (info.demo) {
      // Démo (#65) : compte partagé, la langue de l'appareil l'emporte.
      if (accountLocale !== locale()) void createApi({ token: active.token }).updateMe({ locale: locale() }).catch(() => undefined);
    } else if (isLocale(accountLocale) && accountLocale !== locale()) {
      setLocale(accountLocale);
      relocalize();
    } else if (!accountLocale && !active.user.mustChangePassword) {
      void createApi({ token: active.token }).updateMe({ locale: locale() }).catch(() => undefined);
    }
    sessionRef.current = active;
    refresh.invalidate();
    setSession(active);
    setNotice('');
    void saveSession(active);
    cancelExpiry.current?.();
    cancelExpiry.current = scheduleSessionExpiry(active.expiresAt, () => void endSession(t('session.expired')));
    if (!active.user.mustChangePassword) void loadOverview(active);
  }, [endSession, loadOverview, refresh, relocalize]);

  const initialize = useCallback(async () => {
    if (!readServer()) {
      setNeedServer(true);
      setOpening(false);
      return;
    }
    setOpening(true);
    setOpeningError('');
    setServerProblem('');
    try {
      const meta = await createApi().meta();
      if (!meta.mode) {
        setServerProblem('old');
        return;
      }
      const info: ServerInfo = {
        mode: meta.mode,
        signupOpen: meta.signupOpen ?? false,
        mailEnabled: meta.mailEnabled ?? false,
        iconLibrary: meta.iconLibrary ?? false,
        demo: meta.demo ?? null,
        version: meta.version,
      };
      setServer(info);
      setNeedServer(false);
      if (meta.setupRequired) {
        setServerProblem('setup');
        return;
      }
      const stored = await readSession();
      if (!stored) return;
      if (Date.parse(stored.expiresAt) <= Date.now()) {
        void endSession(t('session.expired'));
        return;
      }
      try {
        const user = await createApi({ token: stored.token }).me();
        startSession({ ...stored, user }, info);
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 401)) throw cause;
        void endSession(t('session.expired'));
      }
    } catch {
      setOpeningError(t('app.unreachable'));
    } finally {
      setOpening(false);
    }
  }, [endSession, startSession]);

  useEffect(() => {
    void initialize();
    return () => {
      cancelExpiry.current?.();
      cancelExpiry.current = null;
    };
  }, [initialize]);

  const signedIn = session !== null;

  useEffect(() => {
    if (!signedIn) return;
    let backgrounded = NativeAppState.currentState === 'background';
    const subscription = NativeAppState.addEventListener('change', (next) => {
      if (next === 'background') backgrounded = true;
      if (next !== 'active' || !backgrounded) return;
      backgrounded = false;
      const active = sessionRef.current;
      if (!active || active.user.mustChangePassword) return;
      if (Date.parse(active.expiresAt) <= Date.now()) void endSession(t('session.expired'));
      else void loadOverview(active);
    });
    return () => subscription.remove();
  }, [endSession, loadOverview, signedIn]);

  // Bouton retour d'Android : revient à l'accueil avant de quitter l'app.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (signedIn && section !== 'accueil') {
        setSection('accueil');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [signedIn, section]);

  const changeServer = useCallback(() => {
    void endSession('');
    setServer(null);
    setNeedServer(true);
  }, [endSession]);

  const onAccountChanged = useCallback((user: User) => {
    const current = sessionRef.current;
    if (!current || current.user.id !== user.id) return;
    if (user.disabled) {
      void endSession(t('session.disabled'));
      return;
    }
    const next = { ...current, user };
    sessionRef.current = next;
    setSession(next);
    void saveSession(next);
  }, [endSession]);

  const logout = useCallback(async () => {
    await performLogout(
      () => api.logout(),
      () => endSession(t('session.loggedOut')),
    );
  }, [api, endSession]);

  const openOnboarding = useCallback(() => {
    setSection('accueil');
    setOnboarding(true);
  }, []);

  const state = useMemo<AppState | null>(() => session && server ? {
    api, session, server, overview,
    reload: (incomes) => loadOverview(session, incomes),
    admin: session.user.role === 'admin',
    logout, endSession, changeServer, onAccountChanged, relocalize,
    scopeFilter, setScopeFilter, openOnboarding,
  } : null, [api, session, server, overview, loadOverview, logout, endSession, changeServer, onAccountChanged, relocalize, scopeFilter, openOnboarding]);

  const screen = (() => {
    if (closing) {
      return (
        <Centered>
          {closing.failed ? (
            <>
              <Message kind="error" text={t('session.logoutFailed')} />
              <Button label={t('app.retry')} onPress={() => void closeLocal(closing.message)} />
            </>
          ) : <Txt tone="muted">{t('header.loggingOut')}</Txt>}
        </Centered>
      );
    }
    if (opening) return openedOnce ? <Centered><Txt tone="muted">{t('app.loading')}</Txt></Centered> : null;
    if (needServer || !server) {
      return <Login server={server} notice={notice} askServer
        onServer={() => { setNeedServer(false); void initialize(); }}
        onSession={(active, info) => startSession(active, info)} openingError={openingError} retry={initialize} />;
    }
    if (openingError) {
      return (
        <Centered>
          <Message kind="error" text={openingError} />
          <View style={ui.row}>
            <Button label={t('app.retry')} onPress={initialize} />
            <Button kind="secondary" label={t('server.change')} onPress={changeServer} />
          </View>
        </Centered>
      );
    }
    if (serverProblem === 'setup') {
      return (
        <Setup
          mailEnabled={server.mailEnabled}
          onSession={(active) => { setServerProblem(''); startSession(active, server); }}
          onChangeServer={changeServer}
        />
      );
    }
    if (serverProblem === 'old') {
      return (
        <Centered>
          <Heading level={1}>{t('app.oldServer.title')}</Heading>
          <Txt>{t('app.oldServer.text')}</Txt>
          <View style={ui.row}>
            <Button label={t('app.retry')} onPress={initialize} />
            <Button kind="secondary" label={t('server.change')} onPress={changeServer} />
          </View>
        </Centered>
      );
    }
    if (!session || !state) {
      return <Login server={server} notice={notice} onServer={() => void initialize()} onChangeServer={changeServer}
        onSession={(active) => startSession(active, server)} />;
    }
    if (session.user.mustChangePassword) {
      return <ForcedPassword api={api} onDone={() => void endSession(t('session.passwordSaved'))} />;
    }
    return (
      <AppContext.Provider value={state}>
        <View style={ui.flex}>
          <View style={[styles.header, { paddingTop: insets.top + 10, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <Txt weight="bold" size={22} style={{ letterSpacing: -1 }}>Kalende</Txt>
            <Txt tone="muted" weight="semibold" numberOfLines={1} style={[ui.grow, { marginLeft: 12 }]}>
              {overview?.household.name ?? t('app.defaultHousehold')}
            </Txt>
            <Pressable accessibilityRole="link" accessibilityLabel={t('header.helpLabel')}
              onPress={() => { void Linking.openURL(docUrl(locale())).catch(() => undefined); }}
              style={({ pressed }) => [styles.helpButton, {
                borderColor: colors.controlBorder, backgroundColor: pressed ? colors.tint : colors.surface,
              }]}>
              <HelpIcon color={colors.accent} />
            </Pressable>
          </View>
          {server.demo ? (
            <View style={[styles.demo, { backgroundColor: colors.alertBg, borderBottomColor: colors.alertBorder }]}>
              <Txt size={13} style={{ color: colors.alertText }}>
                <Txt weight="bold" size={13} style={{ color: colors.alertText }}>{t('demo.badge')} </Txt>{t('demo.banner')}
              </Txt>
            </View>
          ) : null}
          <View style={ui.flex}>
            {loadError ? (
              <View style={styles.loadError}>
                <Message kind="error" text={loadError} />
                <Button compact kind="secondary" label={t('app.retry')} onPress={() => loadOverview(session)} />
              </View>
            ) : null}
            <ErrorBoundary resetKey={section}>
            {section === 'accueil' && overview && onboarding ? (
              <Onboarding household={overview.household.name} displayName={session.user.displayName}
                onFinish={() => {
                  saveSkipped(session.user.id);
                  setOnboarding(false);
                  if (!readTourDone(session.user.id)) setTourOpen(true);
                  void loadOverview(session);
                }} />
            ) : section === 'accueil' ? <Home /> : null}
            {section === 'revenus' && overview ? <Incomes /> : null}
            {section === 'calendrier' && overview ? <CalendarScreen /> : null}
            {section === 'bilan' && overview ? <Annual /> : null}
            {section === 'parametres' ? <Settings /> : null}
            {section !== 'accueil' && section !== 'parametres' && !overview && !loadError ? <Centered><Txt tone="muted">{t('app.refreshing')}</Txt></Centered> : null}
            </ErrorBoundary>
          </View>
          <View accessibilityRole="tablist" accessibilityLabel={t('nav.label')}
            style={[styles.nav, { paddingBottom: insets.bottom + 4, backgroundColor: colors.surface, borderTopColor: colors.border }]}>
            {sections.map((id) => {
              const current = id === section;
              const color = current ? colors.accent : colors.muted;
              return (
                <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: current }} aria-selected={current}
                  onPress={() => setSection(id)} style={styles.navItem}>
                  <View style={[styles.navIcon, current && { backgroundColor: colors.tint }]}>
                    <NavIcon section={id} color={color} />
                  </View>
                  <Txt size={11.5} weight={current ? 'bold' : 'medium'} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}
                    style={{ color, lineHeight: 15, textAlign: 'center' }}>
                    {t(`nav.${id}`)}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
        <GuidedTour visible={tourOpen && !onboarding} onNavigate={setSection}
          onClose={() => { saveTourDone(session.user.id); setTourOpen(false); }} />
      </AppContext.Provider>
    );
  })();

  return (
    <View style={[ui.flex, { backgroundColor: colors.bg }]}>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      {screen}
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.centered, { paddingTop: insets.top + 24 }]}>{children}</View>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, gap: 8 },
  helpButton: { width: 40, height: 40, borderWidth: 1, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  demo: { paddingHorizontal: 16, paddingVertical: 6, borderBottomWidth: 1 },
  loadError: { padding: 16, gap: 8 },
  nav: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 5, paddingHorizontal: 4 },
  navItem: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 3, minHeight: 52 },
  navIcon: { paddingHorizontal: 14, paddingVertical: 3, borderRadius: 16 },
  centered: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
});
