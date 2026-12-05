'use strict';
/* ================= Страница человека: биография и фильмография из TMDB ================= */
window.RENDER = window.RENDER || {};
const ROLE_RU = { actor: 'Актёр', director: 'Режиссёр', crew: 'Съёмочная группа', acting: 'Актёр', directing: 'Режиссёр', writing: 'Сценарист', production: 'Продюсер' };
const plural = (n, a, b, c) => { const m = n % 100, d = n % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };
function ageText(b, d) {
  if (!b) return '';
  const born = new Date(b), end = d ? new Date(d) : new Date();
  let y = end.getFullYear() - born.getFullYear();
  if (end < new Date(end.getFullYear(), born.getMonth(), born.getDate())) y--;
  return `${born.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })}${d ? '' : ' · ' + y + ' ' + plural(y, 'год', 'года', 'лет')}`;
}
const PN_NOISE = (x) => (x.genre_ids || []).some((g) => [10767, 10763, 10764].includes(g)) || /self|himself|herself|archive|uncredited/i.test(x.character || '');
const pnUniq = (arr) => { const m = new Map(); for (const x of arr) { const k = x.media_type + ':' + x.id; if (!m.has(k)) m.set(k, x); } return [...m.values()]; };
const pnByPop = (arr) => arr.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

async function personGet({ lift, tmdb: tid }) {
  let meta = null, tmdbId = Number(tid) || 0;
  if (lift) {
    const p = await api('/person/' + encodeURIComponent(lift), 3600000);
    if (!p || !p.id) throw new Error('NOT_FOUND');
    meta = { name: p.name, photo: p.photo_url || p.profile_url || '', photoTmdb: '', bio: p.biography || '', birthday: p.birthday || '', deathday: p.deathday || '', place: p.place_of_birth || '', roles: p.roles || [], counts: p.filmography && p.filmography.status === 'ready' ? { actor: p.filmography.actor || 0, director: p.filmography.director || 0 } : null };
    tmdbId = Number(p.external_ids && p.external_ids.tmdb) || 0;
  }
  let credits = null;
  if (tmHas() && tmdbId) {
    const d = await tmdb('/person/' + tmdbId, { append_to_response: 'combined_credits' }).catch(error => { if (!meta) throw error; return null; });
    if (d) {
      if (!meta) meta = { name: d.name, photo: '', photoTmdb: '', bio: '', birthday: d.birthday || '', deathday: d.deathday || '', place: d.place_of_birth || '', roles: [d.known_for_department], counts: null };
      if (!meta.photo) meta.photoTmdb = d.profile_path || '';
      meta.bio ||= d.biography || '';
      const cc = d.combined_credits || {};
      credits = {
        actor: pnByPop(pnUniq((cc.cast || []).filter((x) => !PN_NOISE(x)))).slice(0, 160),
        director: pnByPop(pnUniq((cc.crew || []).filter((x) => x.job === 'Director'))).slice(0, 80)
      };
      if (!meta.bio) {
        const english = await tmdb('/person/' + tmdbId,{language:'en-US'}).catch(() => null);
        meta.bio = english?.biography || '';
      }
    }
  }
  if (!meta) throw new Error('NOT_FOUND');
  return { person: meta, credits };
}

