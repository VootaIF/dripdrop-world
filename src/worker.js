// DRIP DROP World: anonymous place-based chat rooms.
//
// One Worker serves the page (from /public, free and unlimited as static
// assets) and hands every WebSocket to ONE Durable Object, the Hub. A single
// Hub keeps the app inside Cloudflare's free plan: one object awake all day
// uses about 10,800 of the 13,000 GB-seconds allowed per day, and with the
// WebSocket Hibernation API it sleeps whenever nobody is talking.
//
// Free-plan request budget (100,000 a day): each connection costs 1 request,
// and incoming messages count 20 to 1. Outgoing messages are free, so the Hub
// pushes room counts instead of letting pages poll for them.

import { DurableObject } from "cloudflare:workers";
import { PLACES, WORLD } from "../public/places.js";

const ROOM_IDS = new Set([...PLACES.map((p) => p.id), WORLD.id]);

const MAX_TEXT = 280; // characters per message
const MIN_GAP_MS = 700; // fastest one person may send
const BURST_WINDOW_MS = 10_000; // ...and at most BURST_MAX messages per window
const BURST_MAX = 6;
const REPEAT_WINDOW_MS = 30_000; // the same message twice inside this is refused
const COUNTS_EVERY_MS = 2_000; // room counts go out at most this often
const REPORTS_TO_KICK = 3; // reports from different people that remove someone
const BAN_STEPS_MS = [2 * 3600e3, 24 * 3600e3, 7 * 24 * 3600e3]; // 1st, 2nd, 3rd+ removal

