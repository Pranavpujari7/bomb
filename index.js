(() => {
  // after ANY edit change "hash" in manifest.json. Keep this file starting with the ( ) => expression.
  const state = { unpatches: [] };
  return {
  onLoad() {
    const URL_BASE = "http://127.0.0.1:8765";
    const AUTO = true;
    const LONG_PRESS = true;
    const OUTPUT = "message";
    const AUTO_MANUAL = false;
    const { before, after } = vendetta.patcher;
    const { findByProps, findByStoreName } = vendetta.metro;
    const { React, FluxDispatcher } = vendetta.metro.common;
    const { showToast } = vendetta.ui.toasts;
    const { showConfirmationAlert } = vendetta.ui.alerts;
    try { showToast("Defuse Link plugin v89 loaded"); } catch (e) {}   // if you do NOT see this toast after restarting Kettu, the OLD plugin is still running (change the hash in manifest.json)
    // only the NEWEST loaded copy of this plugin acts (two installed copies = every answer appeared 2-3 times)
    const G = typeof globalThis !== "undefined" ? globalThis : window;
    const token = {};
    G.__defuseToken = token;
    const alive = () => G.__defuseToken === token;
    state.token = token;
    state.unpatches = [];
    G.__defuseSeen = G.__defuseSeen || new Set();
    const seen = G.__defuseSeen;
    let busy = false;
    // v84: the "Bomb" message is built from components (no embed / attachment): read its text and gallery pictures too.
    // "accessory" (the small bomb icon) is never taken as a picture.
    const scan = (m) => {
      const texts = [], urls = [];
      const walk = (v, depth, icon) => {
        if (!v || typeof v !== "object" || depth > 10) return;
        if (!icon) {
          const u = [v.url, v.proxy_url, v.proxyURL, v.proxyUrl].find((x) => typeof x === "string" &&
            /^https?:.*discord.*\.(png|jpe?g|webp)(\?|$)/i.test(x) && !/\/(avatars|emojis)\//.test(x));
          if (u) { if (urls.indexOf(u) < 0) urls.push(u); }
        }
        if (typeof v.content === "string" && v.content) texts.push(v.content);
        for (const k in v) walk(v[k], depth + 1, icon || k === "accessory" || k === "thumbnail");
      };
      try { walk(m && m.components, 0, false); } catch (e) {}
      return { texts, urls };
    };
    const imageOf = (m) => {
      if (!m) return null;
      for (const a of m.attachments || []) {
        const ct = String(a.content_type || a.contentType || "");
        const fn = String(a.filename || "").toLowerCase();
        if (ct.startsWith("image") || /\.(png|jpe?g|webp|gif)$/.test(fn)) return a.url || a.proxy_url || a.proxyURL;
      }
      for (const e of m.embeds || []) {
        for (const p of [e.image, e.thumbnail]) {
          if (p && (p.url || p.proxyURL || p.proxy_url)) return p.proxyURL || p.proxy_url || p.url;
        }
      }
      return scan(m).urls[0] || null;
    };
    const show = (title, text, channelId) => {
      const clean = String(text == null ? "" : text).replace(/[\u200b\u2060\s]/g, "");
      if (!clean || clean === "silent") return; // empty reply (e.g. Simon stage already answered) -> show nothing
      if (OUTPUT === "message") {
        try {
          const mu = findByProps("sendBotMessage");
          const ch = channelId || findByStoreName("SelectedChannelStore").getChannelId();
          if (mu && mu.sendBotMessage && ch) {
            mu.sendBotMessage(ch, "\u200b" + text);
            return;
          }
        } catch (e) {}
      }
      showConfirmationAlert({ title, content: text, confirmText: "OK", onConfirm: () => {} });
    };
    const copyText = (t) => {
      try {
        const c = (vendetta.metro.common && vendetta.metro.common.clipboard) || findByProps("setString");
        if (c && c.setString) c.setString(String(t));
      } catch (e) {}
    };
    const textOf = (m) => {
      const parts = [m.content || ""];
      for (const e of m.embeds || []) {
        parts.push(e.rawTitle || e.title || "", e.rawDescription || e.description || "", (e.footer && (e.footer.text || e.footer.rawText)) || "");
        for (const f of e.fields || []) parts.push((f.rawName || f.name || "") + "\n" + (f.rawValue || f.value || ""));
      }
      parts.push(...scan(m).texts);
      return parts.filter(Boolean).join("\n");
    };
    // v83: labels of the message's ENABLED buttons ("Cut 3 (Red\u2192C)", "Next Panel")
    const buttonsOf = (m) => {
      const out = [];
      const walk = (c, depth) => {
        if (!c || depth > 8) return;
        if (Array.isArray(c)) { for (const x of c) walk(x, depth + 1); return; }
        if (typeof c.label === "string" && c.label && !c.disabled) out.push(c.label);
        walk(c.components, depth + 1);
        walk(c.accessory, depth + 1);
      };
      try { walk(m && m.components, 0); } catch (e) {}
      return out;
    };
    const post = async (path, body) => {
      let r;
      try {
        r = await fetch(URL_BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      } catch (e) {
        throw new Error("NET " + ((e && e.message) || e));
      }
      try {
        return await r.json();
      } catch (e) {
        throw new Error("the bot answered (" + r.status + ") but not with JSON - is it an old bot file?");
      }
    };
    const fail = (e) => {
      const m = String((e && e.message) || e);
      showToast(m.indexOf("NET ") === 0 ? "Can't reach the bot at 127.0.0.1:8765 (" + m.slice(4) + ") - is it running in Termux?" : "Bot problem: " + m);
    };
    const saveManual = async (text, urls, silentIfUnknown, channelId) => {
      try {
        const me = findByStoreName("UserStore").getCurrentUser();
        const j = await post("/manual", { text, urls: urls || [], user: me.id });
        if (!j.found && silentIfUnknown) return;
        show(j.found ? "Manual saved" : "Not saved", j.text, channelId);
      } catch (e) {
        fail(e);
      }
    };
    state.saveManual = saveManual;
    const isBomb = (m) => /bomb is live/i.test(textOf(m).replace(/[*_`]/g, ""));
    const solveAll = async (startMessage, channelId) => {
      if (busy) return;
      busy = true;
      showToast("Solving all...");
      try {
        const me = findByStoreName("UserStore").getCurrentUser();
        const ch = channelId || findByStoreName("SelectedChannelStore").getChannelId();
        const col = findByStoreName("MessageStore").getMessages(ch);
        const arr = (col && (col.toArray ? col.toArray() : col._array)) || [];
        let from = arr.findIndex((x) => x.id === startMessage.id);
        // v84: pressed on the Bomb message = solve every module in ITS picture; otherwise Bomb messages are left out (numbering)
        const onBomb = isBomb(startMessage);
        const list = onBomb ? [startMessage] : from >= 0 ? arr.slice(from) : arr.slice(-30);
        const items = [];
        for (const m of list) {
          if (String(m.content || "").charCodeAt(0) === 0x200b) continue;
          if (!(Number(m.flags || 0) & 64) && !(m.author && m.author.bot)) continue;
          const url = imageOf(m);
          if (!url || (!onBomb && isBomb(m))) continue;
          items.push({ id: m.id, text: textOf(m), url, buttons: buttonsOf(m) });
        }
        if (onBomb && !items.length) { showToast("No bomb picture found in this message"); return; }
        const j = await post("/solveall", { user: me.id, items });
        if (j.copy && j.copied === false) copyText(j.copy);
        show("Answers", j.text, ch);
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
      }
    };
    const imagesOf = (m) => {
      const out = [];
      const add = (u) => { if (u && out.indexOf(u) < 0) out.push(u); };
      for (const a of (m && m.attachments) || []) {
        const ct = String(a.content_type || a.contentType || "");
        const fn = String(a.filename || "").toLowerCase();
        if (ct.startsWith("image") || /\.(png|jpe?g|webp|gif)$/.test(fn)) add(a.url || a.proxy_url || a.proxyURL);
      }
      for (const e of (m && m.embeds) || []) {
        for (const p of [e.image, e.thumbnail]) if (p) add(p.proxyURL || p.proxy_url || p.url);
      }
      scan(m).urls.forEach(add);
      return out;
    };
    let queue = Promise.resolve();   // v83: pictures wait their turn (before, one arriving while busy was lost)
    const solveNow = async (url, channelId, text, buttons) => {
      if (!alive()) return;
      showToast("Solving...");
      try {
        const me = findByStoreName("UserStore").getCurrentUser();
        const j = await post("/solve", { url, text: text || "", buttons: buttons || [], user: me.id });
        if (j.copy && j.copied === false) copyText(j.copy);
        show("Answer", j.text, channelId);
      } catch (e) {
        fail(e);
      }
    };
    const solve = (url, channelId, text, buttons) => {
      queue = queue.then(() => solveNow(url, channelId, text, buttons)).catch(() => {});
      return queue;
    };
    state.solve = solve;
    if (AUTO) {
      const onMsg = (ev) => {
        if (!alive()) return;
        const m = ev && ev.message;
        if (!m || !(Number(m.flags || 0) & 64)) return;
        if (String(m.content || "").charCodeAt(0) === 0x200b) return;
        const chId = m.channel_id || m.channelId || ev.channelId;
        const url = imageOf(m);
        if (!url) {
          if (AUTO_MANUAL) {
            const txt = textOf(m);
            const k2 = m.id + "|t|" + txt.length;
            if (txt && !seen.has(k2)) { seen.add(k2); saveManual(txt, [], true, chId); }
          }
          return;
        }
        const key = m.id + "|" + String(url).split("?")[0];
        if (seen.has(key)) return;
        seen.add(key);
        solve(url, chId, textOf(m), buttonsOf(m));
      };
      FluxDispatcher.subscribe("MESSAGE_CREATE", onMsg);
      FluxDispatcher.subscribe("MESSAGE_UPDATE", onMsg);
      state.unpatches.push(() => {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMsg);
        FluxDispatcher.unsubscribe("MESSAGE_UPDATE", onMsg);
      });
    }
    // v84: Bomb Alerts - the live Bomb message syncs the Knobs / Breaker alerts in the bot; boom / defused stops them
    const watched = new Set();
    // v86: NEEDY POP-UPS, INSTANT. The bot tells the plugin which needy modules the bomb has (answer of /bombwatch); from then on the plugin
    // runs the timers ITSELF (no round trip): a toast + vibration at second 45 of 60 (Knobs) / 28 of 30 (Breaker, Eye, Pressure).
    const RN = (vendetta.metro.common && vendetta.metro.common.ReactNative) || {};
    const VIB_ALL = [0, 400, 200, 400];   // v87: ONE vibration for every needy alert + Bluescreen (the pop-up text tells which module it is)
    const VIB = {};
    const buzz = (k) => { try { RN.Vibration && RN.Vibration.vibrate(VIB_ALL); } catch (e) {} };
    const DEF = { knobs: [45, 60, "🎛️ KNOBS", "direction due in ~15s: check the knob"], breaker: [28, 30, "🎚️ BREAKER", "can trip in ~2s: is it ON?"],
                  eye: [28, 30, "👁️ EYE", "can change in ~2s"], pressure: [28, 30, "🌡️ PRESSURE", "press Release Pressure NOW"] };
    // v88: a real pop-up with an OK button (not a toast). Needy alerts that are due at the same moment (Breaker + Eye + Pressure all at 28 s)
    // come as ONE pop-up listing all of them; a new pop-up replaces an old one that is still open.
    let dismissAlert = null;
    try { dismissAlert = (findByProps("openAlert", "dismissAlert") || {}).dismissAlert; } catch (e) {}
    const popup = (title, text) => {
      try { dismissAlert && dismissAlert("vendetta-confirmation-alert"); } catch (e) {}
      try { showConfirmationAlert({ title, content: text, confirmText: "OK", onConfirm: () => {} }); }
      catch (e) { try { showToast(title + " " + text); } catch (e2) {} }
    };
    let pend = [], pendTimer = null;
    const needyPop = (line) => {
      pend.push(line);
      if (pendTimer) return;
      pendTimer = setTimeout(() => {
        const lines = pend; pend = []; pendTimer = null;
        buzz();
        popup(lines.length > 1 ? "⚠️ NEEDY MODULES" : "⚠️ NEEDY MODULE", lines.join("\n"));
      }, 40);
    };
    const needyTimers = {};
    const stopNeedy = () => { for (const k in needyTimers) { clearTimeout(needyTimers[k]); delete needyTimers[k]; } };
    const startNeedy = (n) => {
      stopNeedy();
      if (!n || !n.kinds || !n.anchor) return;
      for (const k of n.kinds) {
        if (k === "breaker" || k === "eye") continue;   // v89: Breaker + Eye pop up when they CHANGE (the bot's /eyewatch answer), not at a timer
        const row = (n.table && n.table[k]) || DEF[k];
        if (!row) continue;
        const [first, every, title, txt] = row;
        const until = n.until || n.anchor + 15 * 60000;
        let due = n.anchor + first * 1000;
        const now = Date.now();
        if (due < now - 150) due += Math.ceil((now - 150 - due) / (every * 1000)) * every * 1000;   // already past: next window, stay in step
        const step = () => {
          if (!alive() || due > until) return;
          needyTimers[k] = setTimeout(() => {
            needyPop(title + ": " + txt);
            due += every * 1000;
            step();
          }, Math.max(0, due - Date.now()));
        };
        step();
      }
    };
    state.unpatches.push(() => stopNeedy());
    const watch = async (m) => {
      try {
        if (!alive() || !m || !m.id || !m.author || !m.author.bot) return;
        const ts = Math.floor(Number(m.id) / 4194304) + 1420070400000;
        if (Date.now() - ts > 15 * 60000) return;
        const text = textOf(m).replace(/[*_`]/g, "").slice(0, 3000);
        const live = /bomb is live/i.test(text);
        const end = !live && /bomb (has )?detonated|bomb (has been |was )?defused/i.test(text);
        const urls = imagesOf(m).slice(0, 4);
        const key = m.id + (end ? ":end" : "");
        if (end) stopNeedy();
        // v86: Bluescreen crashed -> pop-up + vibration the moment the message arrives, then the bot adds the module to power cycle
        if (/screen crashed with error/i.test(text) && Date.now() - ts < 60000 && !watched.has(m.id + ":bs")) {
          watched.add(m.id + ":bs");
          const er = (text.match(/error(?: number)?\s*:?\s*(\d{4})/i) || [])[1] || "?";
          const tm = text.match(/<t:(\d+)(?::\w)?>/);
          const left = Math.max(0, Math.min(60, Math.round(tm ? Number(tm[1]) - Date.now() / 1000 : 60 - (Date.now() - ts) / 1000)));
          const head = "BLUESCREEN CRASHED - error " + er + " - Power Cycle in ~" + left + "s!";
          buzz();
          popup("💻 BLUESCREEN", head);
          post("/bluescreen", { user: findByStoreName("UserStore").getCurrentUser().id, text, ts })
            .then((j) => { if (j && j.text) popup("💻 BLUESCREEN", head + "\n" + j.text); }).catch(() => {});
        }
        // v85: every edit / new message of the live Bomb (Paimon posts a new one when a module is defused) -> THE EYE + BREAKER watcher
        if ((live || /bomb|module|defused/i.test(text)) && urls.length && !end) {
          const ekey = m.id + ":" + urls.map((u) => String(u).split("?")[0]).join("|");
          if (!watched.has(ekey)) {
            watched.add(ekey);
            post("/eyewatch", { user: findByStoreName("UserStore").getCurrentUser().id, urls })
              .then((j) => {
                if (j && j.pop && j.pop.length) { buzz(); popup("⚠️ CHANGED", j.pop.join("\n")); }   // v89: eye opened / new word, breaker OFF
                if (j && j.text) showToast(j.text);
              })
              .catch((e) => { watched.delete(ekey); });
          }
        }
        if (!(end || (live && urls.length)) || watched.has(key)) return;
        watched.add(key);
        try {
          const j = await post("/bombwatch", { user: findByStoreName("UserStore").getCurrentUser().id, text, urls, ts, end });
          if (j.retry) watched.delete(key);
          if (j.needy) startNeedy(j.needy);
          if (j.text) showToast(j.text);
        } catch (e) { watched.delete(key); fail(e); }
      } catch (e) {}
    };
    const watchOne = (ev) => { if (ev && !ev.optimistic) watch(ev.message); };
    const watchMany = (ev) => ((ev && ev.messages) || []).forEach(watch);
    const subs = [["MESSAGE_CREATE", watchOne], ["MESSAGE_UPDATE", watchOne], ["LOAD_MESSAGES_SUCCESS", watchMany]];
    subs.forEach(([n, f]) => FluxDispatcher.subscribe(n, f));
    state.unpatches.push(() => subs.forEach(([n, f]) => FluxDispatcher.unsubscribe(n, f)));
    if (LONG_PRESS) {
      try {
        const LazyActionSheet = findByProps("openLazy", "hideActionSheet");
        const Rows = findByProps("ActionSheetRow");
        const { findInReactTree } = vendetta.utils;
        state.unpatches.push(
          before("openLazy", LazyActionSheet, ([component, key, msg]) => {
            const message = msg && msg.message;
            if (!alive() || key !== "MessageLongPressActionSheet" || !message) return;
            const url = imageOf(message);
            const urls = imagesOf(message);
            const txt = textOf(message);
            if (!url && !txt) return;
            const chId = message.channel_id || message.channelId;
            component.then((instance) => {
              const un = after("default", instance, (_, res) => {
                React.useEffect(() => () => { un(); }, []);
                const rows = findInReactTree(res, (x) => Array.isArray(x) && x[0] && x[0].props && x[0].props.onPress);
                if (!rows) return;
                if (!alive() || rows.some((r) => r && r.key && String(r.key).indexOf("defuse-") === 0)) return;
                const row = (k, label, fn) =>
                  React.createElement(Rows.ActionSheetRow, {
                    key: "defuse-" + k,
                    label,
                    onPress: () => { LazyActionSheet.hideActionSheet(); fn(); },
                  });
                const mine = [];
                if (url) mine.push(row("solve", "Solve module", () => solve(url, chId, txt, buttonsOf(message))));
                mine.push(row("manual", "Save manual", () => saveManual(txt, urls, false, chId)));
                mine.push(row("all", "Solve all", () => solveAll(message, chId)));
                rows.unshift(...mine);
              });
            });
          })
        );
      } catch (e) {
        showToast("Long-press row not available on this version (AUTO still works)");
      }
    }
  },
  onUnload() {
    const G = typeof globalThis !== "undefined" ? globalThis : window;
    if (G.__defuseToken === state.token) G.__defuseToken = null;
    for (const u of state.unpatches || []) {
      try { u(); } catch (e) {}
    }
  },
  };
})()
