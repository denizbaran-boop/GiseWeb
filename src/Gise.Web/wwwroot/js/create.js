/* Yeni Etkinlik: live preview card, dynamic ticket tiers, client validation, "AI ile Doldur" (POST /api/organizer/copy). */
(function () {
  const { $, $$, api, card, validateForm, setError, busy, toast } = G;
  const form = $("#cf"); if (!form) return;
  const box = $("#tierBox"), tpl = $("#tierTpl"), addBtn = $("#addTier");
  const MAX_TIERS = 5;
  let uploadUrl = null;

  const val = id => (form.querySelector(`#${id}`)?.value || "").trim();
  const MON = ["OCA", "ŞUB", "MAR", "NİS", "MAY", "HAZ", "TEM", "AĞU", "EYL", "EKİ", "KAS", "ARA"];
  const DAY = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
  const MONS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

  function preview() {
    const d = val("Date") ? new Date(val("Date") + "T" + (val("Time") || "20:00")) : new Date(Date.now() + 14 * 864e5);
    const prices = $$("[data-f=price]", box).map(i => +i.value.replace(/\D/g, "")).filter(n => n > 0);
    const caps = $$("[data-f=cap]", box).map(i => +i.value.replace(/\D/g, "")).filter(n => n > 0);
    const picked = form.querySelector('input[name="CoverPreset"]:checked');
    const cover = uploadUrl || picked?.dataset.src || `/img/covers/${picked?.value || 1}.jpg`;
    const html = card({
      url: "#", title: val("Title") || "Etkinlik adı", venue: val("Venue") || "Mekân", district: val("District") || "İlçe",
      category: val("Category"), cover, dayNum: d.getDate(), month: MON[d.getMonth()],
      shortDate: `${DAY[d.getDay()]}, ${d.getDate()} ${MONS[d.getMonth()]} · ${val("Time") || "20:00"}`,
      priceFrom: prices.length ? Math.min(...prices) : 0, left: caps.reduce((a, b) => a + b, 0) || 999
    });
    $("#pv").innerHTML = html.replace('href="#"', 'href="#" tabindex="-1" aria-hidden="true"');
  }

  /** Keeps Tiers[i].Name / Tiers[i].Price / Tiers[i].Capacity indexes continuous so model binding works. */
  function reindex() {
    const rows = $$("[data-row]", box);
    rows.forEach((row, i) => {
      for (const input of $$("input", row)) {
        const prop = input.dataset.n || input.name.split(".").pop();
        input.dataset.n = prop;
        input.name = `Tiers[${i}].${prop}`;
        input.id = `Tiers_${i}__${prop}`;
        if (input.type === "hidden") continue;
        const label = input.closest(".field").querySelector("label"); if (label) label.htmlFor = input.id;
        const err = input.closest(".field").querySelector("[data-valmsg-for]"); if (err) err.dataset.valmsgFor = input.name;
      }
      $('[data-act="rmTier"]', row).disabled = rows.length < 2;
    });
    addBtn.hidden = rows.length >= MAX_TIERS;
  }

  form.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.f === "price" || t.dataset.f === "cap") t.value = t.value.replace(/\D/g, "").slice(0, 6);
    preview();
  });
  form.addEventListener("change", e => {
    if (e.target.name === "CoverPreset") { uploadUrl = null; $("#CoverUpload").value = ""; preview(); }
    if (e.target.id === "CoverUpload") {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 3 * 1024 * 1024) { setError(e.target, "Kapak görseli en fazla 3 MB olabilir."); e.target.value = ""; return; }
      if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) { setError(e.target, "Kapak görseli JPG, PNG ya da WEBP olmalı."); e.target.value = ""; return; }
      setError(e.target, "");
      uploadUrl = URL.createObjectURL(f);
      $$('input[name="CoverPreset"]', form).forEach(r => r.checked = false);
      preview();
    }
  });

  form.addEventListener("click", async e => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "addTier") {
      const row = tpl.content.firstElementChild.cloneNode(true);
      box.insertBefore(row, addBtn); reindex(); $("input", row).focus();
    }
    if (a.dataset.act === "rmTier") { a.closest("[data-row]").remove(); reindex(); preview(); }
    if (a.dataset.act === "aiCopy") aiCopy(a);
  });

  // Every save (draft, publish or edit) is validated the same way here and again on the server.
  form.addEventListener("submit", e => {
    if (!validateForm(form)) {
      e.preventDefault();
      const s = $("#cErr"); s.innerHTML = "<span>Kaydetmeden önce işaretli alanları düzelt.</span>"; s.classList.add("show");
      return;
    }
    // A disabled submit button is not posted, so carry its Intent value in a hidden field first.
    if (e.submitter?.name) { const h = document.createElement("input"); h.type = "hidden"; h.name = e.submitter.name; h.value = e.submitter.value; form.appendChild(h); }
    busy(e.submitter, true, e.submitter?.dataset.intent === "publish" ? "Yayınlanıyor…" : "Kaydediliyor…");
  });

  // FR-07 / NFR-05: AI copy with a visible loading state and graceful failure.
  const acceptAge = $("#acceptAge");
  const selected = new Set($("#Id") || $("#cErr.validation-summary-errors") ? ["Category", "AgeLimit"] : []);
  for (const id of ["Category", "AgeLimit"]) {
    $("#" + id).addEventListener("change", () => {
      selected.add(id);
      acceptAge.hidden = true;
    });
  }
  for (const id of ["Title", "Venue", "Artist"]) {
    $("#" + id).addEventListener("input", () => { acceptAge.hidden = true; });
  }
  acceptAge.onclick = () => {
    $("#AgeLimit").value = acceptAge.dataset.age;
    $("#AgeLimit").dispatchEvent(new Event("change", { bubbles: true }));
    $("#aiNote").textContent = "Yaş seçimi güncellendi. Yayınlamadan önce giriş koşullarını doğrula.";
  };

  async function aiCopy(btn) {
    const title = $("#Title");
    const artist = val("Artist"), venue = val("Venue");
    if (val("Title").length < 3 && !(artist && venue)) {
      setError(title, "Etkinlik adını veya sanatçı ve mekânı birlikte gir."); title.focus(); return;
    }
    acceptAge.hidden = true;
    const fields = ["Artist", "Venue", "Title", "Category", "AgeLimit", "Tags"];
    const initial = fields.map(val);
    const desc = $("#Description"), before = desc.value, tagsBefore = $("#Tags").value;
    busy(btn, true, "Yazılıyor…");
    const note = $("#aiNote");
    try {
      const r = await api("/api/organizer/copy", {
        method: "POST", timeout: 8000,
        body: { title: val("Title") || null, artist, venue,
          category: selected.has("Category") ? val("Category") : null,
          ageLimit: selected.has("AgeLimit") ? val("AgeLimit") : null }
      });
      if (desc.value !== before || fields.some((field, i) => val(field) !== initial[i])) {
        note.hidden = false;
        note.textContent = "Formu değiştirdiğin için taslak uygulanmadı. Yeniden deneyebilirsin.";
        return;
      }
      if (r.source !== "llm" && before.trim()) {
        note.hidden = false;
        note.textContent = "AI yanıtı alınamadı. Mevcut açıklaman korundu.";
        return;
      }
      const copy = r.description + "\n\n" + r.rules;
      desc.value = copy;
      if (!tagsBefore.trim() || tagsBefore === $("#Tags").dataset.generated) {
        $("#Tags").value = $("#Tags").dataset.generated = r.tags;
      }
      const previousCategory = val("Category");
      if (!selected.has("Category") && r.category && Array.from($("#Category").options).some(o => o.value === r.category)) {
        $("#Category").value = r.category;
        preview();
      }
      if (!selected.has("AgeLimit") && r.ageSuggestion && r.ageSuggestion !== val("AgeLimit")) {
        acceptAge.dataset.age = r.ageSuggestion;
        acceptAge.textContent = "Önerilen yaş sınırını uygula (" + r.ageSuggestion + ")";
        acceptAge.hidden = false;
      }
      setError(desc, "");
      note.hidden = false;
      note.textContent = (r.source === "llm" ? "AI taslağı hazır. " : "AI yanıtı alınamadı. Yerel şablon kullanıldı. ") +
        (r.category ? "Kategori: " + r.category + ". " : "Kategoriyi seç. ") +
        (r.ageSuggestion && !selected.has("AgeLimit") ? "Yaş önerisi: " + r.ageSuggestion + ". " : "") +
        "Yaş sınırını ve giriş koşullarını mekânla doğrula. Tüm alanları düzenleyebilirsin.";
      desc.animate([{ background: "var(--accent-soft)" }, { background: "transparent" }], { duration: 900 });
      if (before.trim()) toast("Açıklama güncellendi.", () => {
        if (desc.value !== copy) return;
        desc.value = before;
        if ($("#Tags").value === r.tags) $("#Tags").value = $("#Tags").dataset.generated = tagsBefore;
        if (!selected.has("Category")) $("#Category").value = previousCategory;
        acceptAge.hidden = true;
        preview();
      });
    } catch (err) {
      note.hidden = false;
      note.textContent = "AI şu an yanıt vermiyor; açıklamayı kendin yazabilirsin. (" + err.message + ")";
      toast("AI metni alınamadı; formu doldurmaya devam edebilirsin.", null, "bad");
    } finally { busy(btn, false); }
  }

  reindex(); preview();
  // Server-side validation errors from a failed post: show the summary box.
  const summary = $("#cErr.validation-summary-errors");
  if (summary) { summary.classList.add("show"); summary.scrollIntoView({ block: "center" }); }
})();