async function renderPerson(r, t) {
  view.innerHTML = '<div class="empty"><div class="spin"></div></div>';
  let res;
  res = await personGet({ lift: r.lift, tmdb: r.tmdb });
  if (!alive(t)) return;
  const p = res.person, credits = res.credits;
  const photo = p.photo || (p.photoTmdb ? TMI(p.photoTmdb, 'w342') : '');
  const roles = [...new Set((p.roles || []).map((x) => ROLE_RU[String(x).toLowerCase()]).filter(Boolean))];
  const modes = [];
  if (credits) { if (credits.actor.length) modes.push(['actor', 'Фильмография']); if (credits.director.length) modes.push(['director', 'Режиссёр']); }
  const bio = (p.bio || '').trim();
  view.innerHTML = `<div class="page person-page"><div class="phead"><div class="pphoto">${photo ? `<img src="${esc(photo)}" alt="">` : `<span>${esc((p.name || '?')[0])}</span>`}</div>
    <div class="pinfo"><div class="person-kicker">${esc(roles.join(' · ') || 'Персона')}</div><h1 class="pname">${esc(p.name)}</h1>
    <div class="meta">${p.birthday ? `<span>${esc(ageText(p.birthday, p.deathday))}</span>` : ''}${p.place ? `<span>•</span><span>${esc(p.place)}</span>` : ''}</div>
    ${bio ? `<div class="blk f pbio${r.bioOpen ? ' open' : ''}" role="button" aria-expanded="${!!r.bioOpen}" aria-label="Биография: раскрыть или свернуть" tabindex="-1" data-k="bio" data-act="bio"><span class="pbio-text">${esc(bio)}</span></div>` : ''}</div></div><div id="pBody"></div></div>`;
  const body = $('#pBody');
  if (!credits) {
    const cnt = p.counts ? `<p style="margin-top:8px;color:var(--muted)">В базе: ${p.counts.actor} ${plural(p.counts.actor, 'роль', 'роли', 'ролей')} и ${p.counts.director} ${plural(p.counts.director, 'режиссёрская работа', 'режиссёрские работы', 'режиссёрских работ')}.</p>` : '';
    body.innerHTML = `<div class="empty" style="text-align:left;padding:30px 48px"><b>Фильмография пока недоступна</b>${cnt}<button class="btn f" tabindex="-1" data-person-retry="1" data-k="person:retry">Повторить</button></div>`;
    focusFirst(); return;
  }
  let mode = modes.some(([k]) => k === r.personMode) ? r.personMode : modes[0]?.[0] || 'actor';
  let kind = r.personKind || 'all';
  body.innerHTML = `<div class="person-section-head"><div><span class="person-kicker">РАБОТЫ</span><h2>Фильмография</h2></div></div><div class="chips pfilters">${modes.length > 1 ? `<div class="person-filter-group">${modes.map(([k, l]) => `<button class="chip f ${k === mode ? 'on' : ''}" tabindex="-1" data-pmode="${k}" data-k="pm:${k}" aria-pressed="${k === mode}">${l} (${credits[k].length})</button>`).join('')}</div>` : ''}
    <div class="person-filter-group person-filter-kind"><span>Тип</span>${[['all', 'Всё'], ['film', 'Фильмы'], ['tv', 'Сериалы']].map(([k, l]) => `<button class="chip f ${k === kind ? 'on' : ''}" tabindex="-1" data-pkind="${k}" data-k="pk:${k}" aria-pressed="${k === kind}">${l}</button>`).join('')}</div></div>
    <div class="grid" id="pGrid"></div>`;
  const grid = $('#pGrid');
  const paint = () => {
    const focusKey = grid.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const list = credits[mode].filter(x => kind === 'all' || (kind === 'tv') === (x.media_type === 'tv'));
    grid.innerHTML = list.map(x => { const it = tmdbCard(x); return it ? cardHTML(it,'p:' + it.id,{orig:true,sub:[it.year,x.character || x.job || TYPES[it.type]].filter(Boolean).join(' · ')}) : ''; }).join('') || '<div class="empty" style="grid-column:1/-1"><b>В этой категории пока ничего нет</b></div>';
    hookImages(grid);
    if(focusKey){const target=[...grid.querySelectorAll('.f')].find(x=>x.dataset.k===focusKey);target?.focus({preventScroll:true});}
  };
  window.__pn = { setMode: (m) => { r.personMode = mode = m; $$('[data-pmode]').forEach((b) => { const on=b.dataset.pmode===m;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on)); }); paint(); }, setKind: (k) => { r.personKind = kind = k; $$('[data-pkind]').forEach((b) => { const on=b.dataset.pkind===k;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on)); }); paint(); } };
  paint();
  focusFirst();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('.f'); if (!el || route.name !== 'person') return;
  if (el.dataset.pmode) window.__pn.setMode(el.dataset.pmode);
  else if (el.dataset.pkind) window.__pn.setKind(el.dataset.pkind);
  else if (el.dataset.personRetry) show(route);
  else if (el.dataset.act === 'bio') { route.bioOpen = el.classList.toggle('open'); el.setAttribute('aria-expanded',String(route.bioOpen)); }
});
window.RENDER.person = renderPerson;

/* поиск людей (TMDB) для экрана поиска */
async function peopleSearch(q) {
  if (!tmHas()) return [];
  const j = await tmdb('/search/person', { query: q });
  return (j.results || []).filter((x) => x.profile_path || x.known_for?.length).slice(0, 12).map((x) => ({ id: x.id, name: x.name, photo: x.profile_path ? TMI(x.profile_path, 'w185') : '', dept: ROLE_RU[String(x.known_for_department || '').toLowerCase()] || '' }));
}
