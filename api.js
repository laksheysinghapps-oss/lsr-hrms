import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const mode = SUPABASE_URL ? 'live' : local ? 'demo' : 'unconfigured';

function live() {
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const ok = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
  const staffLogin = async body => {
    const { data, error } = await sb.functions.invoke('staff-login', { body });
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error ?? error.message);
    return data;
  };
  return {
    uid: async () => (await sb.auth.getSession()).data.session?.user.id,
    login: (email, password) => ok(sb.auth.signInWithPassword({ email, password })),
    logout: () => sb.auth.signOut({ scope: 'local' }),
    changePassword: password => ok(sb.auth.updateUser({ password })),
    rpc: (name, args) => ok(sb.rpc(name, args)),
    // The server returns at most 1,000 rows per request, so read long reports in pages.
    rpcAll: async (name, args) => {
      const out = [];
      for (;;) {
        const page = await ok(sb.rpc(name, args).range(out.length, out.length + 999));
        out.push(...page);
        if (page.length < 1000) return out;
      }
    },
    list: (table, order, desc = false) => ok(sb.from(table).select('*').order(order, { ascending: !desc })),
    insert: (table, row) => ok(sb.from(table).insert(row).select().single()),
    update: (table, key, val, row) => ok(sb.from(table).update(row).eq(key, val).select().single()),
    upsert: (table, row) => ok(sb.from(table).upsert(row)),
    remove: (table, key, val) => ok(sb.from(table).delete().eq(key, val)),
    upload: (bucket, path, blob) => ok(sb.storage.from(bucket).upload(path, blob, { contentType: blob.type })),
    fileUrl: async (bucket, path) => (await ok(sb.storage.from(bucket).createSignedUrl(path, 300))).signedUrl,
    fileUrls: async (bucket, paths) => Object.fromEntries((await ok(sb.storage.from(bucket).createSignedUrls(paths, 3600))).filter(f => f.signedUrl).map(f => [f.path, f.signedUrl])),
    removeFiles: (bucket, paths) => ok(sb.storage.from(bucket).remove(paths)),
    staffLogin: employee_id => staffLogin({ employee_id }),
    join: (join, password) => staffLogin({ join, password }),
  };
}

function demo() {
  const call = async (op, body = {}) => {
    const r = await fetch('/local/' + op, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-User': localStorage.demoUser ?? '' }, body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j.data;
  };
  const rpc = (name, args = {}) => call('rpc', { name, args });
  return {
    uid: async () => localStorage.demoUser,
    login: async (email, password) => { localStorage.demoUser = await call('login', { email, password }); },
    logout: async () => { delete localStorage.demoUser; },
    changePassword: password => call('password', { password }),
    rpc, rpcAll: rpc,
    list: (table, order, desc = false) => call('list', { table, order, desc }),
    insert: (table, row) => call('insert', { table, row }),
    update: (table, key, val, row) => call('update', { table, key, val, row }),
    upsert: (table, row) => call('upsert', { table, row }),
    remove: (table, key, val) => call('remove', { table, key, val }),
    upload: async (bucket, path, blob) => {
      const data = await new Promise(done => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(blob); });
      return call('upload', { bucket, path, data });
    },
    fileUrl: (bucket, path) => call('file', { bucket, path }),
    fileUrls: async (bucket, paths) => Object.fromEntries(await Promise.all(paths.map(async path => [path, await call('file', { bucket, path })]))),
    removeFiles: (bucket, paths) => call('removeFiles', { bucket, paths }),
    staffLogin: employee_id => call('staffLogin', { employee_id }),
    join: (token, password) => call('join', { token, password }),
  };
}

export const api = mode === 'live' ? live() : mode === 'demo' ? demo() : null;
