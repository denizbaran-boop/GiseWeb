/* Keşfet: filters call GET /api/events and re-render the grid without reloading the page. */
(function () {
  const { $, $$, api, card, debounce, ic, esc } = G;
  const form = $("#filters"), grid = $("#grid"), count = $("#count"), q = $("#q"), sort = $("#sort"), cat = $("#kategori");
  if (!form) return;
  let seq = 0;
  const facets = $$("[data-filter]", form);
  const menu = $("#filterMenu"), badge = $("#filterCount"), menuFacets = $$("[data-filter]", menu);

  async function load() {
    const id = ++seq;
    const active = menuFacets.filter(input => input.value.trim()).length;
    badge.textContent = active; badge.hidden = !active;
    const params = new URLSearchParams();
    if (q.value.trim()) params.set("q", q.value.trim());
    if (cat.value) params.set("category", cat.value);
    if (sort.value !== "date") params.set("sort", sort.value);
    facets.forEach(input => { if (input.value.trim()) params.set(input.dataset.filter, input.value.trim()); });

    let problem = "";
    if (params.get("from") && params.get("to") && params.get("from") > params.get("to"))
      problem = "Başlangıç tarihi bitiş tarihinden sonra olamaz.";
    if (params.has("minPrice") && params.has("maxPrice") && +params.get("minPrice") > +params.get("maxPrice"))
      problem = "En düşük fiyat en yüksek fiyatı aşamaz.";
    if (menuFacets.some(input => !input.validity.valid)) problem = "Tarihleri kontrol et ve fiyatları pozitif tam sayı veya sıfır olarak gir.";
    $("#filterError").textContent = problem;
    $("#filterError").hidden = !problem;
    if (problem) {
      grid.setAttribute("aria-busy", "false");
      count.textContent = "Filtreleri kontrol et";
      grid.replaceChildren();
      return;
    }

    // Keep the address bar shareable (same Turkish names the server understands).
    const pretty = new URLSearchParams();
    if (params.get("q")) pretty.set("q", params.get("q"));
    if (cat.value) pretty.set("kategori", cat.value);
    if (sort.value !== "date") pretty.set("sirala", sort.value);
    facets.forEach(input => { if (params.has(input.dataset.filter)) pretty.set(input.name, params.get(input.dataset.filter)); });
    history.replaceState(null, "", "/" + (pretty.toString() ? "?" + pretty : ""));

    const featured = $("#featured"); if (featured) featured.hidden = !!(params.get("q") || cat.value || facets.some(input => input.value.trim()));
    const recs = $("#recs"); if (recs) recs.hidden = !!(params.get("q") || cat.value || facets.some(input => input.value.trim()));
    grid.setAttribute("aria-busy", "true");
    try {
      const list = await api("/api/events?" + params);
      if (id !== seq) return; // a newer request already answered
      count.textContent = `${list.length} etkinlik`;
      grid.innerHTML = list.length ? list.map(card).join("") :
        `<div class="empty">${ic("search")}<p class="headline">Eşleşen etkinlik yok</p><p class="subhead">Başka bir kelime dene ya da filtreleri kaldır.</p><button class="btn btn-gray" type="button" data-act="clearFilters">Filtreleri Temizle</button></div>`;
    } catch (err) {
      if (id !== seq) return;
      grid.innerHTML = `<div class="empty">${ic("info")}<p class="headline">Etkinlikler yüklenemedi</p><p class="subhead">${esc(err.message)}</p><button class="btn btn-gray" type="button" data-act="retry">Tekrar Dene</button></div>`;
    } finally {
      if (id === seq) grid.setAttribute("aria-busy", "false");
    }
  }

  const loadSoon = debounce(load, 250);
  q.addEventListener("input", loadSoon);
  sort.addEventListener("change", load);
  facets.forEach(input => input.addEventListener(input.type === "text" || input.type === "number" ? "input" : "change", loadSoon));
  const track = $("#recommendations");
  if (track) { // arrows only when there is something to scroll to
    const controls = $(".recs-controls");
    new ResizeObserver(() => { controls.hidden = track.scrollWidth <= track.clientWidth + 1; }).observe(track);
  }
  $$("[data-recs]").forEach(button => button.addEventListener("click", () => {
    const width = track.firstElementChild?.getBoundingClientRect().width ?? track.clientWidth;
    track.scrollBy({ left: Number(button.dataset.recs) * (width + 24), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
  form.addEventListener("submit", e => { e.preventDefault(); menu.open = false; load(); });
  document.addEventListener("pointerdown", e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  menu.addEventListener("keydown", e => { if (e.key === "Escape" && menu.open) { menu.open = false; $("summary", menu).focus(); } });

  document.addEventListener("click", e => {
    const chip = e.target.closest(".chip[data-cat]");
    if (chip) {
      e.preventDefault();
      cat.value = chip.dataset.cat;
      $$(".chip[data-cat]").forEach(c => c.setAttribute("aria-current", String(c === chip)));
      load();
      return;
    }
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "clearFilters") {
      e.preventDefault();
      q.value = ""; cat.value = ""; sort.value = "date"; facets.forEach(input => { input.value = ""; });
      $$(".chip[data-cat]").forEach(c => c.setAttribute("aria-current", String(c.dataset.cat === "")));
      load();
    }
    if (a.dataset.act === "clearFacets") { menuFacets.forEach(input => { input.value = ""; }); load(); }
    if (a.dataset.act === "retry") load();
  });
})();