// Words you never want in a room. Lowercase; matched as whole words.
const BLOCKED_WORDS = [];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected a WebSocket", { status: 426 });
      }
      // Only our own page may connect.
      const origin = request.headers.get("Origin");
      if (origin && new URL(origin).host !== url.host) {
        return new Response("Forbidden", { status: 403 });
      }
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const headers = new Headers(request.headers);
      headers.set("x-ip-hash", await hashIp(ip, env.IP_SALT || "drip-drop-world"));
      headers.set("x-country", (request.cf && request.cf.country) || "");
      const hub = env.HUB.get(env.HUB.idFromName("hub"));
      return hub.fetch(new Request(request, { headers }));
    }

    return env.ASSETS.fetch(request);
  },
};

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sessions = new Map(); // socket -> person
    this.rooms = new Map(); // room id -> Set of sockets
    this.lastCountsAt = 0;
    this.countsPending = false;

    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS bans (ip TEXT PRIMARY KEY, until INTEGER NOT NULL, strikes INTEGER NOT NULL)"
    );

    // Waking from hibernation: rebuild who is where from the sockets themselves.
    for (const ws of ctx.getWebSockets()) {
      const person = ws.deserializeAttachment();
      if (!person) continue;
      this.sessions.set(ws, person);
      if (person.room) this.addToRoom(ws, person.room);
    }

    // Keep-alive pings are answered without waking the Hub, and are free.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const ip = request.headers.get("x-ip-hash") || "unknown";
    const country = (request.headers.get("x-country") || "").toUpperCase().slice(0, 2);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);

    const ban = this.getBan(ip);
    if (ban && ban.until > Date.now()) {
      server.send(JSON.stringify({ t: "banned", until: ban.until }));
      server.close(4003, "removed");
      return new Response(null, { status: 101, webSocket: client });
    }

    const person = {
      id: shortId(),
      name: randomName(),
      country,
      ip,
      room: null,
      times: [], // recent send times, for rate limiting
      last: "", // last message, for repeat blocking
      lastAt: 0,
      reportedBy: [], // ip hashes of people who reported this person
      reported: [], // ids this person has reported
    };
    this.sessions.set(server, person);

    const wanted = url.searchParams.get("room");
    if (wanted && ROOM_IDS.has(wanted)) this.joinRoom(server, person, wanted);
    else this.save(server, person);

    this.send(server, {
      t: "hello",
      you: { id: person.id, name: person.name, country },
      room: person.room,
      ...this.countsPayload(),
    });
    this.countsChanged();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const person = this.sessions.get(ws);
    if (!person || typeof raw !== "string" || raw.length > 2000) return;
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;

    if (m.t === "join") {
      const room = String(m.room || "");
      if (!ROOM_IDS.has(room)) return this.send(ws, { t: "notice", text: "That place doesn't exist." });
      this.joinRoom(ws, person, room);
      this.send(ws, { t: "joined", room, count: this.rooms.get(room).size });
      this.countsChanged();
    } else if (m.t === "leave") {
      this.leaveRoom(ws, person);
      this.save(ws, person);
      this.countsChanged();
    } else if (m.t === "msg") {
      this.onChat(ws, person, m);
    } else if (m.t === "report") {
      this.onReport(ws, person, m);
    }
  }

  async webSocketClose(ws, code, reason) {
    this.drop(ws);
    try {
      ws.close(code, reason);
    } catch {}
  }

  async webSocketError(ws) {
    this.drop(ws);
  }

  async alarm() {
    this.countsPending = false;
    this.broadcastCounts();
  }

  // ---- chat ----

  onChat(ws, person, m) {
    if (!person.room) return;
    let text = String(m.text ?? "").replace(/\s+/g, " ").trim();
    if (!text) return;
    if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT);

    const now = Date.now();
    person.times = person.times.filter((t) => now - t < BURST_WINDOW_MS);
    const lastSent = person.times[person.times.length - 1] || 0;
    if (now - lastSent < MIN_GAP_MS || person.times.length >= BURST_MAX) {
      return this.send(ws, { t: "notice", text: "Slow down a little." });
    }
    const key = text.toLowerCase().slice(0, 80);
    if (key === person.last && now - person.lastAt < REPEAT_WINDOW_MS) {
      return this.send(ws, { t: "notice", text: "You just said that." });
    }
    const why = blockedReason(text);
    if (why) return this.send(ws, { t: "notice", text: why });

    person.times.push(now);
    person.last = key;
    person.lastAt = now;
    this.save(ws, person);

    this.broadcastRoom(person.room, {
      t: "msg",
      id: now.toString(36) + shortId(),
      from: { id: person.id, name: person.name, country: person.country },
      text,
      ts: now,
    });
  }

  onReport(ws, person, m) {
    const targetId = String(m.id || "");
    if (!person.room || !targetId || targetId === person.id) return;
    if (person.reported.includes(targetId)) {
      return this.send(ws, { t: "notice", text: "You already reported them." });
    }
    person.reported = [...person.reported.slice(-19), targetId];
    this.save(ws, person);
    this.send(ws, { t: "notice", text: "Reported. Thanks for keeping it chill." });

    let target = null;
    for (const other of this.rooms.get(person.room) || []) {
      if (this.sessions.get(other)?.id === targetId) {
        target = other;
        break;
      }
    }
    if (!target) return; // already gone
    const t = this.sessions.get(target);
    if (t.ip === person.ip) return; // reporting yourself from another tab doesn't count
    if (!t.reportedBy.includes(person.ip)) t.reportedBy.push(person.ip);
    this.save(target, t);
    if (t.reportedBy.length >= REPORTS_TO_KICK) this.ban(target, t);
  }

  // ---- bans ----

  getBan(ip) {
    const rows = this.ctx.storage.sql.exec("SELECT until, strikes FROM bans WHERE ip = ?", ip).toArray();
    return rows[0] || null;
  }

  ban(ws, person) {
    const strikes = (this.getBan(person.ip)?.strikes || 0) + 1;
    const until = Date.now() + BAN_STEPS_MS[Math.min(strikes, BAN_STEPS_MS.length) - 1];
    this.ctx.storage.sql.exec(
      "INSERT INTO bans (ip, until, strikes) VALUES (?, ?, ?) ON CONFLICT(ip) DO UPDATE SET until = excluded.until, strikes = excluded.strikes",
      person.ip,
      until,
      strikes
    );
    // Remove every open tab from that address, not just the reported one.
    for (const [other, p] of [...this.sessions]) {
      if (p.ip !== person.ip) continue;
      this.send(other, { t: "banned", until });
      try {
        other.close(4003, "removed");
      } catch {}
      this.drop(other);
    }
  }

  // ---- rooms ----

  joinRoom(ws, person, room) {
    this.leaveRoom(ws, person);
    person.room = room;
    this.addToRoom(ws, room);
    this.save(ws, person);
  }

  leaveRoom(ws, person) {
    if (!person.room) return;
    const set = this.rooms.get(person.room);
    if (set) {
      set.delete(ws);
      if (set.size === 0) this.rooms.delete(person.room);
    }
    person.room = null;
  }

  addToRoom(ws, room) {
    if (!this.rooms.has(room)) this.rooms.set(room, new Set());
    this.rooms.get(room).add(ws);
  }

  drop(ws) {
    const person = this.sessions.get(ws);
    if (!person) return;
    this.leaveRoom(ws, person);
    this.sessions.delete(ws);
    this.countsChanged();
  }

  // ---- counts ----

  countsPayload() {
    const rooms = {};
    for (const [id, set] of this.rooms) rooms[id] = set.size;
    return { online: this.sessions.size, rooms };
  }

  countsChanged() {
    const now = Date.now();
    if (now - this.lastCountsAt >= COUNTS_EVERY_MS) {
      this.broadcastCounts();
    } else if (!this.countsPending) {
      this.countsPending = true;
      this.ctx.storage.setAlarm(this.lastCountsAt + COUNTS_EVERY_MS);
    }
  }

  broadcastCounts() {
    this.lastCountsAt = Date.now();
    const data = JSON.stringify({ t: "counts", ...this.countsPayload() });
    for (const ws of this.sessions.keys()) {
      try {
        ws.send(data);
      } catch {}
    }
  }

  // ---- plumbing ----

  save(ws, person) {
    try {
      ws.serializeAttachment(person);
    } catch {}
  }

  send(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {}
  }

  broadcastRoom(room, obj) {
    const data = JSON.stringify(obj);
    for (const ws of this.rooms.get(room) || []) {
      try {
        ws.send(data);
      } catch {}
    }
  }
}

