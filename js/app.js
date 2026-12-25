/* Beans for Been – runs entirely in the browser, no server and no paid services. */
(function () {
  'use strict';

  const SLOTS = ['breakfast', 'lunch', 'snack', 'dinner'];
  const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };
  const SLOT_SHARE = { breakfast: 0.25, lunch: 0.30, snack: 0.12, dinner: 0.33 };
  const SCALES = [0.75, 1, 1.25, 1.5, 2];
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const KEY = 'mealplan.v1';

  // Default user: female, 120 lb, 5'6", halal, no fish.
  const DEFAULT_PROFILE = {
    sex: 'f', age: 28, lb: 120, ft: 5, inch: 6, activity: 1.55, goal: 'build',
    vegetarian: false, dairyFree: false, eggFree: false,
  };

  const RECIPES = window.RECIPES || [];
  const BY_ID = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let state;
  let currentDay = 0;

  // ---------- state ----------
  function load() {
    try {
      const fromHash = readShare();
      if (fromHash) return fromHash;
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.profile && s.plan) return s;
    } catch (e) { /* ignore */ }
    const s = { profile: { ...DEFAULT_PROFILE }, plan: null, checked: {} };
    s.plan = makePlan(s.profile);
    return s;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }

  function readShare() {
    const m = location.hash.match(/^#s=(.+)$/);
    if (!m) return null;
    try {
      const d = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
      const plan = d.plan.map(day => Object.fromEntries(SLOTS.map((s, i) => [s, day[i] && BY_ID[day[i][0]] ? { id: day[i][0], s: day[i][1] } : null])));
      history.replaceState(null, '', location.pathname);
      return { profile: { ...DEFAULT_PROFILE, ...d.profile }, plan, checked: {} };
    } catch (e) { return null; }
  }
  function shareLink() {
    const plan = state.plan.map(day => SLOTS.map(s => (day[s] ? [day[s].id, day[s].s] : null)));
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify({ profile: state.profile, plan }))))
      .replace(/\+/g, '-').replace(/\//g, '_');
    return location.origin + location.pathname + '#s=' + b64;
  }

  // ---------- targets ----------
  function targets(p) {
    const kg = p.lb * 0.45359237;
    const cm = (p.ft * 12 + p.inch) * 2.54;
    const bmr = 10 * kg + 6.25 * cm - 5 * p.age + (p.sex === 'm' ? 5 : -161);
    const tdee = bmr * p.activity;
    const mult = p.goal === 'build' ? 1.05 : p.goal === 'cut' ? 0.85 : 1;
    return {
      kcal: Math.round((tdee * mult) / 50) * 50,
      protein: Math.round(kg * 2.0),
      tdee: Math.round(tdee),
    };
  }

  // ---------- planner (rule-based, no LLM) ----------
  function rngFrom(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = rngFrom(Date.now());

  function allowed(r, p) {
    if (p.vegetarian && !r.vegetarian) return false;
    if (p.dairyFree && r.dairy) return false;
    if (p.eggFree && r.egg) return false;
    return true;
  }
  function pool(slot, p) { return RECIPES.filter(r => r.meals.includes(slot) && allowed(r, p)); }
  function bestScale(r, calTarget) {
    return SCALES.reduce((b, s) => (Math.abs(r.calories * s - calTarget) < Math.abs(r.calories * b - calTarget) ? s : b), 1);
  }
  const pick = arr => arr[Math.floor(rnd() * arr.length)];

  function dayTotals(day) {
    return SLOTS.reduce((t, s) => {
      const m = day[s]; if (!m) return t;
      const r = BY_ID[m.id];
      t.kcal += r.calories * m.s; t.protein += r.protein * m.s;
      t.carbs += (r.carbs || 0) * m.s; t.fat += (r.fat || 0) * m.s;
      return t;
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  }
  function score(day, t) {
    const x = dayTotals(day);
    return Math.abs(x.kcal - t.kcal) / t.kcal * 100 + Math.max(0, t.protein - x.protein) * 0.8 + Math.max(0, x.protein - t.protein * 1.1) * 0.6 + Math.max(0, x.fat - 80) * 0.3;
  }

  function makeDay(p, t, used) {
    const pools = Object.fromEntries(SLOTS.map(s => [s, pool(s, p)]));
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 400; i++) {
      const day = {};
      const dayUsed = new Set();
      for (const s of SLOTS) {
        const all = pools[s].filter(r => !dayUsed.has(r.id));
        if (!all.length) { day[s] = null; continue; }
        const fresh = all.filter(r => !used.has(r.id));
        const r = pick(fresh.length ? fresh : all);
        dayUsed.add(r.id);
        day[s] = { id: r.id, s: bestScale(r, t.kcal * SLOT_SHARE[s]) };
      }
      const sc = score(day, t);
      if (sc < bestScore) { best = day; bestScore = sc; }
    }
    return best;
  }

  function makePlan(p) {
    const t = targets(p);
    const used = new Set();
    const plan = [];
    for (let d = 0; d < 7; d++) {
      const day = makeDay(p, t, used);
      SLOTS.forEach(s => day[s] && used.add(day[s].id));
      plan.push(day);
    }
    return plan;
  }

  function swapMeal(d, slot) {
    const p = state.profile, t = targets(p), day = state.plan[d];
    const inWeek = new Set(state.plan.flatMap(x => SLOTS.map(s => x[s] && x[s].id)));
    const others = SLOTS.filter(s => s !== slot && day[s]).reduce((sum, s) => sum + BY_ID[day[s].id].calories * day[s].s, 0);
    const othersP = SLOTS.filter(s => s !== slot && day[s]).reduce((sum, s) => sum + BY_ID[day[s].id].protein * day[s].s, 0);
    const want = Math.max(t.kcal * 0.08, t.kcal - others);
    let cands = pool(slot, p).filter(r => !inWeek.has(r.id));
    if (!cands.length) cands = pool(slot, p).filter(r => !day[slot] || r.id !== day[slot].id);
    if (!cands.length) return;
    const ranked = cands.map(r => {
      const s = bestScale(r, want);
      const sc = Math.abs(r.calories * s - want) / t.kcal * 100 + Math.max(0, t.protein - othersP - r.protein * s) * 0.5;
      return { r, s, sc: sc + rnd() * 6 };
    }).sort((a, b) => a.sc - b.sc);
    const top = ranked[0];
    day[slot] = { id: top.r.id, s: top.s };
    save(); renderPlan();
  }

  // ---------- rendering ----------
  function fmtServ(s) { return s === 1 ? '1 serving' : s + ' servings'; }

  function renderTargets() {
    const t = targets(state.profile), p = state.profile;
    const avg = state.plan.map(dayTotals).reduce((a, x) => ({ k: a.k + x.kcal / 7, p: a.p + x.protein / 7 }), { k: 0, p: 0 });
    $('#targets').innerHTML =
      `<div class="pill">Daily target<b>${t.kcal} kcal</b></div>` +
      `<div class="pill">Protein target<b>${t.protein} g</b></div>` +
      `<div class="pill">This plan averages<b>${Math.round(avg.k)} kcal · ${Math.round(avg.p)} g</b></div>` +
      `<div class="pill">Profile<b>${p.sex === 'f' ? 'F' : 'M'}, ${p.lb} lb, ${p.ft}'${p.inch}"</b></div>`;
  }

  function renderChips() {
    $('#dayChips').innerHTML = DAYS.map((d, i) =>
      `<button class="chip ${i === currentDay ? 'active' : ''}" data-day="${i}">${d.slice(0, 3)}<small>${Math.round(dayTotals(state.plan[i]).protein)} g</small></button>`).join('');
  }

  function mealCard(d, slot) {
    const m = state.plan[d][slot];
    if (!m) return `<div class="meal"><div class="body"><div class="slot">${SLOT_LABEL[slot]}</div><div class="empty">Not enough recipes match your food rules for this meal yet.</div></div></div>`;
    const r = BY_ID[m.id], s = m.s;
    const tags = [r.vegetarian ? 'vegetarian' : r.meat.join(', '), r.dairy ? '' : 'dairy-free', r.egg ? '' : 'egg-free'].filter(Boolean);
    const meta = [r.source, r.minutes ? r.minutes + ' min' : '', r.rating ? '★ ' + r.rating.toFixed(1) + (r.ratings ? ' (' + r.ratings + ')' : '') : ''].filter(Boolean).join(' · ');
    return `<article class="meal">
      ${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ''}
      <div class="body">
        <div class="slot">${SLOT_LABEL[slot]} · ${fmtServ(s)}</div>
        <h3><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></h3>
        <div class="meta">${esc(meta)}</div>
        <div class="macros">
          <span>${Math.round(r.calories * s)} kcal</span>
          <span class="p">${Math.round(r.protein * s)} g protein</span>
          ${r.carbs != null ? `<span>${Math.round(r.carbs * s)} g carbs</span>` : ''}
          ${r.fat != null ? `<span>${Math.round(r.fat * s)} g fat</span>` : ''}
        </div>
        <div class="tags">${tags.map(x => `<span>${esc(x)}</span>`).join('')}</div>
        <div class="btns"><button data-swap="${slot}">🔀 Swap</button><a href="${esc(r.url)}" target="_blank" rel="noopener">Recipe ↗</a></div>
      </div></article>`;
  }

  function renderDay() {
    const t = targets(state.profile), x = dayTotals(state.plan[currentDay]);
    const pc = x.protein >= t.protein * 0.95 ? 'good' : 'low';
    const kc = Math.abs(x.kcal - t.kcal) <= t.kcal * 0.08 ? 'good' : 'low';
    $('#day').innerHTML =
      `<div class="daybar" style="grid-column:1/-1">
         <div><b>${DAYS[currentDay]}</b></div>
         <div>Calories <b class="${kc}">${Math.round(x.kcal)}</b> / ${t.kcal}</div>
         <div>Protein <b class="${pc}">${Math.round(x.protein)} g</b> / ${t.protein} g</div>
         <div>Carbs <b>${Math.round(x.carbs)} g</b></div><div>Fat <b>${Math.round(x.fat)} g</b></div>
       </div>` + SLOTS.map(s => mealCard(currentDay, s)).join('');
  }

  function renderWeek() {
    const rows = state.plan.map((day, i) => {
      const x = dayTotals(day);
      return `<tr><td>${DAYS[i]}</td>${SLOTS.map(s => `<td>${day[s] ? esc(BY_ID[day[s].id].title) : '—'}</td>`).join('')}<td>${Math.round(x.kcal)}</td><td>${Math.round(x.protein)} g</td></tr>`;
    }).join('');
    $('#week').innerHTML = `<h2>Whole week</h2><table><tr><th>Day</th>${SLOTS.map(s => `<th>${SLOT_LABEL[s]}</th>`).join('')}<th>kcal</th><th>Protein</th></tr>${rows}</table>`;
  }

  function renderPlan() { renderTargets(); renderChips(); renderDay(); renderWeek(); renderGrocery(); }

  function renderGrocery() {
    const seen = new Set(), recipes = [];
    state.plan.forEach(day => SLOTS.forEach(s => {
      if (day[s] && !seen.has(day[s].id)) { seen.add(day[s].id); recipes.push(BY_ID[day[s].id]); }
    }));
    $('#grocery').innerHTML = recipes.map(r => `
      <details class="recipe"><summary>${esc(r.title)} <span class="sm">· makes ${r.servings || '?'} servings · <a href="${esc(r.url)}" target="_blank" rel="noopener">recipe ↗</a></span></summary>
      <ul>${r.ingredients.map((ing, i) => {
        const k = r.id + '|' + i, done = state.checked[k];
        return `<li class="${done ? 'done' : ''}"><label><input type="checkbox" data-k="${esc(k)}" ${done ? 'checked' : ''}> ${esc(ing)}</label></li>`;
      }).join('')}</ul></details>`).join('') || '<p class="note">No plan yet.</p>';
  }

  // ---------- profile form ----------
  function fillForm() {
    const f = $('#profileForm'), p = state.profile;
    ['sex', 'age', 'lb', 'ft', 'inch', 'activity', 'goal'].forEach(n => { f.elements[n].value = p[n]; });
    ['vegetarian', 'dairyFree', 'eggFree'].forEach(n => { f.elements[n].checked = !!p[n]; });
  }
  function readForm() {
    const f = $('#profileForm').elements;
    return {
      sex: f.sex.value, age: +f.age.value, lb: +f.lb.value, ft: +f.ft.value, inch: +f.inch.value,
      activity: +f.activity.value, goal: f.goal.value,
      vegetarian: f.vegetarian.checked, dairyFree: f.dairyFree.checked, eggFree: f.eggFree.checked,
    };
  }

  // ---------- export ----------
  function downloadCSV() {
    const rows = [['Day', 'Meal', 'Recipe', 'Servings', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Source', 'Link']];
    state.plan.forEach((day, i) => SLOTS.forEach(s => {
      const m = day[s]; if (!m) return;
      const r = BY_ID[m.id];
      rows.push([DAYS[i], SLOT_LABEL[s], r.title, m.s, Math.round(r.calories * m.s), Math.round(r.protein * m.s),
        r.carbs != null ? Math.round(r.carbs * m.s) : '', r.fat != null ? Math.round(r.fat * m.s) : '', r.source, r.url]);
    }));
    const csv = '\ufeff' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'meal-plan.csv'; a.click();
  }

  // ---------- explore (TheMealDB) ----------
  const BAD = /\b(pork|bacon|ham|prosciutto|pancetta|sausage|chorizo|pepperoni|salami|lard|gelatin|gelatine|wine|beer|vodka|rum|bourbon|whiskey|whisky|brandy|cognac|sherry|marsala|vermouth|liqueur|mirin|sake|stout|ale|cider|fish|salmon|tuna|cod|shrimp|prawn|prawns|anchovy|anchovies|tilapia|crab|lobster|scallops?|clams?|mussels?|oysters?|sardines?|mackerel|halibut|trout|haddock|squid|seafood|worcestershire|fish sauce|black pudding)\b/i;
  const exploreCache = {};
  async function loadExplore(cat) {
    const box = $('#explore');
    box.innerHTML = '<p class="note">Loading…</p>';
    try {
      if (!exploreCache[cat]) {
        const list = (await (await fetch('https://www.themealdb.com/api/json/v1/1/filter.php?c=' + encodeURIComponent(cat))).json()).meals || [];
        const full = await Promise.all(list.slice(0, 36).map(m =>
          fetch('https://www.themealdb.com/api/json/v1/1/lookup.php?i=' + m.idMeal).then(r => r.json()).then(j => j.meals[0]).catch(() => null)));
        exploreCache[cat] = full.filter(Boolean).filter(m => {
          const ing = []; for (let i = 1; i <= 20; i++) if (m['strIngredient' + i]) ing.push(m['strIngredient' + i]);
          m._ing = ing;
          return !BAD.test(m.strMeal + ' ' + ing.join(' ') + ' ' + (m.strInstructions || '').slice(0, 2000).replace(/wine vinegar/gi, ''));
        });
      }
      const meals = exploreCache[cat];
      box.innerHTML = meals.map(m => `
        <article class="meal"><img src="${esc(m.strMealThumb)}/preview" alt="" loading="lazy">
          <div class="body"><div class="slot">${esc(m.strArea || '')} · ${esc(m.strCategory || '')}</div>
          <h3>${esc(m.strMeal)}</h3>
          <div class="meta">${m._ing.length} ingredients · TheMealDB</div>
          <div class="btns"><a href="${esc(m.strSource || 'https://www.themealdb.com/meal/' + m.idMeal)}" target="_blank" rel="noopener">Recipe ↗</a>${m.strYoutube ? `<a href="${esc(m.strYoutube)}" target="_blank" rel="noopener" style="background:#fff;color:var(--green-dark)">Video ▶</a>` : ''}</div>
          </div></article>`).join('') || '<p class="note">Nothing found.</p>';
    } catch (e) {
      box.innerHTML = '<p class="note">Could not reach TheMealDB (are you offline?).</p>';
    }
  }

  // ---------- events ----------
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'explore' && !$('#explore').children.length) loadExplore($('#mdbCat').value);
    window.scrollTo(0, 0);
  });
  $('#dayChips').addEventListener('click', e => {
    const b = e.target.closest('[data-day]'); if (!b) return;
    currentDay = +b.dataset.day; renderChips(); renderDay();
  });
  $('#day').addEventListener('click', e => {
    const b = e.target.closest('[data-swap]'); if (b) swapMeal(currentDay, b.dataset.swap);
  });
  $('#regen').addEventListener('click', () => { state.plan = makePlan(state.profile); state.checked = {}; save(); renderPlan(); });
  $('#csv').addEventListener('click', downloadCSV);
  $('#print').addEventListener('click', () => window.print());
  $('#share').addEventListener('click', async () => {
    const link = shareLink();
    try {
      if (navigator.share) await navigator.share({ title: 'My Beans for Been meal plan', url: link });
      else { await navigator.clipboard.writeText(link); alert('Link copied! Anyone who opens it sees this exact plan.'); }
    } catch (e) { prompt('Copy this link:', link); }
  });
  $('#grocery').addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.k; if (!k) return;
    if (e.target.checked) state.checked[k] = 1; else delete state.checked[k];
    e.target.closest('li').classList.toggle('done', e.target.checked); save();
  });
  $('#copyList').addEventListener('click', async () => {
    const seen = new Set(), lines = [];
    state.plan.forEach(day => SLOTS.forEach(s => {
      const m = day[s]; if (!m || seen.has(m.id)) return; seen.add(m.id);
      const r = BY_ID[m.id];
      const items = r.ingredients.filter((_, i) => !state.checked[r.id + '|' + i]);
      if (items.length) lines.push(r.title + '\n' + items.map(x => '  - ' + x).join('\n'));
    }));
    try { await navigator.clipboard.writeText(lines.join('\n\n')); alert('Copied!'); } catch (e) { prompt('Copy:', lines.join('\n\n')); }
  });
  $('#mdbCat').addEventListener('change', e => loadExplore(e.target.value));
  $('#profileForm').addEventListener('submit', e => {
    e.preventDefault();
    state.profile = readForm(); state.plan = makePlan(state.profile); state.checked = {};
    save(); renderPlan();
    document.querySelector('[data-tab="plan"]').click();
  });
  $('#resetProfile').addEventListener('click', () => { state.profile = { ...DEFAULT_PROFILE }; fillForm(); });

  // ---------- start ----------
  $('#stats').textContent = RECIPES.length + ' real recipes';
  state = load();
  fillForm(); save(); renderPlan();
})();
