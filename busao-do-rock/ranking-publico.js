/* =====================================================================
   RANKING PÚBLICO — lê o ranking geral da planilha (Apps Script, action=ranking)
   Mesmo arquivo em todos os jogos que usam ranking público. Usa o endereço do
   analytics (CONFIG.analytics.endpoint) e o id do jogo (CONFIG.analytics.game),
   a não ser que CONFIG.ranking.endpoint/game digam outra coisa.

   Quem grava é o analytics.js: toda partida terminada vai para a aba Partidas com
   o apelido; o Code.gs monta o ranking (melhor pontuação de cada jogador).
   O resultado do servidor fica até 60 s em cache, então a partida que acabou de
   terminar é juntada aqui no aparelho (mine) para o jogador já se ver na lista.

   PublicRanking.enabled  -> true se está ligado e tem endereço
   PublicRanking.load({ top, mine: { nick, score, level, legends, duration, date, win } })
     -> Promise { ok, list: [{ nick, score, level, duration, date, win, me }], total, pos, offline }
   ===================================================================== */
(() => {
  'use strict';
  const cfg = () => (window.CONFIG && window.CONFIG.ranking) || {};
  const an = () => (window.CONFIG && window.CONFIG.analytics) || {};
  function endpoint() {
    const c = cfg();
    if (c.endpoint) return c.endpoint;
    const RA = window.RoverAnalytics;
    return (RA && RA.endpoint) || an().endpoint || '';   // RA.endpoint respeita o ?analytics= de teste em localhost
  }
  const pid = () => { const RA = window.RoverAnalytics; return (RA && RA.playerId) || ''; };
  const sortFn = (x, y) => y.score - x.score || (x.duration ?? 1e9) - (y.duration ?? 1e9) || String(x.date).localeCompare(String(y.date));

  // junta a partida recém-terminada do jogador (o servidor pode ainda não ter gravado ou estar em cache)
  function merge(list, mine) {
    if (!mine || !mine.nick || !(mine.score > 0)) return list;
    let i = list.findIndex(e => e.me);
    if (i < 0) i = list.findIndex(e => e.nick === mine.nick && e.score === mine.score);
    const e = { nick: mine.nick, score: mine.score, level: mine.legends ?? mine.level ?? 0, duration: mine.duration, date: mine.date || new Date().toISOString(), win: !!mine.win, me: true };
    if (i >= 0) {
      list[i].me = true; list[i].nick = mine.nick;                 // apelido mais recente
      if (mine.score > list[i].score) list[i] = e;
    } else list.push(e);
    return list.sort(sortFn);
  }

  const PR = {
    get enabled() { const c = cfg(); return c.public !== false && !!endpoint() && !!(c.game || an().game); },
    load(opt) {
      opt = opt || {};
      const c = cfg(), top = Math.max(1, Math.min(100, opt.top || c.top || 50)), ep = endpoint(), game = c.game || an().game || '';
      if (!this.enabled) return Promise.resolve({ ok: false, list: [], total: 0, pos: null, offline: true });
      const q = 'action=ranking&g=' + encodeURIComponent(game) + '&n=' + top + (pid() ? '&p=' + encodeURIComponent(pid()) : '') + '&_=' + Date.now();
      const ctl = window.AbortController ? new AbortController() : null;
      const timer = setTimeout(() => ctl && ctl.abort(), c.timeoutMs || 9000);
      return fetch(ep + (ep.includes('?') ? '&' : '?') + q, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
        .then(r => r.json())
        .then(j => {
          clearTimeout(timer);
          if (!j || !j.ok || !Array.isArray(j.top)) throw new Error((j && j.error) || 'resposta');
          let list = j.top.map(e => ({ nick: String(e.a || ''), score: +e.s || 0, level: +e.l || 0, duration: e.t, date: e.d || '', win: !!e.w, me: !!e.me }));
          const serverMe = j.me && j.me.pos ? j.me : null;
          const novo = !!(opt.mine && opt.mine.nick && opt.mine.score > 0 && !serverMe && !list.some(e => e.me));   // 1ª partida ainda não gravada
          list = merge(list, opt.mine);
          let pos = null;
          const i = list.findIndex(e => e.me);
          if (i >= 0) pos = i + 1;
          else if (serverMe) {
            // fora do top N: a posição do servidor, ajustada se a partida nova for melhor que a melhor de lá
            pos = serverMe.pos;
            if (opt.mine && opt.mine.score > serverMe.s) pos = j.top.filter(e => (+e.s || 0) > opt.mine.score).length + 1;
          }
          const total = Math.max((j.total || 0) + (novo ? 1 : 0), list.length);
          return { ok: true, list: list.slice(0, top), total, pos, offline: false };
        })
        .catch(() => { clearTimeout(timer); return { ok: false, list: [], total: 0, pos: null, offline: true }; });
    }
  };
  window.PublicRanking = PR;
})();
