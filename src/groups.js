// Group chats: crews friends make and invite each other into with a link, open groups anyone nearby can find
// and join, crews meeting other crews (a shared "mixer" chat for 24 hours), and "keep in touch" after a 1-on-1.
// Mixed into HubCore (see the bottom of hub.js); `this` is the hub.
//
// Page -> server
//   glist · gdisc {at}                     my groups · open groups near me
//   gnew {name, emoji, open, at}           start a group
//   gpeek {code} · gjoin {code} | {id}     look at an invite · join by invite code, or an open group by id
//   gopen {id} · gsay {id, x} · gtype {id} open a group's chat · say something · typing
//   gleave {id} · greport {id, mid}        leave · report a member
//   gedit {id, name, emoji, open, at} · gkick {id, mid} · greset {id} · gdel {id}   creator only
//   gmeet {id, mode} · gunmeet {id}        look for another crew to meet (any member)
//   keep                                   in a 1-on-1: both tap it and you become friends (a 2-person group)
// Server -> page
//   groups {list} · gupd {group} · gbye {id, why} · ghist {id, group, members, msgs} · gmsg {id, m} · gtype {id, n}
//   gnew_ok {id} · gjoin_ok {id} · gpeek {code, group} · gdisc {list} · gmatch {id, name} · pkeep {n} · kept {id, n}
import { checkText } from '../public/moderation.js';
import { miles, nearest } from '../public/places.js';

const M = 6e4, H = 36e5, D = 864e5;
export const GROUP_LIMITS = {
  name: 40, text: 240, members: 50, mixMembers: 100, perDevice: 40, ownedOpen: 3, createPerHour: 3,
  hist: 300, histAge: 7 * D, idleAge: 30 * D, mixAge: 24 * H, sendHist: 120, queueAge: 2 * H, nearMiles: 100,
};
export const EMOJIS = ['💧', '🌊', '🔥', '🎉', '🎵', '🎨', '⚽', '🏀', '🎮', '🍕', '🌮', '🍻', '☕', '📚', '🌲', '🏄', '🛹', '🎤', '🎬', '💃', '🧘', '🚴', '🐾', '✨', '🌙', '🌵'];
export const GROUP_OPS = new Set(['glist', 'gdisc', 'gnew', 'gpeek', 'gjoin', 'gopen', 'gsay', 'gtype', 'gleave', 'greport', 'gedit', 'gkick', 'greset', 'gdel', 'gmeet', 'gunmeet']);

const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const okAt = (a) => Array.isArray(a) && a.length === 2 && a.every((x) => typeof x === 'number' && isFinite(x)) && Math.abs(a[0]) <= 85 && Math.abs(a[1]) <= 180;
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const mid = () => Math.random().toString(36).slice(2, 10);
function inviteCode() {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, (x) => a[x % a.length]).join('');
}

