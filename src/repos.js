// The owner's own repositories on GitHub, private ones included. They are read
// with GitHub's command line tool `gh` and whoever is signed in there: LocalDeck
// asks for no token, sees none and keeps none. The list stays in memory, and
// goes only to signed-in pages and to the owner's linked computers; what is
// private never reaches the portfolio or an export (repofolio.js).
import { run } from './util/exec.js';

const Q = 'query($c:String){viewer{login repositories(first:100,after:$c,ownerAffiliations:OWNER,orderBy:{field:PUSHED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{nameWithOwner name isPrivate isFork isArchived description pushedAt primaryLanguage{name}}}}}';
const KEEP = 10 * 60000; const AGAIN = 15000;

export async function ownRepos({ exec = run } = {}) {
  const repos = []; let login = ''; let after = '';
  for (let i = 0; i < 10; i++) {
    const r = await exec('gh', ['api', 'graphql', '-f', `query=${Q}`, ...(after ? ['-f', `c=${after}`] : [])], { timeout: 15000 }); let v = null; try { v = JSON.parse(r.stdout).data.viewer; } catch { /* below */ }
    if (!v) { if (repos.length) break; return { ok: false, code: r.code === 'ENOENT' ? 'no-gh' : /auth login|not logged|authentication|401/i.test(`${r.stderr} ${r.stdout}`) ? 'signed-out' : 'offline' }; }
    login = v.login; for (const x of v.repositories.nodes) if (x) repos.push({ fullName: x.nameWithOwner, name: x.name, private: Boolean(x.isPrivate), fork: Boolean(x.isFork), archived: Boolean(x.isArchived), about: String(x.description || '').slice(0, 300), pushedAt: x.pushedAt || null, lang: x.primaryLanguage?.name || '' });
    if (!v.repositories.pageInfo.hasNextPage) break; after = v.repositories.pageInfo.endCursor;
  }
  return { ok: true, login, repos };
}

export class Repos {
  constructor({ read = () => ownRepos(), linked = () => [], call = null, now = () => Date.now() } = {}) { Object.assign(this, { read, linked, call, now, at: 0, last: null, going: null }); }
  // what this computer's own sign-in shows
  own(force = false) {
    if (this.going) return this.going; const age = this.now() - this.at; if (this.last && age < (force ? AGAIN : this.last.ok ? KEEP : 60000)) return Promise.resolve(this.last);
    this.going = Promise.resolve(this.read()).catch(() => ({ ok: false, code: 'offline' })).then((r) => { this.at = this.now(); this.last = r.ok || !this.last?.ok || r.code !== 'offline' ? { ...r, at: this.at } : this.last; return this.last; }).finally(() => { this.going = null; }); return this.going;
  }
  // One sign-in is enough for linked computers: the first that has the list lends it.
  async list({ force = false, alone = false } = {}) {
    const r = await this.own(force); if (r.ok || alone || !this.call) return r;
    for (const p of this.linked()) { const x = await Promise.resolve(this.call(p, `/api/repos?own=1${force ? '&fresh=1' : ''}`)).catch(() => null); if (x?.data?.ok && Array.isArray(x.data.repos)) return { ok: true, login: String(x.data.login || ''), at: Number(x.data.at) || this.now(), from: p.name, repos: x.data.repos.map((y) => ({ fullName: String(y.fullName), name: String(y.name), private: Boolean(y.private), fork: Boolean(y.fork), archived: Boolean(y.archived), about: String(y.about || ''), pushedAt: y.pushedAt || null, lang: String(y.lang || '') })) }; }
    return r;
  }
}
