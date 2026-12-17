import { useEffect, useState, useRef, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import {
  Pill,
  Search,
  Store,
  Sun,
  Moon,
  ChevronDown,
  MapPin,
  ScanLine,
  PackageCheck,
  Bell,
  ArrowRight,
  SlidersHorizontal,
  ArrowUpDown,
  Clock3,
  ArrowUpRight,
  X,
  Check,
  RefreshCw,
  WifiOff,
  BellRing,
} from 'lucide-react';
import { api, med, norm, read, save, rupees, distance, mapUrl } from './src/helpers';
import { Dialog, Scan, AreaPicker, Login, Editor, Reserve, Branch, Badge } from './src/Dialogs';
import { ActivityBar, ActivityList, mergeStock } from './src/StockActivity';
import { Staff } from './src/Staff';
import { useArea, locationName, Nearby } from './src/Location';
import MedicineArt from './src/MedicineArt';

const routes = ['find', 'pickups', 'alerts', 'staff'];
const current = () => (routes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'find');
function App() {
  const [page, setPage] = useState(current),
    [state, setState] = useState(null),
    [online, setOnline] = useState(false),
    [failed, setFailed] = useState(false);
  const [theme, setTheme] = useState(() => read('mf-theme', 'light'));
  const [entry, type] = useState(''),
    [term, search] = useState(''),
    [sort, order] = useState('popular'),
    [filter, choose] = useState('all'),
    [limit, show] = useState(9);
  const {
    loc,
    select: setLoc,
    locate,
    status: locationStatus,
  } = useArea(state !== null && page === 'find', order);
  const [modal, open] = useState(null),
    [busy, setBusy] = useState(false),
    [msg, tell] = useState(''),
    [err, error] = useState('');
  const [watched, watchList] = useState(() => read('mf-watch', [])),
    [pushToken, setToken] = useState(() => read('mf-push', ''));
  const [time, tick] = useState(Date.now);
  const snapshot = useRef(null);
  const key = useRef(''),
    revision = useRef(0),
    timer = useRef(),
    prev = useRef({}),
    running = useRef(false);
  const items = state?.items || [],
    demo = state?.demo;
  function go(where) {
    location.hash = where;
    setPage(where);
    open(null);
    window.scrollTo(0, 0);
  }
  function say(t) {
    clearTimeout(timer.current);
    tell(t);
    timer.current = setTimeout(() => tell(''), 4200);
  }
  function close() {
    open(null);
    error('');
  }
  function dialog(type, data = {}) {
    error('');
    open({ type, ...data });
  }
  async function refresh(credential = key.current, incremental = false) {
    const rev = ++revision.current;
    try {
      const previous = snapshot.current;
      const url =
        incremental && previous?.cursor
          ? '/api/state?since=' + encodeURIComponent(previous.cursor)
          : '/api/state';
      const reply = await api(url, 'GET', null, credential);
      const data = mergeStock(previous, reply);
      if (rev === revision.current) {
        const ids = read('mf-watch', []);
        if (data.items.some((m) => ids.includes(m.id) && m.available && prev.current[m.id] === false))
          say('A medicine on your alert list is back in stock.');
        prev.current = Object.fromEntries(data.items.map((m) => [m.id, m.available]));
        snapshot.current = data;
        setState(data);
        setFailed(false);
      }
      return data;
    } catch (e) {
      if (credential === key.current && rev === revision.current) setFailed(true);
      throw e;
    }
  }
  useEffect(() => {
    const change = () => {
      setPage(current());
      close();
    };
    const sync = () => {
      watchList(read('mf-watch', []));
      setToken(read('mf-push', ''));
    };
    const update = () => refresh().catch(() => {});
    const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true });
    socket.on('connect', () => {
      setOnline(true);
      update();
    });
    socket.on('disconnect', () => setOnline(false));
    const onChange = () => refresh(key.current, true).catch(() => {});
    socket.on('inventory', onChange);
    socket.on('simulation', onChange);
    update();
    const interval = setInterval(
        () => (socket.connected && snapshot.current?.demo ? onChange() : update()),
        15000,
      ),
      t = setInterval(() => tick(Date.now()), 1000);
    window.addEventListener('hashchange', change);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', update);
    return () => {
      clearInterval(t);
      clearInterval(interval);
      socket.close();
      window.removeEventListener('hashchange', change);
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', update);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    save('mf-theme', theme);
  }, [theme]);
  useEffect(() => {
    show(9);
  }, [term, loc, filter, sort]);
  async function run(fn) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    error('');
    try {
      await fn();
    } catch (e) {
      error(e.message);
      refresh().catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function login(k) {
    const data = await api('/api/state', 'GET', null, k);
    if (!data.role) throw Error('Enter a staff key.');
    key.current = k;
    revision.current++;
    snapshot.current = data;
    setState(data);
    go('staff');
  }
  function logout() {
    key.current = '';
    snapshot.current = null;
    revision.current++;
    setState((s) => ({ ...s, role: null, queue: [] }));
    go('find');
    refresh().catch(() => {});
  }
  async function changeWatch(m) {
    const next = watched.includes(m.id) ? watched.filter((x) => x !== m.id) : [...watched, m.id];
    if (pushToken && state.push) await api('/api/watches', 'POST', { ids: next, token: pushToken });
    save('mf-watch', next);
    watchList(next);
    say(next.includes(m.id) ? 'Saved to Alerts' : 'Alert removed');
    if (modal) close();
  }
  async function togglePush() {
    if (
      !pushToken &&
      (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted')
    )
      throw Error('Allow browser notifications to enable push.');
    const notifications = await import('./src/notifications');
    const token = pushToken ? '' : await notifications.enable(state.push);
    await api('/api/watches', 'POST', { ids: watched, token });
    if (pushToken) await notifications.disable(state.push);
    setToken(token);
    save('mf-push', token);
    say(token ? 'Push alerts on' : 'Push alerts off');
  }
  function setSearch(v) {
    type(v);
    search(v.trim());
    choose('all');
    close();
  }
  const { rows, groups } = useMemo(() => {
    const rows = items.map((m) => ({ ...m, km: distance(loc.gps, m, demo) }));
    const map = new Map();
    const query = norm(term);
    // When someone types an exact catalogue name, exclude different names
    // containing that substring. Partial searches still match across branches.
    const exact = query && rows.some((row) => norm(row.medicineName) === query);
    for (const m of rows) {
      if (loc.area && m.pharmacyLocation !== loc.area) continue;
      const name = med(m);
      if (
        exact
          ? norm(m.medicineName) !== query
          : !norm(name + ' ' + m.pharmacyName + ' ' + m.pharmacyLocation).includes(query)
      )
        continue;
      if (!map.has(name)) map.set(name, { name, branches: [] });
      map.get(name).branches.push(m);
    }
    const price = (m) => m.price ?? Infinity;
    const byPrice = (a, b) => price(a) - price(b);
    const byDist = (a, b) => (a.km ?? Infinity) - (b.km ?? Infinity);
    let groups = [...map.values()]
      .map((g) => {
        g.branches.sort(
          (a, b) =>
            Number(b.available) - Number(a.available) ||
            (sort === 'distance' ? byDist(a, b) : 0) ||
            byPrice(a, b),
        );
        g.first = g.branches[0];
        g.count = g.branches.filter((m) => m.available).length;
        return g;
      })
      .filter(
        (g) =>
          filter === 'all' || (filter === 'in' ? g.count > 0 : g.branches.some((m) => !m.available)),
      );
    if (sort === 'price')
      groups.sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || byPrice(a.first, b.first));
    if (sort === 'distance')
      groups.sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || byDist(a.first, b.first));
    if (sort === 'recent')
      groups.sort(
        (a, b) =>
          Math.max(...b.branches.map((m) => m.updatedAt || 0)) -
          Math.max(...a.branches.map((m) => m.updatedAt || 0)),
      );
    if (sort === 'name') groups.sort((a, b) => a.name.localeCompare(b.name));
    return { rows, groups };
  }, [items, loc, demo, filter, term, sort]);
  const listingCount = groups.reduce((n, g) => n + g.branches.length, 0);
  const active = state?.pickups.filter((h) => h.state === 'held') || [];
  const follows = rows.filter((m) => watched.includes(m.id));
  const alerts = follows.filter((m) => m.available).length;
  function reserve(m) {
    dialog('reserve', { m });
  }
  function compare(name) {
    dialog('compare', { name });
  }
  function pickup(h, type) {
    dialog(type, { h });
  }
  async function transition(code) {
    const { h, type } = modal;
    await api(
      '/api/items/' + h.itemId + '/pickups/' + h.id,
      'POST',
      { action: type, code },
      key.current,
    );
    close();
    say(type === 'collect' ? 'Pickup collected' : 'Reservation cancelled');
    await refresh();
  }
  const group = groups.find((g) => g.name === modal?.name);
  const branch = (m) => (
    <Branch
      key={m.id}
      m={m}
      demo={demo}
      reserve={reserve}
      watch={(m) => run(() => changeWatch(m))}
      watched={watched.includes(m.id)}
    />
  );
  if (!state)
    return (
      <div className="loading">
        <img src="/mark.svg" width="48" alt="" />
        {failed ? (
          <>
            <h2>Could not load stock</h2>
            <button className="primary" onClick={() => refresh().catch(() => {})}>
              <RefreshCw />
              Retry
            </button>
          </>
        ) : (
          <b>Loading pharmacies…</b>
        )}
      </div>
    );
  const role = state.role;
  const names = [...new Set(items.map((m) => m.medicineName))];
  const examples = ['Paracetamol', 'Metformin', 'Amlodipine'].filter((n) => names.includes(n));
  const candidates = groups
    .slice(0, 9)
    .flatMap((g) => g.branches)
    .filter((m) => !m.expired)
    .slice(0, 40)
    .map((m) => m.id);
  function toggleDemo(enabled) {
    run(async () => {
      await api('/api/demo/run', 'POST', { enabled, ids: candidates });
      await refresh(key.current, true);
    });
  }
  const nav = [
    ['find', 'Find medicine', Pill, 0],
    ['pickups', 'My pickups', PackageCheck, active.length],
    ['alerts', 'Alerts', Bell, alerts],
  ];
  return (
    <>
      <header>
        <div className="wrap top">
          <button
            className="brand"
            onClick={() => {
              setSearch('');
              go('find');
            }}
          >
            <img src="/mark.svg" alt="" />
            Medi<span>Find</span>
          </button>
          <nav>
            {nav.map(([id, label, Icon, n]) => (
              <button key={id} className={page === id ? 'active' : ''} onClick={() => go(id)}>
                <Icon />
                {label}
                {n > 0 && <em>{n}</em>}
              </button>
            ))}
          </nav>
          <div className="actions">
            <button
              className="icon"
              aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
            <button className="outline portal" onClick={() => (role ? go('staff') : dialog('login'))}>
              <Store />
              {role ? 'Dashboard' : 'Staff portal'}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {failed && (
          <div className="notice">
            <WifiOff />
            Stock may be outdated. Reconnecting…
          </div>
        )}
        {page === 'find' && (
          <>
            <section className="hero">
              <img className="neighbourhood" alt="" src="/neighbourhood.svg" />
              <div className="hero-content">
                <button className="location" onClick={() => dialog('area')}>
                  <MapPin />
                  <span>{locationName(loc, locationStatus, demo)}</span>
                  <ChevronDown />
                </button>
                <h1>
                  Find medicine <span>near you.</span>
                </h1>
                <p>Compare pharmacy prices, check stock and reserve for pickup.</p>
                <form
                  className="searchbar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setSearch(entry);
                    document.getElementById('results').scrollIntoView({ block: 'start' });
                  }}
                >
                  <Search />
                  <input
                    id="searchInput"
                    value={entry}
                    placeholder="Search for a medicine or pharmacy"
                    aria-label="Search for a medicine or pharmacy"
                    onChange={(e) => {
                      type(e.target.value);
                      search(e.target.value.trim());
                    }}
                  />
                  {entry && (
                    <button type="button" onClick={() => setSearch('')} aria-label="Clear search">
                      <X />
                    </button>
                  )}
                  <button className="search-btn">Search</button>
                </form>
                <div className="hero-bottom">
                  <button onClick={() => dialog('scan')} className="scan">
                    <ScanLine />
                    Scan prescription
                  </button>
                  {(examples.length ? examples : names.slice(0, 3)).map((n) => (
                    <button className="example" key={n} onClick={() => setSearch(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </section>
            <Nearby
              loc={loc}
              status={locationStatus}
              locate={locate}
              chooseArea={() => dialog('area')}
              term={term}
            />
            <section id="results">
              <div className="section-heading">
                <div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2>{term ? 'Search results' : 'Browse medicines'}</h2>
                    <span className={'live ' + (!online || failed ? 'offline' : '')}>
                      <i />
                      {failed ? 'Offline' : online ? 'Live updates' : 'Refreshing'}
                    </span>
                  </div>
                  <p className="sub">
                    {groups.length} {groups.length === 1 ? 'medicine' : 'medicines'}
                    {loc.area ? ' in ' + loc.area : ''}
                    {' · '}
                    {listingCount.toLocaleString('en-IN')} {listingCount === 1 ? 'listing' : 'listings'}
                    {demo ? ' · Sample stock only' : ''}
                  </p>
                </div>
                <div className="controls">
                  <label>
                    <SlidersHorizontal />
                    <select
                      aria-label="Stock filter"
                      value={filter}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="all">All stock</option>
                      <option value="in">In stock</option>
                      <option value="out">Has stockouts</option>
                    </select>
                    <ChevronDown />
                  </label>
                  <label>
                    <ArrowUpDown />
                    <select
                      aria-label="Sort results"
                      value={sort}
                      onChange={(e) => {
                        if (e.target.value === 'distance' && !loc.gps) dialog('area');
                        else order(e.target.value);
                      }}
                    >
                      <option value="popular">Featured</option>
                      <option value="price">Lowest price</option>
                      <option value="name">Name A–Z</option>
                      <option value="recent">Recently updated</option>
                      {(demo || items.some((m) => m.latitude != null)) && (
                        <option value="distance">Nearest</option>
                      )}
                    </select>
                    <ChevronDown />
                  </label>
                </div>
              </div>
              <ActivityBar
                data={state}
                history={() => dialog('history')}
                toggle={toggleDemo}
                time={time}
                busy={busy}
                canRun={!!candidates.length}
              />
              {groups.length === 0 ? (
                <div className="empty">
                  <Search />
                  <h3>No medicines found</h3>
                  <p>Try a different name or expand your area.</p>
                  <button
                    className="soft"
                    onClick={() => {
                      setSearch('');
                      setLoc({});
                      order('popular');
                    }}
                  >
                    Clear search and filters
                  </button>
                </div>
              ) : (
                <div className="cards">
                  {groups.slice(0, limit).map(({ name, branches, first: m, count }) => (
                    <article className="card" key={name}>
                      <div className="card-title">
                        <MedicineArt index={names.indexOf(m.medicineName)} />
                        <div className="min-w-0">
                          <h3>{name}</h3>
                          <span>
                            {count} of {branches.length} {branches.length === 1 ? 'listing' : 'listings'}{' '}
                            in stock
                          </span>
                        </div>
                      </div>
                      <div className="card-store">
                        <div>
                          <b>{m.pharmacyName}</b>
                          <p>
                            <MapPin />
                            {m.pharmacyLocation}
                            {m.km != null ? ' · ~' + m.km.toFixed(1) + ' km' : ''}
                          </p>
                        </div>
                        <div className="card-qty">
                          <Badge m={m} />
                          {m.available && (
                            <small>
                              {m.quantity} {m.quantity === 1 ? 'pack' : 'packs'}
                            </small>
                          )}
                        </div>
                      </div>
                      <div className="card-footer">
                        <div>
                          {count > 0 && <small>{sort === 'distance' ? 'Nearest' : 'From'}</small>}{' '}
                          <strong>{rupees(m.price)}</strong>
                        </div>
                        <button onClick={() => compare(name)} aria-label={'Compare ' + name}>
                          {branches.length > 1 ? 'Compare' : 'View details'}
                          <ArrowRight />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {groups.length > limit && (
                <button className="outline more" onClick={() => show(limit + 24)}>
                  Show more medicines <ChevronDown />
                </button>
              )}
            </section>
          </>
        )}
        {page === 'pickups' && (
          <section className="page">
            <h1>My pickups</h1>
            <p className="sub">Reservations on this browser{demo ? ' · Demo only' : ''}</p>
            <div className="cards mt-6">
              {state.pickups
                .slice()
                .sort((a, b) => b.createdAt - a.createdAt)
                .map((h) => {
                  const m = rows.find((m) => m.id === h.itemId),
                    held = h.state === 'held',
                    s = Math.max(0, Math.ceil((h.until - time) / 1000));
                  return (
                    <article key={h.id} className="card pickup">
                      <div className="flex justify-between gap-2">
                        <h3>
                          {med(m)} × {h.units}
                        </h3>
                        <span className="badge">{held ? 'Reserved' : h.state}</span>
                      </div>
                      <p className="mt-3">{m.pharmacyName}</p>
                      <a className="inline-link" href={mapUrl(m, demo)} target="_blank" rel="noreferrer">
                        <MapPin />
                        {m.pharmacyLocation}
                        <ArrowUpRight />
                      </a>
                      {held && (
                        <>
                          <div className="summary">
                            <small>Pickup code</small>
                            <strong>{h.code}</strong>
                            <span className="flex items-center gap-1">
                              <Clock3 />
                              {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')} left
                            </span>
                          </div>
                          <button className="outline wide" onClick={() => pickup(h, 'cancel')}>
                            Cancel reservation
                          </button>
                        </>
                      )}
                      <p className="hint mt-3">
                        {rupees(h.price == null ? null : h.price * h.units)} ·{' '}
                        {new Date(h.createdAt).toLocaleString('en-IN')}
                      </p>
                    </article>
                  );
                })}
            </div>
            {!state.pickups.length && (
              <div className="empty">
                <PackageCheck />
                <h3>No pickups yet</h3>
                <p>Compare pharmacies to reserve an available pack.</p>
                <button onClick={() => go('find')} className="primary">
                  Find medicine
                </button>
              </div>
            )}
          </section>
        )}
        {page === 'alerts' && (
          <section className="page">
            <div className="section-heading">
              <div>
                <h1>Stock alerts</h1>
                <p className="sub">
                  Follow sold-out listings here.{' '}
                  {pushToken && state.push
                    ? 'Browser push is on.'
                    : 'Keep this tab open for live updates.'}
                </p>
              </div>
              {state.push && (
                <button className="outline" onClick={() => run(togglePush)}>
                  <BellRing />
                  {pushToken ? 'Disable' : 'Enable'} push alerts
                </button>
              )}
            </div>
            {!follows.length ? (
              <div className="empty">
                <Bell />
                <h3>No alerts yet</h3>
                <p>Choose “Notify when available” on an out-of-stock listing.</p>
                <button
                  className="primary"
                  onClick={() => {
                    setSearch('');
                    setLoc({});
                    choose('out');
                    go('find');
                  }}
                >
                  Find sold-out listings
                </button>
              </div>
            ) : (
              <div className="cards mt-6">
                {follows.map((m) => (
                  <div className="card" key={m.id}>
                    <div className="flex items-center justify-between mb-4">
                      <h3>{med(m)}</h3>
                      <button
                        className="icon"
                        aria-label="Remove alert"
                        onClick={() => run(() => changeWatch(m))}
                      >
                        <X />
                      </button>
                    </div>
                    {branch(m)}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {page === 'staff' &&
          (role ? (
            <Staff
              state={state}
              logout={logout}
              edit={(m) => dialog('edit', { m })}
              collect={(h) => pickup(h, 'collect')}
              cancel={(h) => pickup(h, 'cancel')}
            />
          ) : (
            <div className="empty">
              <Store />
              <h2>Staff portal</h2>
              <button className="primary" onClick={() => dialog('login')}>
                Sign in
              </button>
            </div>
          ))}
        <footer>
          {demo
            ? 'Medicine prices, stock and reservations are simulated. Contact the store to confirm availability.'
            : 'Confirm medicine details with the pharmacy before collection.'}
        </footer>
      </main>
      {modal && (
        <Dialog
          key={modal.type}
          close={close}
          back={modal.type === 'reserve' && page === 'find' ? () => compare(med(modal.m)) : null}
          title={
            {
              history: 'Stock history',
              compare: modal.name,
              reserve: 'Reserve for pickup',
              area: 'Choose your area',
              scan: 'Scan a prescription',
              login: 'Staff portal',
              edit: modal.m ? 'Edit stock' : 'Add listing',
              cancel: 'Cancel this reservation?',
              collect: 'Confirm pickup',
            }[modal.type]
          }
        >
          {modal.type === 'history' && (
            <ActivityList
              data={state}
              find={(name) => {
                setLoc({});
                setSearch(name);
              }}
            />
          )}
          {modal.type === 'area' && (
            <AreaPicker
              items={items}
              demo={demo}
              locate={() => {
                close();
                locate();
              }}
              active={!!(loc.gps || loc.area)}
              select={(v) => {
                setLoc(v);
                close();
              }}
            />
          )}
          {modal.type === 'scan' && <Scan items={items} select={setSearch} />}
          {modal.type === 'login' && (
            <Login demo={demo} busy={busy} login={(k) => run(() => login(k))} />
          )}
          {modal.type === 'compare' && (
            <>
              <p className="hint mb-4">
                {sort === 'distance' ? 'Nearest available first' : 'Lowest available price first'} ·{' '}
                {demo ? 'Demo prices per pack. Map links open approximate areas.' : 'Prices per pack'}
              </p>
              {group ? group.branches.map(branch) : <p>Listing changed. Please search again.</p>}
            </>
          )}
          {modal.type === 'reserve' && (
            <Reserve
              m={items.find((row) => row.id === modal.m.id) || modal.m}
              demo={demo}
              holdMinutes={state.holdMinutes}
              busy={busy}
              send={(units) =>
                run(async () => {
                  await api('/api/items/' + modal.m.id + '/reserve', 'POST', {
                    units,
                    version: (items.find((row) => row.id === modal.m.id) || modal.m).version,
                  });
                  go('pickups');
                  say('Pickup reserved');
                  await refresh();
                })
              }
            />
          )}
          {modal.type === 'edit' && (
            <Editor
              m={modal.m}
              role={role}
              demo={demo}
              busy={busy}
              save={(body) =>
                run(async () => {
                  await api(
                    '/api/items' + (modal.m ? '/' + modal.m.id : ''),
                    modal.m ? 'PATCH' : 'POST',
                    body,
                    key.current,
                  );
                  close();
                  say('Inventory saved');
                  await refresh();
                })
              }
            />
          )}
          {modal.type === 'cancel' && (
            <>
              <p className="hint mb-5">This releases the reserved packs back to the pharmacy.</p>
              <button className="primary wide" disabled={busy} onClick={() => run(() => transition())}>
                Confirm cancellation
              </button>
            </>
          )}
          {modal.type === 'collect' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const value = e.target.code.value;
                run(() => transition(value));
              }}
            >
              <label>
                Enter the customer's pickup code
                <input className="field mt-3 mb-4" name="code" required maxLength={8} />
              </label>
              <button className="primary wide" disabled={busy}>
                Mark collected
              </button>
            </form>
          )}
          {err && (
            <p className="notice" role="alert">
              {err}
            </p>
          )}
        </Dialog>
      )}
      {(msg || err) && !modal && (
        <button
          role="status"
          className="toast"
          onClick={() => {
            tell('');
            error('');
          }}
        >
          {err ? <X /> : <Check />}
          {err || msg}
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);
