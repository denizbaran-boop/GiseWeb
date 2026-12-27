/* Gişe Asistan: OpenRouter selects a catalog intent. Only live Gişe records supply facts and actions. */
(function () {
  const { $, api, esc, tl, ic, spring, REDUCED, toast } = G;
  const root = $("#ai-root"); if (!root) return;
  const canPurchase = !["admin", "organizer"].includes(document.body.dataset.role);
  const KEY = "gise-ai-v3-" + root.dataset.owner;
  let generation = 0;
  let busy = false;
  let EVENTS = null;
  const S = (() => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  S.chat = (S.chat || []).filter(m => !m.typing); S.ctx = S.ctx || { lastIds: [] }; S.open = !!S.open;
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ chat: S.chat.slice(-40), ctx: S.ctx, open: S.open })); } catch { } };

  async function loadEvents(refresh = false) {
    if (EVENTS && !refresh) return EVENTS;
    const list = await api("/api/events");
    EVENTS = list.map(e => {
      const tam = e.tiers.find(t => /^tam$/i.test(t.name)) || e.tiers.slice().sort((a, b) => a.price - b.price)[0];
      const ogr = e.tiers.find(t => /öğrenci|ogrenci|student/i.test(t.name)) || null;
      return { id: e.id, title: e.title, cat: e.category, venue: e.venue, district: e.district, city: e.city, date: e.date, time: e.time, doors: e.doors, price: e.priceFrom, left: e.left, age: e.ageLimit, cover: e.cover, url: e.url, shortDate: e.shortDate, longDate: e.longDate, tiers: e.tiers, tam, ogr };
    });
    return EVENTS;
  }
  const ev = id => (EVENTS || []).find(e => e.id === +id);
  const d = e => new Date(e.date + "T" + (e.time || "20:00"));

  const DIST = { "KüçükÇiftlik Park": 8, "Salon İKSV": 11, "Maximum Uniq Hall": 1, "Moda Sahnesi": 22, "Haliç Kongre Merkezi": 13, "Kadıköy Rıhtım": 20, "Zorlu PSM": 6, "Sinan Erdem Spor Salonu": 26, "Bostancı Gösteri Merkezi": 27, "Maslak Bilim Merkezi": 1, "Galata Rıhtımı": 13, "Cemal Reşit Rey": 12 };
  const DISTRICT = { "Sarıyer": 5, "Beşiktaş": 9, "Şişli": 10, "Kağıthane": 11, "Beyoğlu": 13,
    "Eyüpsultan": 16, "Fatih": 18, "Üsküdar": 18, "Kadıköy": 23, "Ataşehir": 24, "Bakırköy": 28, "Maltepe": 30 };
  const distOf = e => e.city === "İstanbul" ? (DIST[e.venue] ?? DISTRICT[e.district]) : undefined;
  const TRW = new Set("ve bir var mı mi mu mü en hangi hangileri yakın yakınımdaki yakındaki bilet bileti konser konserler bu hafta sonu ucuz öğrenci için ne nerede alalım al alayım olsun tiyatro komedi çocuk aile ay kasım aralık ocak şubat merhaba selam göster istiyorum lazım kaçta saat kapı tam olanı olan şu o cumartesi pazar yarın bugün etkinlik etkinlikler fiyat kaç yok gibi".split(" "));
  const ENW = new Set("the any is are what where near nearest nearby me show shows concert concerts ticket tickets cheap cheapest student this weekend week month jazz comedy for in i i'm im want find buy hello hi please with under one a an of to do does bring id when time door doors how much price get book".split(" "));
  function detectLang(text) {
    const t = text.toLocaleLowerCase("tr-TR"), toks = t.split(/[^a-zçğıöşü0-9']+/).filter(Boolean);
    let tr = (t.match(/[çğışöü]/g) || []).length * 1.5, en = 0;
    toks.forEach(k => { if (TRW.has(k)) tr++; if (ENW.has(k)) en++; });
    return en > tr ? "en" : "tr";
  }
  const aiTokens = text => { const t = text.toLocaleLowerCase("tr-TR"); return { t, toks: t.split(/[^a-zçğıöşü0-9₺]+/).filter(Boolean) }; };
  const hasW = ({ t, toks }, ...ws) => ws.some(w => w.includes(" ") ? t.includes(w) : toks.some(k => k === w || (w.length >= 4 && k.startsWith(w))));
  const day0 = x => { x = new Date(x); x.setHours(0, 0, 0, 0); return x; };
  const addD = (x, n) => { x = new Date(x); x.setDate(x.getDate() + n); return x; };
  const enDate = e => d(e).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " · " + e.time;
  const enLong = e => d(e).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const CATW = [["Konser", ["konser", "concert", "müzik", "music", "gig", "canlı"]], ["Klasik", ["klasik", "classical", "senfoni", "symphon", "orkestra", "orchestra", "opera", "gala"]], ["Tiyatro", ["tiyatro", "theat", "play"]], ["Komedi", ["komedi", "comedy", "stand", "standup", "güldür", "funny"]], ["Festival", ["festival", "yemek", "food", "lezzet"]], ["Spor", ["spor", "sport", "basket", "maç", "match"]], ["Atölye", ["atölye", "workshop", "fotoğraf", "photo", "kurs"]], ["Konferans", ["konferans", "conference", "zirve", "summit", "yapay", "teknoloji", "tech"]], ["Aile", ["aile", "family", "çocuk", "kid", "child", "bilim", "science"]]];
  const TITLEW = [["Caz", ["caz", "jazz"]], ["Elektronik", ["elektronik", "electronic", "dj", "techno", "tekno"]], ["Akustik", ["akustik", "acoustic", "indie"]], ["Rock", ["rock"]], ["Film", ["film", "movie", "sinema", "cinema"]], ["Hamlet", ["hamlet", "shakespeare"]], ["Derbi", ["derbi", "derby"]], ["Uzay", ["uzay", "space", "roket", "rocket"]], ["Yılbaşı", ["yılbaşı", "new year"]]];
  const MONTHS = [["ocak", "january"], ["şubat", "february"], ["mart", "march"], ["nisan", "april"], ["mayıs", "may"], ["haziran", "june"], ["temmuz", "july"], ["ağustos", "august"], ["eylül", "september"], ["ekim", "october"], ["kasım", "november"], ["aralık", "december"]];

  function resolveEvent(q, ctx) {
    const ids = ctx.lastIds || [];
    const ord = ordinal(q);
    if (ord >= 0 && ids[ord]) return ev(ids[ord]);
    let cand = [];
    TITLEW.forEach(([k, ws]) => { if (hasW(q, ...ws)) cand.push(...EVENTS.filter(e => e.title.includes(k))); });
    if (!cand.length) {
      const stop = new Set(["konser", "etkinlik", "bilet", "gecesi", "gece", "için", "olan", "olanı", "event", "show", "ticket", "tickets"]);
      EVENTS.forEach(e => { const words = e.title.toLocaleLowerCase("tr-TR").split(/[^a-zçğıöşü]+/).filter(w => w.length >= 4 && !stop.has(w)); if (words.some(w => q.toks.some(k => k.length >= 4 && (k.startsWith(w.slice(0, 5)) || w.startsWith(k.slice(0, 5)))))) cand.push(e); });
    }
    cand = [...new Set(cand)];
    if (cand.length > 1 && ids.length) { const inCtx = cand.filter(e => ids.includes(e.id)); if (inCtx.length) cand = inCtx; }
    if (cand.length) return cand.sort((a, b) => d(a) - d(b))[0];
    if (ctx.focusId) return ev(ctx.focusId);
    if (ids.length === 1) return ev(ids[0]);
    return null;
  }

  // Fixed replies also keep an unavailable provider and out-of-scope prompts inside Gişe.
  const help = {
    scope: ["Gişe’de etkinlik bulma, bilet, ödeme ve iade konularında yardımcı olabilirim. Hangi etkinlikle ilgileniyorsun?", "I can help with Gişe events, tickets, payment and refunds. Which event interests you?"],
    private: ["Güvenliğin için kart, şifre, bilet kodu veya iletişim bilgisi paylaşma. Sorunu bu bilgiler olmadan yaz.", "Please remove passwords, card details, ticket codes and contact information."],
    clarify: ["Hangi etkinliği kastediyorsun? Adını veya listedeki sırasını yazabilirsin.", "Which event do you mean? Give its name or position in the list."],
    none: ["Bu kriterlere uyan etkinlik bulamadım. Tarihi veya bütçeyi değiştirelim mi?", "No matches. Would you like to change the date or budget?"],
    tickets: ["Profil → Biletlerim bölümünde Bileti Göster ile QR kodunu açabilir veya PDF İndir ile biletini kaydedebilirsin.", "Open Profile → My Tickets to show the QR code or download a PDF."],
    refund: ["Profil → Biletlerim bölümünde kullanılmamış bileti seç ve İptal Et’e bas. İade süresini organizatör belirler. İşlem demo iadesidir.", "Choose an unused ticket in Profile → My Tickets and select Cancel within the organizer’s refund window. Refunds are simulated."],
    payment: ["Bilet türünü ve adedi seçip Bilet Al’a bas. Ödeme için 10 dakikan var. Yalnızca demo kartı kullan, bilgileri sohbete yazma.", "Select a tier and quantity, then start checkout. Your hold lasts 10 minutes. Use only a test card in the checkout form."],
    account: ["Giriş Yap veya Hesap Oluştur ile başlayabilirsin. Hesap bilgilerini Profil → Ayarlar üzerinden düzenleyebilirsin.", "Sign in or create an account, then open Profile → Settings."],
    organize: ["Organizatör hesabıyla Oluştur’u aç. Mekân, tarih, bilet türleri ve kontenjanı gir. AI ile Doldur’a bas, taslağı gözden geçir ve Yayınla’yı seç.", "Use Create with an organizer account. Add venue, date, tiers and capacity, review the copy, then publish."],
    help: ["Etkinlik, bilet ve iade konusunda yardımcı olabilirim. Örneğin “İstanbul’da 500 TL altı konserler” yazabilirsin.", "Ask about events, tickets or refunds. Try “Concerts under 500 TL in Istanbul”."]
  };
  const answer = (intent, lang) => ({ lang, html: help[intent][lang === "en" ? 1 : 0] });
  const ordinal = q => [["ilk", "first", "birinci", "ilki"], ["ikinci", "ikinciyi", "second", "ikincisi"], ["üçüncü", "third", "üçüncüsü"]].findIndex(ws => hasW(q, ...ws));

  function reply(text, plan) {
    const lang = plan?.language || detectLang(text), tr = lang === "tr", q = aiTokens(text), ctx = S.ctx;
    // When the chat endpoint is unavailable, reuse the signed-in home page's own results.
    if (!plan && /^(bana g[öo]re [öo]ner|bana [öo]ner|recommend something for me)[!?.]*$/i.test(text.trim())) {
      const picks = Array.from(document.querySelectorAll("#recommendations a[href^='/etkinlik/']"))
        .map(a => Number(a.pathname.split("/").pop())).filter(id => ev(id)?.left > 0);
      const ids = picks.length ? picks : EVENTS.filter(e => e.left > 0).map(e => e.id);
      plan = { intent: picks.length ? "personal" : "explore", ids: ids.slice(0, 3) };
    }
    if (plan?.intent === "personal" || plan?.intent === "explore") {
      ctx.lastIds = plan.ids.filter(id => ev(id)?.left > 0);
      ctx.focusId = ctx.lastIds.length === 1 ? ctx.lastIds[0] : null;
      if (!ctx.lastIds.length) return answer("none", lang);
      if (plan.intent === "personal") {
        const topics = plan.reasons?.map(esc).join(", ");
        const intro = tr ? "İlgi alanların ve bilet geçmişinle eşleşen etkinlikler" : "Matches for your interests and booking history";
        return { lang, ids: ctx.lastIds, html: intro + (topics ? " · " + topics : "") };
      }
      return { lang, ids: ctx.lastIds,
        html: tr ? "Henüz kişisel bir eşleşme bulamadım. Yaklaşan etkinliklerden seçtim. Hangi türleri seversin?" :
          "No personal matches yet. Here are upcoming events. What do you like?",
        chips: tr ? ["Konserleri göster", "Tiyatro öner", "Komedi öner"] : ["Show concerts", "Show theatre", "Show comedy"] };
    }
    const position = ordinal(q);
    if (position >= 0 && plan?.intent !== "scope" && plan?.intent !== "private") {
      const selected = ev(ctx.lastIds[position]);
      if (!selected) return answer("clarify", lang);
      if (plan && plan.intent !== "buy") plan = { intent: "detail", ids: [selected.id] };
    }
    if (plan && ["clarify", "none", "list"].includes(plan.intent)) {
      const category = CATW.find(([, words]) => hasW(q, ...words))?.[0];
      const city = EVENTS.find(e => q.t.includes(e.city.toLocaleLowerCase("tr-TR")))?.city;
      const available = EVENTS.filter(e => e.cat === category && (!city || e.city === city) && e.left > 0);
      if (category && available.length && hasW(q, "öner", "göster", "listele", "suggest", "show", "recommend") &&
          !hasW(q, "bugün", "yarın", "hafta", "ay", "öğrenci", "student", "week", "today", "tomorrow", "ucuz", "cheap", "altı", "under", "yakın", "near") && !/\d{2,}/.test(text)) {
        const matches = (plan.ids || []).filter(id => available.some(e => e.id === id));
        const count = hasW(q, "üç", "three", "3") ? 3 : hasW(q, "iki", "two", "2") ? 2 : matches.length || 3;
        plan = { intent: "list", ids: [...new Set([...matches, ...available.map(e => e.id)])].slice(0, count) };
      }
    }
    if (plan && Object.hasOwn(help, plan.intent)) return answer(plan.intent, lang);
    if (!plan) {
      if (hasW(q, "iade", "iptal", "refund", "cancel")) return answer("refund", lang);
      if (hasW(q, "qr", "pdf", "biletlerim", "my tickets")) return answer("tickets", lang);
      if (hasW(q, "ödeme", "odeme", "payment", "checkout")) return answer("payment", lang);
      if (hasW(q, "hesap", "şifre", "account", "login")) return answer("account", lang);
      if (hasW(q, "oluştur", "organizator", "organizatör", "organizer")) return answer("organize", lang);
    }
    const ranked = plan?.ids?.map(ev).filter(Boolean) || [];
    if (plan?.intent === "list") {
      if (!ranked.length) return answer("none", lang);
      ctx.lastIds = ranked.map(e => e.id);
      ctx.focusId = ranked.length === 1 ? ranked[0].id : null;
      return { lang, ids: ctx.lastIds, student: plan.student, html: tr ? "Kriterlerine göre şu etkinlikleri buldum." : "Here are the matching events." };
    }
    const now = day0(new Date());
    const greet = q.toks.length <= 3 && hasW(q, "merhaba", "selam", "hello", "hi", "hey", "günaydın");
    const buy = plan ? plan.intent === "buy" : hasW(q, "al", "alalım", "alayım", "alırım", "satın", "buy", "book", "reserve", "rezerv") || /\d+\s*(tam|öğrenci|bilet|ticket|student|kişi|person|seat)/.test(q.t);
    if (buy && !canPurchase) return { lang, html: tr ? "Bilet satın alma katılımcı hesaplarına açık." : "Ticket purchases are available to attendee accounts." };
    const infoQ = plan?.intent === "detail" || position >= 0 || hasW(q, "kaçta", "saat", "kapı", "kapılar", "when", "time", "door", "doors", "nerede", "where", "fiyat", "price", "kaç", "how much", "tarih", "date", "yaş", "age", "kimlik", "id", "bring", "getir", "detay", "detail");
    const student = plan?.student || hasW(q, "öğrenci", "student");
    if (!plan && greet) return { lang, html: tr ? "Merhaba! Etkinlik bulmana yardım edebilirim. Kategori, tarih, bütçe ya da yakınlığa göre sorabilirsin." : "Hi! I can help you find events. Ask by category, date, budget or distance.", chips: tr ? ["Yakınımdaki konserler", "Bu hafta sonu ne var?", "300 TL altı etkinlikler"] : ["Concerts near me", "What's on this weekend?", "Events under 300 TL"] };

    const one = position >= 0 && ctx.lastIds.length ? ev(ctx.lastIds[position]) :
      plan ? ranked[0] : (buy || infoQ) ? resolveEvent(q, ctx) : null;
    if ((plan || position >= 0) && !one) return answer("clarify", lang);
    if (buy && one) {
      const n = plan?.quantity || Math.min(6, Math.max(1, +(q.t.match(/(\d+)/) || [0, 1])[1] || 1));
      const T = plan ? one.tiers.find(t => t.id === plan.tierId) : student && one.ogr ? one.ogr : one.tam;
      if (!T || (plan && T.available < n)) return answer("clarify", lang);
      const tn = tr ? T.name : (T === one.ogr ? "Student" : T.name === "Tam" ? "Regular" : T.name);
      if (student && !one.ogr) return { lang, html: tr ? `<b>${esc(one.title)}</b> için öğrenci bileti yok.` : `There's no student ticket for <b>${esc(one.title)}</b>.`, actions: [{ label: tr ? "Etkinliğe Git" : "View Event", act: "aiGo", v: one.id }] };
      if (!T.available) return { lang, html: tr ? `<b>${esc(one.title)}</b> için ${esc(T.name)} biletler tükenmiş.` : `${esc(tn)} tickets for <b>${esc(one.title)}</b> are sold out.`, actions: [{ label: tr ? "Etkinliğe Git" : "View Event", act: "aiGo", v: one.id }] };
      const qn = Math.min(n, T.available); ctx.focusId = one.id;
      return {
        lang, html: tr ? `<b>${esc(one.title)}</b> için ${qn} × ${esc(tn)} bilet, toplam <b>${tl(qn * T.price)}</b>. Seçimi hazırladım; ödemeyi sen onaylarsın.` : `${qn} × ${esc(tn)} for <b>${esc(one.title)}</b>, total <b>${tl(qn * T.price)}</b>. I've prepared the selection; you confirm the payment.`,
        actions: [{ label: tr ? "Ödemeye Geç" : "Go to Checkout", act: "aiCheckout", v: `${one.id}|${T.id}:${qn}`, primary: true }, { label: tr ? "Etkinliğe Git" : "View Event", act: "aiGo", v: one.id }]
      };
    }
    if (infoQ && one && (plan || !hasW(q, "hangi", "which", "list", "listele", "neler", "what's on"))) {
      ctx.focusId = one.id;
      const prices = one.tiers.map(t => esc(t.name) + " " + tl(t.price) + " (" + (tr ? "kalan " : "left ") + t.available + ")").join(", ");
      const html = tr ? `<b>${esc(one.title)}</b> · ${esc(one.longDate)}, saat ${one.time} (kapılar ${one.doors}). ${esc(one.venue)}, ${esc(one.district)}, ${esc(one.city)}. Yaş sınırı: ${esc(one.age)}.<br>${prices}`
        : `<b>${esc(one.title)}</b> · ${enLong(one)} at ${one.time} (doors ${one.doors}). ${esc(one.venue)}, ${esc(one.district)}, ${esc(one.city)}. Age: ${one.age === "Herkes" ? "all ages" : esc(one.age)}.<br>${prices}`;
      const label = canPurchase ? (tr ? "Bilet Al" : "Get Tickets") : (tr ? "Etkinliğe Git" : "View Event");
      const chips = canPurchase ? (tr ? ["2 tam bilet al", "Öğrenci bileti al"] : ["Buy 2 tickets", "Buy a student ticket"]) : [];
      return { lang, html, actions: [{ label, act: "aiGo", v: one.id, primary: true }], chips };
    }

    let list = EVENTS.filter(e => day0(d(e)) >= now); const notes = [];
    const cats = CATW.filter(([, ws]) => hasW(q, ...ws)).map(([c]) => c);
    if (cats.includes("Konser") && !cats.includes("Klasik")) cats.push("Klasik");
    const titleKeys = TITLEW.filter(([, ws]) => hasW(q, ...ws)).map(([k]) => k);
    if (cats.length || titleKeys.length) { list = list.filter(e => cats.includes(e.cat) || titleKeys.some(k => e.title.includes(k))); notes.push(tr ? "kategori" : "category"); }
    const place = [...new Set(EVENTS.flatMap(e => [e.city, e.district, e.venue]))].find(name => q.t.includes(name.toLocaleLowerCase("tr-TR")));
    if (place) { list = list.filter(e => [e.city, e.district, e.venue].includes(place)); notes.push(place); }
    let range = null;
    if (hasW(q, "hafta sonu", "haftasonu", "weekend")) { const dw = now.getDay(); const sat = dw === 0 ? addD(now, -1) : addD(now, (6 - dw + 7) % 7); range = [dw === 0 ? now : sat, addD(sat, 2)]; }
    else if (hasW(q, "bugün", "today", "tonight", "bu akşam")) range = [now, addD(now, 1)];
    else if (hasW(q, "yarın", "tomorrow")) range = [addD(now, 1), addD(now, 2)];
    else if (hasW(q, "gelecek hafta", "next week", "haftaya")) range = [addD(now, 7), addD(now, 14)];
    else if (hasW(q, "bu hafta", "this week")) range = [now, addD(now, 7)];
    else if (hasW(q, "bu ay", "this month")) range = [now, new Date(now.getFullYear(), now.getMonth() + 1, 1)];
    else { const mi = MONTHS.findIndex(ws => hasW(q, ...ws)); if (mi >= 0) { const y = mi < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear(); range = [new Date(y, mi, 1), new Date(y, mi + 1, 1)]; } }
    let shifted = false;
    if (range) { const base = list; list = list.filter(e => { const x = d(e); return x >= range[0] && x < range[1]; }); notes.push(tr ? "tarih" : "date"); if (!list.length) { list = base.filter(e => d(e) >= range[1]); shifted = list.length > 0; } }
    const pm = q.t.match(/(\d{2,5})\s*(tl|₺|lira)?/); let maxP = null;
    if (pm && hasW(q, "altı", "altında", "alti", "under", "below", "less", "max", "fazla", "kadar", "bütçe", "budget")) maxP = +pm[1];
    const priceOf = e => student && e.ogr ? e.ogr.price : e.price;
    if (student) { list = list.filter(e => e.ogr && e.ogr.available > 0); notes.push(tr ? "öğrenci bileti" : "student tickets"); }
    if (maxP) { list = list.filter(e => priceOf(e) <= maxP); notes.push(tr ? `en fazla ${tl(maxP)}` : `max ${tl(maxP)}`); }
    const near = hasW(q, "yakın", "yakınımdaki", "yakındaki", "near", "nearest", "nearby", "close", "closest", "civar");
    const cheap = hasW(q, "ucuz", "ucuzları", "cheap", "cheapest", "uygun");
    if (!notes.length && !near && !cheap && !hasW(q, "etkinlik", "events", "event", "öner", "suggest", "bilet", "ticket")) return answer("scope", lang);
    if (ctx.lastIds.length && !cats.length && !titleKeys.length && !place && (cheap || student || hasW(q, "bunlar", "those", "these")))
      list = list.filter(e => ctx.lastIds.includes(e.id));
    if (near) { list = list.filter(e => distOf(e) !== undefined).sort((a, b) => distOf(a) - distOf(b)); notes.push(tr ? "Konum: Maslak" : "near Maslak"); }
    else if (cheap) list.sort((a, b) => priceOf(a) - priceOf(b));
    else list.sort((a, b) => d(a) - d(b));
    const status = (tr ? `${EVENTS.length} etkinlik tarandı` : `Searched ${EVENTS.length} events`) + (notes.length ? " · " + notes.join(", ") : "");
    if (!list.length) { ctx.lastIds = []; ctx.focusId = null; return { lang, status, html: tr ? "Bu kriterlere uyan etkinlik bulamadım. Tarihi genişletmeyi ya da başka bir kategori denemeyi öneririm." : "I couldn't find events matching that. Try a wider date range or another category.", chips: tr ? ["Bu ay ne var?", "Yakınımdaki konserler"] : ["What's on this month?", "Concerts near me"] }; }
    const generic = !notes.length && !cheap;
    const ids = list.slice(0, 3).map(e => e.id); ctx.lastIds = ids; ctx.focusId = ids.length === 1 ? ids[0] : null;
    let html;
    if (generic) html = tr ? "Tam anlayamadım ama yaklaşan etkinliklerden birkaçı şunlar. Kategori, tarih ya da bütçe söylersen daraltırım." : "Not sure I got that, but here are some upcoming events. Tell me a category, date or budget to narrow it down.";
    else if (shifted) html = tr ? "Bu tarih aralığında uygun etkinlik yok. En yakın tarihli olanlar:" : "Nothing in that date range. Here are the next ones:";
    else if (near) html = tr ? `Maslak'a en yakın ${ids.length} etkinlik, yakından uzağa sıraladım:` : `The ${ids.length} closest to Maslak, nearest first:`;
    else if (cheap) html = tr ? `En uygun fiyatlı ${ids.length} etkinlik:` : `The ${ids.length} most affordable:`;
    else html = tr ? `${list.length} etkinlik buldum${list.length > 3 ? ", ilk 3'ü" : ""}:` : `Found ${list.length} event${list.length > 1 ? "s" : ""}${list.length > 3 ? ", here are the top 3" : ""}:`;
    const turkishOnly = ids.map(ev).filter(e => ["Komedi", "Tiyatro"].includes(e.cat));
    const after = !tr && turkishOnly.length ? `Heads-up: ${turkishOnly.map(e => e.title).join(" and ")} ${turkishOnly.length > 1 ? "are" : "is"} performed in Turkish.` : null;
    return { lang, status, html, ids, near, student, after, chips: tr ? ["Öğrenci bileti olanlar", "Bu hafta sonu", "En ucuzları"] : ["Student tickets only", "This weekend", "Cheapest first"] };
  }

  function optHTML(id, m) {
    const e = ev(id); if (!e) return "";
    const tr = m.lang !== "en", low = e.left > 0 && e.left <= 50;
    const meta2 = `${esc(e.venue)}${m.near ? ` · ~${distOf(e)} km` : ""}`;
    const price = m.student && e.ogr ? (tr ? `Öğrenci ${tl(e.ogr.price)}` : `Student ${tl(e.ogr.price)}`) : (tr ? `${tl(e.price)}'den` : `from ${tl(e.price)}`);
    return `<a class="opt" href="${e.url}"><img src="${esc(e.cover)}" alt=""><div class="opt-main"><p class="opt-title">${esc(e.title)}</p><p class="opt-meta">${tr ? esc(e.shortDate) : enDate(e)}</p><p class="opt-meta">${meta2}</p></div><div class="opt-side"><span class="opt-price">${price}</span>${low ? `<span class="pill warn">${tr ? "Son" : "Last"} ${e.left}</span>` : ""}</div>${ic("chevR", "chev i-sm", 2.2)}</a>`;
  }
  function msgHTML(m) {
    if (m.who === "me") return `<div class="bubble b-me">${esc(m.text)}</div>${m.note ? `<div class="lang">${ic("globe", "i-sm", 1.8)}${esc(m.note)}</div>` : ""}`;
    if (m.typing) return `<div class="bubble b-ai typing" aria-label="Asistan yazıyor"><span></span><span></span><span></span></div>`;
    let h = "";
    if (m.status) h += `<div class="ai-status">${ic("check", "i-sm", 2.4)}${esc(m.status)}</div>`;
    if (m.html) h += `<div class="bubble b-ai">${m.html}</div>`;
    if (m.ids && m.ids.length && EVENTS) h += `<div class="opts">${m.ids.map(id => optHTML(id, m)).join("")}</div>`;
    if (m.after) h += `<div class="bubble b-ai">${esc(m.after)}</div>`;
    if (m.actions) h += `<div class="ai-row">${m.actions.filter(a => canPurchase || a.act !== "aiCheckout").map(a => `<button type="button" class="btn ${a.primary ? "btn-primary" : "btn-gray"} btn-sm" data-ai="${a.act}" data-v="${esc(a.v)}">${esc(a.label)}</button>`).join("")}</div>`;
    if (m.chips) h += `<div class="ai-row">${m.chips.map(c => `<button type="button" class="sugg" data-ai="aiChip" data-v="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
    return h;
  }
  const welcome = () => ({ who: "ai", lang: "tr", html: "Merhaba! Ben Gişe Asistan. Etkinlik bulmana yardım ederim; Türkçe ya da İngilizce yazabilirsin.", chips: ["Bana göre öner", "Yakınımdaki konserler", "Bu hafta sonu ne var?", "Comedy or jazz for students?"] });

  function render() {
    const draft = $("#aiIn")?.value || "";
    if (!S.chat.length) S.chat = [welcome()];
    if (!S.open) { root.innerHTML = `<button type="button" class="ai-fab glass" data-ai="aiOpen" aria-label="Gişe Asistan'ı aç"><span class="ai-mark">${ic("sparkle", "", 2)}</span>Asistan</button>`; return; }
    root.innerHTML = `<aside class="ai glass" aria-label="Gişe Asistan">
      <header class="ai-head"><div class="ai-id"><span class="ai-mark">${ic("sparkle", "", 2)}</span><div><p class="headline">Gişe Asistan</p><p class="caption">Türkçe ve İngilizce anlar</p></div><span class="pill accent">Beta</span></div>
        <div class="ai-actions"><button type="button" class="icon-btn" data-ai="aiNew" aria-label="Yeni sohbet" title="Yeni sohbet">${ic("newchat", "i-sm", 1.9)}</button><button type="button" class="icon-btn" data-ai="aiClose" aria-label="Asistanı kapat">${ic("x", "i-sm", 2.2)}</button></div></header>
      <div class="ai-body" id="aiBody" aria-live="polite">${S.chat.map(msgHTML).join("") + (busy ? msgHTML({ typing: true }) : "")}</div>
      <footer class="ai-foot"><form class="ai-input" id="aiForm"><label class="sr" for="aiIn">Asistana sor</label><input id="aiIn" autocomplete="off" maxlength="400" placeholder="Etkinlik, sanatçı ya da mekân sor…"><button type="button" class="ai-mic" data-ai="aiMic" aria-label="Sesle yaz">${ic("mic", "i-sm", 1.9)}</button><button type="submit" class="ai-send" aria-label="Gönder">${ic("arrowUp", "i-sm", 2.4)}</button></form>
        <p class="caption" style="text-align:center">Sorular OpenRouter’a iletilebilir. Kişisel bilgi veya kart bilgisi yazma.</p></footer></aside>`;
    $("#aiForm button[type=submit]").disabled = busy;
    $("#aiIn").disabled = busy;
    if (!busy) $("#aiIn").value = draft;
    const body = $("#aiBody"); body.scrollTop = body.scrollHeight;
    $("#aiForm").onsubmit = e => { e.preventDefault(); const v = $("#aiIn").value.trim(); if (v) send(v); };
  }

  function history() {
    return S.chat.filter(m => m.who === "me" || m.summary).slice(-8).map(m => ({
      role: m.who === "me" ? "user" : "assistant", content: (m.text || m.summary).slice(0, 500)
    }));
  }

  async function send(text) {
    if (busy) return;
    $("#aiIn").value = "";
    const lang = detectLang(text);
    if (/sk-(?:or-|ant-)?[a-z0-9_-]{10,}|[\w.+-]+@[\w.-]+\.[a-z]+|(?:\d[ -]?){10,}|(?:password|şifrem|sifrem|cvc|cvv)\s*[:=]?\s*\S+|GISE:/i.test(text)) {
      S.chat.push({ who: "ai", ...answer("private", lang) }); render(); return;
    }
    const ticket = ++generation;
    const pageId = Number(location.pathname.match(/^\/etkinlik\/(\d+)$/)?.[1]) || null;
    if (!S.ctx.focusId && !S.ctx.lastIds.length && pageId) S.ctx.focusId = pageId;
    const body = { message: text, history: history(), lastIds: S.ctx.lastIds, focusId: S.ctx.focusId || null };
    busy = true;
    S.chat.push({ who: "me", text }); render();
    let r;
    try {
      const response = await api("/api/assistant", { method: "POST", body, timeout: 14500 }).catch(() => null);
      if (ticket !== generation) return;
      await loadEvents(true);
      if (ticket !== generation) return;
      r = reply(text, response?.plan);
      if (response?.source === "openrouter") r.status = "OpenRouter · Gişe";
      else if (response?.source !== "blocked") r.status = lang === "en" ? "Local catalog" : "Yerel katalog";
    } catch {
      r = { lang, html: lang === "en" ? "I couldn't load events. Please try again." : "Etkinlikler yüklenemedi. Tekrar dene.", chips: [text] };
    }
    if (ticket !== generation) return;
    const plain = new DOMParser().parseFromString(r.html, "text/html").body.textContent;
    r.summary = [plain, ...(r.ids || []).map(id => ev(id)?.title)].join(" ").slice(0, 500);
    busy = false;
    S.chat.push({ who: "ai", ...r }); save(); render(); $("#aiIn")?.focus();
  }

  document.addEventListener("click", e => {
    const a = e.target.closest("[data-ai]"); if (!a) return;
    const v = a.dataset.v;
    switch (a.dataset.ai) {
      case "aiOpen": S.open = true; save(); render(); if (S.chat.some(m => m.ids) && !EVENTS) loadEvents().then(render).catch(() => { });
        { const el = $(".ai"); if (el && !REDUCED()) { const sp = spring(.35, 1); el.animate([{ opacity: 0, transform: "translateY(16px) scale(.98)", filter: "blur(6px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: sp.duration, easing: sp.easing }); } }
        setTimeout(() => $("#aiIn")?.focus(), 60); break;
      case "aiClose": S.open = false; save(); render(); break;
      case "aiNew": $("#aiIn").value = ""; generation++; busy = false; S.chat = [welcome()]; S.ctx = { lastIds: [] }; save(); render(); break;
      case "aiChip": send(v); break;
      case "aiMic": toast("Sesli giriş henüz yok; yazarak sorabilirsin."); break;
      case "aiGo": location.href = `/etkinlik/${v}`; break;
      case "aiCheckout": {
        if (!canPurchase) break;
        const [id, sec] = v.split("|"); location.href = `/etkinlik/${id}?sec=${sec}&odeme=1`; break;
      }
    }
  });

  render();
  if (S.open && S.chat.some(m => m.ids)) loadEvents().then(render).catch(() => { });
})();
