// 마을 실시간 방 (Durable Object 하나 = 마을 하나)
// - 접속한 사람끼리 위치·모습·이모티콘을 주고받는다 (WebSocket)
// - 연구실 화이트보드 메모를 저장하고, 바뀌면 접속한 모두에게 알린다
// 로그인한 ml-blog 조직 멤버는 GitHub 아이디로 보이고 메모를 남길 수 있다. 손님은 구경·이동만.
//
// 주고받는 말 (JSON)
//   보냄 hello {token?}          → 받음 welcome {id, login}  (token 은 사이트 로그인 토큰, 조직 멤버인지 서버가 확인)
//   보냄 state {x, y, scene, …}  → 다른 사람에게 state {id, login, …}
//   보냄 memos {lab}             → 받음 memos {lab, memos}
//   보냄 memo:add {lab, text}    → 모두에게 memos {lab, memos}   (로그인한 멤버만)
//   보냄 memo:del {lab, id}      → 모두에게 memos {lab, memos}   (쓴 사람·그 연구실 주인만)
//   떠나면 다른 사람에게 state {id, leave: true}
import { DurableObject } from "cloudflare:workers";

const MAX_MEMOS = 30;
const MEMO_LEN = 60;
const STATE_KEYS = ["name", "look", "scene", "sit", "x", "y", "dir", "moving", "emote", "emoteAt"];
const idOf = (login) => String(login).toLowerCase().replace(/[^a-z0-9-]/g, "");

// 사이트 로그인 토큰으로 GitHub 아이디와 조직 멤버인지 확인한다
async function whoIs(token, org) {
  if (!token) return null;
  const h = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "ml-blog-town" };
  const u = await fetch("https://api.github.com/user", { headers: h });
  if (!u.ok) return null;
  const { login } = await u.json();
  const m = await fetch(`https://api.github.com/user/memberships/orgs/${org}`, { headers: h });
  if (!m.ok) return null;
  const { state } = await m.json();
  return state === "active" ? login : null;
}

export class TownRoom extends DurableObject {
  async fetch(req) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    // 잠든 동안에도 연결을 유지하는 방식 (요금·메모리 절약)
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: `guest-${crypto.randomUUID().slice(0, 8)}`, login: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  others(ws) {
    return this.ctx.getWebSockets().filter((w) => w !== ws);
  }
  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {}
  }
  async memos(lab) {
    return (await this.ctx.storage.get(`memos:${lab}`)) ?? [];
  }
  async announceMemos(lab, list) {
    for (const w of this.ctx.getWebSockets()) this.send(w, { t: "memos", lab, memos: list });
  }

  async webSocketMessage(ws, raw) {
    let m;
    try {
      m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    const me = ws.deserializeAttachment() ?? {};
    const lab = typeof m.lab === "string" ? idOf(m.lab).slice(0, 40) : "";

    if (m.t === "hello") {
      const login = await whoIs(typeof m.token === "string" ? m.token : "", this.env.ORG || "ml-blog").catch(() => null);
      // 같은 계정으로 탭 여러 개를 열어도 겹치지 않게 접속마다 끝에 짧은 표시를 붙인다
      const id = login ? `${idOf(login)}~${crypto.randomUUID().slice(0, 4)}` : me.id;
      ws.serializeAttachment({ id, login });
      this.send(ws, { t: "welcome", id, login });
      return;
    }
    if (m.t === "state") {
      const s = { t: "state", id: me.id, login: me.login ? idOf(me.login) : undefined };
      for (const k of STATE_KEYS) if (m[k] !== undefined) s[k] = m[k];
      if (typeof s.name === "string") s.name = s.name.slice(0, 20);
      const out = JSON.stringify(s);
      for (const w of this.others(ws)) {
        try {
          w.send(out);
        } catch {}
      }
      return;
    }
    if (m.t === "memos" && lab) {
      this.send(ws, { t: "memos", lab, memos: await this.memos(lab) });
      return;
    }
    if (m.t === "memo:add" && lab) {
      const text = String(m.text ?? "").trim().slice(0, MEMO_LEN);
      if (!me.login) return this.send(ws, { t: "error", message: "로그인한 멤버만 메모를 남길 수 있어요." });
      if (!text) return;
      const memo = {
        id: crypto.randomUUID().slice(0, 8),
        text,
        login: idOf(me.login),
        name: String(m.name ?? me.login).slice(0, 20),
        at: Date.now(),
      };
      const list = [...(await this.memos(lab)), memo].slice(-MAX_MEMOS);
      await this.ctx.storage.put(`memos:${lab}`, list);
      await this.announceMemos(lab, list);
      return;
    }
    if (m.t === "memo:del" && lab) {
      const list = await this.memos(lab);
      const target = list.find((x) => x.id === m.id);
      const who = me.login ? idOf(me.login) : "";
      if (!target || !who || (target.login !== who && lab !== who)) return;
      const next = list.filter((x) => x.id !== m.id);
      await this.ctx.storage.put(`memos:${lab}`, next);
      await this.announceMemos(lab, next);
    }
  }

  async webSocketClose(ws) {
    const me = ws.deserializeAttachment() ?? {};
    const out = JSON.stringify({ t: "state", id: me.id, leave: true });
    for (const w of this.others(ws)) {
      try {
        w.send(out);
      } catch {}
    }
  }
  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