export const groupMethods = {
  gInit() { this.groups = new Map(); this.gmsgs = new Map(); this.byCode = new Map(); this.devGroups = new Map(); this.gqueue = []; this.gTickAt = 0; },
  gLoad(now) {
    for (const g of this.store.groups()) this.gIndex(g);
    for (const m of this.store.gmsgs(now - GROUP_LIMITS.histAge)) {
      if (!this.groups.has(m.gid)) continue;
      (this.gmsgs.get(m.gid) || this.gmsgs.set(m.gid, []).get(m.gid)).push(m);
    }
    for (const l of this.gmsgs.values()) { l.sort((a, b) => a.ts - b.ts); if (l.length > GROUP_LIMITS.hist) l.splice(0, l.length - GROUP_LIMITS.hist); }
  },
  gIndex(g) {
    this.groups.set(g.id, g);
    if (g.code) this.byCode.set(g.code, g.id);
    for (const m of g.members) this.devAdd(m.dev, g.id);
  },
  devAdd(dev, gid) { (this.devGroups.get(dev) || this.devGroups.set(dev, new Set()).get(dev)).add(gid); },
  devDel(dev, gid) { const s = this.devGroups.get(dev); if (s) { s.delete(gid); if (!s.size) this.devGroups.delete(dev); } },
  gcode() { let c; do c = inviteCode(); while (this.byCode.has(c)); return c; },
  onlineDevs() { const s = new Set(); for (const c of this.clients.values()) if (c.ok && c.dev) s.add(c.dev); return s; },
  toDev(dev, o) { for (const c of this.clients.values()) if (c.ok && c.dev === dev) this.send(c, o); },
  toGroup(g, o, exceptDev) {
    const devs = new Set(g.members.map((m) => m.dev)), raw = JSON.stringify(o);
    for (const c of this.clients.values()) {
      if (!c.ok || !devs.has(c.dev) || c.dev === exceptDev) continue;
      try { c.sock.sendRaw ? c.sock.sendRaw(raw) : c.sock.send(o); } catch { /* gone */ }
    }
  },
  gmember(g, dev) { return dev ? g.members.find((m) => m.dev === dev) : null; },
  gsum(g, dev, online = this.onlineDevs()) {
    const l = this.gmsgs.get(g.id) || [], last = l[l.length - 1];
    return { id: g.id, kind: g.kind, name: g.name, emoji: g.emoji, open: !!g.open, place: g.place || '', n: g.members.length,
      online: g.members.filter((m) => online.has(m.dev)).length, owner: !!dev && g.owner === dev, code: g.code || null,
      last: last ? { n: last.sys ? '' : last.n, x: last.x, ts: last.ts } : null, exp: g.exp || null, created: g.created,
      looking: this.gqueue.some((q) => q.gid === g.id) };
  },
  gpreview(g, dev, online = this.onlineDevs()) {
    return { id: g.open ? g.id : null, name: g.name, emoji: g.emoji, open: !!g.open, place: g.place || '', n: g.members.length,
      online: g.members.filter((m) => online.has(m.dev)).length, member: !!this.gmember(g, dev), full: g.members.length >= GROUP_LIMITS.members };
  },
  gmembers(g, dev) {
    const online = this.onlineDevs();
    return g.members.map((m) => ({ mid: m.mid, n: m.n, online: online.has(m.dev), owner: m.dev === g.owner, me: m.dev === dev }));
  },
  myGroups(dev) {
    const online = this.onlineDevs(), when = (s) => (s.last && s.last.ts) || s.created;
    return [...(this.devGroups.get(dev) || [])].map((id) => this.groups.get(id)).filter(Boolean).map((g) => this.gsum(g, dev, online)).sort((a, b) => when(b) - when(a));
  },
  sendGroups(dev) { const list = this.myGroups(dev); this.toDev(dev, { t: 'groups', list }); },
  gupdate(g) { const online = this.onlineDevs(); for (const m of g.members) if (online.has(m.dev)) this.toDev(m.dev, { t: 'gupd', group: this.gsum(g, m.dev, online) }); },
  gpost(g, m0) {
    const now = this.now(), m = { id: rid(), gid: g.id, ts: now, ...m0 };
    const l = this.gmsgs.get(g.id) || this.gmsgs.set(g.id, []).get(g.id);
    l.push(m);
    if (l.length > GROUP_LIMITS.hist) l.shift();
    this.store.putGmsg(m);
    g.last = now;
    this.store.putGroup(g);
    this.toGroup(g, { t: 'gmsg', id: g.id, m });
    return m;
  },
  gsys(g, x) { return this.gpost(g, { sys: true, mid: '', n: '', x }); },
  gdelete(g, why) {
    const devs = g.members.map((m) => m.dev);
    this.groups.delete(g.id);
    if (g.code) this.byCode.delete(g.code);
    this.gmsgs.delete(g.id);
    for (const d of devs) this.devDel(d, g.id);
    this.store.delGroup(g.id);
    this.gqueue = this.gqueue.filter((q) => q.gid !== g.id);
    for (const d of devs) this.toDev(d, { t: 'gbye', id: g.id, why });
  },
  gremove(g, dev, why) {
    const m = this.gmember(g, dev);
    if (!m) return;
    g.members = g.members.filter((x) => x.dev !== dev);
    this.devDel(dev, g.id);
    this.toDev(dev, { t: 'gbye', id: g.id, why });
    if (!g.members.length) return this.gdelete(g, 'empty');
    if (g.owner === dev) g.owner = g.kind === 'mix' ? null : g.members[0].dev; // the longest-standing member takes over
    this.store.putGroup(g);
    this.gsys(g, why === 'removed' ? `${m.n} was removed` : `${m.n} left`);
    this.gupdate(g);
  },
  gplace(g, at) {
    const p = nearest(at[0], at[1], 150);
    g.at = at; g.place = p ? p.n : 'Somewhere'; g.cc = p ? p.cc : '';
  },
  ownedOpen(dev) { let n = 0; for (const id of this.devGroups.get(dev) || []) { const g = this.groups.get(id); if (g && g.open && g.owner === dev) n++; } return n; },

  groupMsg(c, d, now) {
    const G = GROUP_LIMITS, err = (x) => this.send(c, { t: 'err', x });
    if (!c.dev) return err('Reload the page to use groups.');
    const g = d.id ? this.groups.get(str(d.id, 30)) : null, me = g && this.gmember(g, c.dev);
    const need = (owner) => {
      if (!g || !me) { err("You're not in that group anymore."); return false; }
      if (owner && g.owner !== c.dev) { err('Only the group’s creator can do that.'); return false; }
      return true;
    };
    switch (d.t) {
      case 'glist': return this.send(c, { t: 'groups', list: this.myGroups(c.dev) });
      case 'gdisc': {
        const from = okAt(d.at) ? d.at : c.at, online = this.onlineDevs();
        const list = [...this.groups.values()].filter((x) => x.open).map((x) => ({ ...this.gpreview(x, c.dev, online),
          dist: from && x.at ? Math.round(miles(from[0], from[1], x.at[0], x.at[1])) : null, at: x.at }))
          .sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9) || b.n - a.n).slice(0, 60);
        return this.send(c, { t: 'gdisc', list });
      }
      case 'gnew': {
        const name = str(d.name, G.name);
        if (name.length < 2) return err('Give your group a name.');
        const why = checkText(name);
        if (why) return err(why);
        c.gnewT = (c.gnewT || []).filter((t) => now - t < H);
        if (c.gnewT.length >= G.createPerHour) return err('You can start 3 groups an hour.');
        if ((this.devGroups.get(c.dev) || new Set()).size >= G.perDevice) return err('You’re in 40 groups. Leave one first.');
        const g2 = { id: 'g' + rid(), code: this.gcode(), kind: 'crew', name, emoji: EMOJIS.includes(d.emoji) ? d.emoji : '💧', open: false, at: null,
          place: '', cc: '', owner: c.dev, members: [{ dev: c.dev, mid: mid(), n: c.n, t: now }], kicked: [], met: [], created: now, last: now, exp: null };
        if (d.open) {
          const at = this.placeAt(c, d.at);
          if (!at) return err('Tap the globe to pick where your group meets.');
          if (this.ownedOpen(c.dev) >= G.ownedOpen) return err('You can run 3 open groups at a time.');
          g2.open = true;
          this.gplace(g2, at);
        }
        c.gnewT.push(now);
        this.gIndex(g2);
        this.store.putGroup(g2);
        this.gsys(g2, g2.open ? `${c.n} started ${name}. Anyone near ${g2.place} can find and join it, and you can invite friends with the link.`
          : `${c.n} started ${name}. Share the invite link to bring your friends in.`);
        this.send(c, { t: 'gnew_ok', id: g2.id });
        return this.sendGroups(c.dev);
      }
      case 'gpeek': {
        const g2 = this.groups.get(this.byCode.get(str(d.code, 20)));
        if (!g2) return err('That invite link doesn’t work anymore. Ask for a new one.');
        return this.send(c, { t: 'gpeek', code: str(d.code, 20), group: this.gpreview(g2, c.dev) });
      }
      case 'gjoin': {
        let g2 = null;
        if (d.code) g2 = this.groups.get(this.byCode.get(str(d.code, 20)));
        else if (d.id) { const x = this.groups.get(str(d.id, 30)); if (x && x.open) g2 = x; }
        if (!g2) return err('That group is gone, or its invite link was reset.');
        if (this.gmember(g2, c.dev)) { this.sendGroups(c.dev); return this.send(c, { t: 'gjoin_ok', id: g2.id }); }
        if ((g2.kicked || []).includes(c.dev)) return err('You were removed from this group.');
        if (g2.members.length >= (g2.kind === 'mix' ? G.mixMembers : G.members)) return err('This group is full.');
        if ((this.devGroups.get(c.dev) || new Set()).size >= G.perDevice) return err('You’re in 40 groups. Leave one first.');
        g2.members.push({ dev: c.dev, mid: mid(), n: c.n, t: now });
        this.devAdd(c.dev, g2.id);
        this.store.putGroup(g2);
        this.gsys(g2, `${c.n} joined 👋`);
        this.send(c, { t: 'gjoin_ok', id: g2.id });
        this.sendGroups(c.dev);
        return this.gupdate(g2);
      }
      case 'gopen':
        if (!need()) return;
        return this.send(c, { t: 'ghist', id: g.id, group: this.gsum(g, c.dev), members: this.gmembers(g, c.dev), msgs: (this.gmsgs.get(g.id) || []).slice(-G.sendHist) });
      case 'gsay': {
        if (!need()) return;
        const x = str(d.x, G.text);
        if (!x) return;
        const why = this.sayLimit(c, x, now);
        if (why) return err(why);
        if (me.n !== c.n) me.n = c.n;
        return this.gpost(g, { mid: me.mid, n: c.n, x });
      }
      case 'gtype':
        if (!need() || now - (c.gtypeT || 0) < 1500) return;
        c.gtypeT = now;
        return this.toGroup(g, { t: 'gtype', id: g.id, n: c.n }, c.dev);
      case 'gleave': if (!need()) return; return this.gremove(g, c.dev, 'left');
      case 'greport': {
        if (!need()) return;
        const t = g.members.find((m) => m.mid === str(d.mid, 12));
        if (!t || t.dev === c.dev) return;
        const key = g.id + ':' + t.mid;
        if (c.reported.has(key)) return err('You already reported them.');
        c.reported.add(key);
        const on = [...this.clients.values()].find((o) => o.ok && o.dev === t.dev);
        this.countReport(c, { dev: t.dev, ip: on ? on.ip : '', n: t.n }, now, 'group ' + g.name);
        return this.send(c, { t: 'ok', x: 'Reported. Thanks for keeping it chill.' });
      }
      case 'gedit': {
        if (!need(true)) return;
        const changes = [];
        if (typeof d.name === 'string') {
          const n = str(d.name, G.name);
          if (n.length < 2) return err('Give your group a name.');
          const why = checkText(n);
          if (why) return err(why);
          if (n !== g.name) { g.name = n; changes.push('renamed the group to ' + n); }
        }
        if (typeof d.emoji === 'string' && EMOJIS.includes(d.emoji) && d.emoji !== g.emoji) { g.emoji = d.emoji; changes.push('changed the icon to ' + d.emoji); }
        if (typeof d.open === 'boolean' && d.open !== !!g.open) {
          if (d.open) {
            const at = this.placeAt(c, okAt(d.at) ? d.at : g.at);
            if (!at) return err('Tap the globe to pick where your group meets.');
            if (this.ownedOpen(c.dev) >= G.ownedOpen) return err('You can run 3 open groups at a time.');
            this.gplace(g, at);
          }
          g.open = d.open;
          changes.push(d.open ? `made the group open: anyone near ${g.place} can find and join it` : 'made the group invite-only');
        }
        if (!changes.length) return;
        this.store.putGroup(g);
        this.gsys(g, `${c.n} ${changes.join(' and ')}`);
        return this.gupdate(g);
      }
      case 'gkick': {
        if (!need(true)) return;
        const t = g.members.find((m) => m.mid === str(d.mid, 12));
        if (!t || t.dev === c.dev) return;
        g.kicked = [...(g.kicked || []), t.dev].slice(-200);
        return this.gremove(g, t.dev, 'removed');
      }
      case 'greset':
        if (!need(true)) return;
        this.byCode.delete(g.code);
        g.code = this.gcode();
        this.byCode.set(g.code, g.id);
        this.store.putGroup(g);
        this.gsys(g, `${c.n} reset the invite link. Old links no longer work.`);
        return this.gupdate(g);
      case 'gdel': if (!need(true)) return; return this.gdelete(g, 'deleted');
      case 'gmeet': {
        if (!need()) return;
        if (g.kind === 'mix') return err('This is already a mixer.');
        if (this.gqueue.some((q) => q.gid === g.id)) return err('Your group is already looking.');
        const mode = d.mode === 'near' ? 'near' : 'any', at = g.at || c.at;
        if (mode === 'near' && !at) return err('We couldn’t tell where your group is. Try Anywhere.');
        this.gqueue.push({ gid: g.id, mode, at, t: now });
        this.gsys(g, `${c.n} is looking for another crew to meet${mode === 'near' ? ' within 100 miles' : ' anywhere'} 🔎`);
        this.gupdate(g);
        return this.gmatch();
      }
      case 'gunmeet':
        if (!need() || !this.gqueue.some((q) => q.gid === g.id)) return;
        this.gqueue = this.gqueue.filter((q) => q.gid !== g.id);
        this.gsys(g, `${c.n} stopped looking for a crew`);
        return this.gupdate(g);
      default:
    }
  },

  /** Pair up crews that are looking: the longest-waiting first, never the same two twice. */
  gmatch() {
    const q = this.gqueue.filter((x) => this.groups.has(x.gid)).sort((a, b) => a.t - b.t), used = new Set(), pairs = [];
    for (let i = 0; i < q.length; i++) {
      if (used.has(q[i].gid)) continue;
      for (let j = i + 1; j < q.length; j++) {
        if (used.has(q[j].gid)) continue;
        const A = this.groups.get(q[i].gid), B = this.groups.get(q[j].gid);
        if ((A.met || []).includes(B.id)) continue;
        if ((q[i].mode === 'near' || q[j].mode === 'near') && !(q[i].at && q[j].at && miles(q[i].at[0], q[i].at[1], q[j].at[0], q[j].at[1]) <= GROUP_LIMITS.nearMiles)) continue;
        used.add(A.id); used.add(B.id);
        pairs.push([A, B, q[i], q[j]]);
        break;
      }
    }
    this.gqueue = q.filter((x) => !used.has(x.gid)); // out of the queue first, so everyone sees "looking" end
    for (const [A, B, qa, qb] of pairs) this.gmix(A, B, qa, qb);
  },
  gmix(A, B, qa, qb) {
    const now = this.now(), members = [], seen = new Set();
    for (const m of [...A.members, ...B.members]) {
      if (seen.has(m.dev) || members.length >= GROUP_LIMITS.mixMembers) continue;
      seen.add(m.dev);
      members.push({ dev: m.dev, mid: mid(), n: m.n, t: now });
    }
    const g = { id: 'g' + rid(), code: null, kind: 'mix', name: `${A.name} × ${B.name}`.slice(0, 80), emoji: '🤝', open: false, at: null, place: '', cc: '',
      owner: null, members, kicked: [], met: [], peers: [A.id, B.id], created: now, last: now, exp: now + GROUP_LIMITS.mixAge };
    A.met = [...(A.met || []), B.id].slice(-50); B.met = [...(B.met || []), A.id].slice(-50);
    this.store.putGroup(A); this.store.putGroup(B);
    this.gIndex(g);
    this.store.putGroup(g);
    this.gsys(g, `${A.name} met ${B.name}! Everyone from both groups is in here. Say hi 👋 This chat lasts 24 hours.`);
    this.gsys(A, `Matched with ${B.name}${B.place ? ' (' + B.place + ')' : ''}! Open the mixer to meet them 🤝`);
    this.gsys(B, `Matched with ${A.name}${A.place ? ' (' + A.place + ')' : ''}! Open the mixer to meet them 🤝`);
    for (const m of members) this.sendGroups(m.dev);
    this.gupdate(A); this.gupdate(B);
    this.toGroup(g, { t: 'gmatch', id: g.id, name: g.name });
    if (qa.at && qb.at) this.broadcast({ t: 'arc', a: qa.at, b: qb.at });
  },

  /** In a 1-on-1: when both people tap "keep in touch", they get a lasting 2-person group (they can invite friends later). */
  keepInTouch(c, now) {
    const p = c.partner && this.clients.get(c.partner);
    if (!p || !c.dev || !p.dev) return;
    c.keep = true;
    if (!p.keep) { this.send(p, { t: 'pkeep', n: c.n }); return this.send(c, { t: 'ok', x: 'Sent! If they tap 🤝 too, you’ll be friends.' }); }
    c.keep = p.keep = false;
    let g = [...(this.devGroups.get(c.dev) || [])].map((id) => this.groups.get(id))
      .find((x) => x && x.kind === 'dm' && x.members.length === 2 && x.members.some((m) => m.dev === p.dev));
    if (!g) {
      g = { id: 'g' + rid(), code: this.gcode(), kind: 'dm', name: `${p.n} & ${c.n}`.slice(0, 60), emoji: '🤝', open: false, at: null, place: '', cc: '',
        owner: p.dev, members: [{ dev: p.dev, mid: mid(), n: p.n, t: now }, { dev: c.dev, mid: mid(), n: c.n, t: now }], kicked: [], met: [], created: now, last: now, exp: null };
      this.gIndex(g);
      this.store.putGroup(g);
      this.gsys(g, 'You met on DRIP DROP and kept in touch. Chat here anytime, and bring friends in with the invite link.');
    }
    for (const x of [c, p]) { this.send(x, { t: 'kept', id: g.id, n: x === c ? p.n : c.n }); this.sendGroups(x.dev); }
  },

  /** Every minute or so: end mixers after 24 h, drop groups nobody used for 30 days, forget week-old messages. */
  gTick(now) {
    if (now - this.gTickAt < 60e3) return;
    this.gTickAt = now;
    for (const g of [...this.groups.values()]) {
      if (g.exp && g.exp < now) this.gdelete(g, 'expired');
      else if (now - (g.last || g.created) > GROUP_LIMITS.idleAge) this.gdelete(g, 'idle');
    }
    this.gqueue = this.gqueue.filter((q) => now - q.t < GROUP_LIMITS.queueAge && this.groups.has(q.gid));
    for (const l of this.gmsgs.values()) while (l.length && now - l[0].ts > GROUP_LIMITS.histAge) l.shift();
    this.store.trimGmsgs(now - GROUP_LIMITS.histAge);
  },
};