// ---- helpers ----

export function blockedReason(text) {
  const t = text.toLowerCase();
  if (/(https?:\/\/|www\.)/.test(t)) return "Links aren't allowed here.";
  if (/\b[a-z0-9-]{2,}\.(com|net|org|io|gg|me|co|app|xyz|ly|tv|link|site|online|info|biz|us|uk|ru|cn|in|de|fr|br|to|cc|ai|dev|lol|fun)\b/.test(t)) {
    return "Links aren't allowed here.";
  }
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/.test(t)) return "No emails. Keep it anonymous.";
  if (/(^|\s)@[a-z0-9_.]{2,}/.test(t)) return "No @handles. Keep it anonymous.";
  if (/\b(snap|snapchat|insta|instagram|ig|telegram|tg|whatsapp|kik|discord|tiktok)\s*(:|-|is\b|me\b|@)/.test(t)) {
    return "No socials. Keep it anonymous.";
  }
  if (/\d[\d\s().+-]{5,}\d/.test(t) && t.replace(/\D/g, "").length >= 7) return "No phone numbers.";
  for (const w of BLOCKED_WORDS) {
    if (new RegExp(`\\b${w}\\b`).test(t)) return "Let's keep it respectful.";
  }
  return null;
}

async function hashIp(ip, salt) {
  const bytes = new TextEncoder().encode(salt + ":" + ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function shortId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 6);
}

const ADJECTIVES = [
  "Misty", "Neon", "Glassy", "Salty", "Sunny", "Lunar", "Fizzy", "Breezy", "Mellow", "Cosmic",
  "Chrome", "Velvet", "Electric", "Frosty", "Golden", "Hazy", "Lucky", "Quiet", "Rapid", "Wavy",
  "Bubbly", "Shiny", "Sleepy", "Stormy", "Tidal", "Aqua", "Coral", "Indigo", "Minty", "Polar",
];
const NOUNS = [
  "Otter", "Koi", "Dolphin", "Orca", "Jelly", "Squid", "Puffer", "Seal", "Heron", "Manta",
  "Crab", "Turtle", "Narwhal", "Axolotl", "Pelican", "Walrus", "Shark", "Raindrop", "Wave", "Comet",
  "Pebble", "Cloud", "Splash", "Ripple", "Current", "Lagoon", "Geyser", "Glacier", "Monsoon", "Drizzle",
];

function randomName() {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  return `${pick(ADJECTIVES)} ${pick(NOUNS)} ${10 + Math.floor(Math.random() * 90)}`;
}
