// 다른 사람의 위치를 주고받는다.
// - 기본: 로그인 서버(auth-worker)의 마을 실시간 방 (WebSocket). 모든 접속자끼리, 연구실 메모도 여기서 함께
// - Supabase 주소/키가 설정돼 있으면: Supabase Realtime
// - 둘 다 안 되면: BroadcastChannel (같은 브라우저의 다른 탭끼리)
export type PeerState = {
  id: string;
  login?: string; // 로그인한 멤버면 참여자 id (서버가 확인해 붙인다)
  name: string;
  look: import("./avatar").Look;
  // "town" | "library" | "exp" | "lab:<참여자 id>"
  scene?: string;
  sit?: boolean;
  x: number;
  y: number;
  dir: number;
  moving: boolean;
  emote?: string;
  emoteAt?: number;
  leave?: boolean;
};

export type Memo = { id?: string; text: string; name: string; login?: string; at: number };

export type Presence = {
  mode: "local" | "online";
  send: (s: PeerState) => void;
  close: () => void;
  // 아래는 마을 실시간 방에서만
  shared?: boolean; // 연구실 메모를 모두와 나눈다
  me?: () => { id: string; login: string | null } | null;
  askMemos?: (lab: string) => void;
  addMemo?: (lab: string, text: string, name: string) => void;
  delMemo?: (lab: string, id: string) => void;
};

export type PresenceEvents = {
  onState: (s: PeerState) => void;
  onMemos?: (lab: string, memos: Memo[]) => void;
  onWelcome?: (id: string, login: string | null) => void;
  onError?: (message: string) => void;
};

// 마을 실시간 방. 끊기면 조금씩 기다렸다 다시 붙는다
function connectRoom(url: string, token: string | null, ev: PresenceEvents): Promise<Presence | null> {
  return new Promise((resolve) => {
    let ws: WebSocket;
    let who: { id: string; login: string | null } | null = null;
    let closed = false;
    let first = true;
    let wait = 1000;
    const queue: string[] = [];
    const raw = (m: unknown) => {
      const s = JSON.stringify(m);
      if (ws?.readyState === WebSocket.OPEN && who) ws.send(s);
      else if (queue.length < 20) queue.push(s);
    };
    const open = () => {
      ws = new WebSocket(url);
      ws.onopen = () => ws.send(JSON.stringify({ t: "hello", token: token ?? undefined }));
      ws.onmessage = (e) => {
        let m: { t?: string; [k: string]: unknown };
        try {
          m = JSON.parse(String(e.data));
        } catch {
          return;
        }
        if (m.t === "welcome") {
          who = { id: String(m.id), login: (m.login as string) ?? null };
          wait = 1000;
          ev.onWelcome?.(who.id, who.login);
          while (queue.length) ws.send(queue.shift()!);
          if (first) {
            first = false;
            resolve(room);
          }
        } else if (m.t === "state") ev.onState(m as unknown as PeerState);
        else if (m.t === "memos") ev.onMemos?.(String(m.lab), (m.memos as Memo[]) ?? []);
        else if (m.t === "error") ev.onError?.(String(m.message));
      };
      ws.onclose = () => {
        who = null;
        if (first) {
          first = false;
          resolve(null);
          return;
        }
        if (!closed) setTimeout(open, (wait = Math.min(wait * 2, 15000)));
      };
    };
    const room: Presence = {
      mode: "online",
      shared: true,
      send: (s) => raw({ ...s, t: "state" }),
      close: () => {
        closed = true;
        ws?.close();
      },
      me: () => who,
      askMemos: (lab) => raw({ t: "memos", lab }),
      addMemo: (lab, text, name) => raw({ t: "memo:add", lab, text, name }),
      delMemo: (lab, id) => raw({ t: "memo:del", lab, id }),
    };
    open();
  });
}

export async function connectPresence(
  cfg: { supabaseUrl?: string; supabaseKey?: string; townUrl?: string; token?: string | null },
  events: PresenceEvents | ((s: PeerState) => void),
): Promise<Presence> {
  const ev: PresenceEvents = typeof events === "function" ? { onState: events } : events;
  const onState = ev.onState;
  if (cfg.townUrl) {
    const room = await connectRoom(cfg.townUrl, cfg.token ?? null, ev).catch(() => null);
    if (room) return room;
    console.warn("[town] 마을 실시간 방에 붙지 못해 다른 방식으로 동작합니다");
  }
  if (cfg.supabaseUrl && cfg.supabaseKey) {
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const client = createClient(cfg.supabaseUrl, cfg.supabaseKey);
      const ch = client.channel("ml-blog-town", { config: { broadcast: { self: false } } });
      ch.on("broadcast", { event: "state" }, ({ payload }) => onState(payload as PeerState));
      await new Promise<void>((resolve) => ch.subscribe(() => resolve()));
      return {
        mode: "online",
        send: (s) => void ch.send({ type: "broadcast", event: "state", payload: s }),
        close: () => {
          void client.removeChannel(ch);
        },
      };
    } catch (e) {
      console.warn("[town] Supabase 연결 실패, 탭 간 모드로 동작합니다", e);
    }
  }
  const bc = new BroadcastChannel("ml-blog-town");
  bc.onmessage = (e) => onState(e.data as PeerState);
  return {
    mode: "local",
    send: (s) => bc.postMessage(s),
    close: () => bc.close(),
  };
}
