/* Giriş Kontrolü: POST /api/organizer/checkin with a typed code or a camera-scanned QR (BarcodeDetector where supported). */
(function () {
  const { $, api, esc, ic, busy, setError } = G;
  const form = $("#checkinForm"); if (!form) return;
  const code = $("#code"), sel = $("#eventId"), result = $("#ciResult"), log = $("#ciLog");
  let first = true, stream = null, starting = false;

  function counter(checkedIn, issued) {
    $("#ciCount").textContent = `${checkedIn} / ${issued}`;
    $("#ciBar").style.width = (issued ? Math.round(checkedIn / issued * 100) : 0) + "%";
  }
  async function stats() {
    try { const s = await api(`/api/organizer/events/${sel.value}/checkin-stats`); counter(s.checkedIn, s.issued); }
    catch (err) { $("#ciCount").textContent = "–"; }
  }
  function show(ok, title, sub) {
    result.hidden = false;
    result.className = "ci-result " + (ok ? "ok" : "bad");
    result.innerHTML = `<span class="ci-icon">${ic(ok ? "check" : "x", "", 2.6)}</span><div><p class="title3">${esc(title)}</p><p class="subhead">${esc(sub)}</p></div>`;
    result.animate([{ transform: "scale(.96)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "ease-out" });
    if (navigator.vibrate) navigator.vibrate(ok ? 40 : [60, 40, 60]);
  }
  function addLog(ok, text) {
    if (first) { log.innerHTML = ""; first = false; }
    const time = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    log.insertAdjacentHTML("afterbegin", `<li class="row"><span class="pill ${ok ? "ok" : "bad"}">${ok ? "Geçerli" : "Red"}</span><div class="row-main"><p class="row-title">${esc(text)}</p></div><span class="caption num">${time}</span></li>`);
    while (log.children.length > 8) log.lastElementChild.remove();
  }

  async function check(value) {
    value = (value || code.value).trim();
    if (!value) { setError(code, "Bilet kodunu gir ya da QR okut."); code.focus(); return; }
    setError(code, "");
    const btn = form.querySelector('button[type="submit"]');
    busy(btn, true, "Kontrol…");
    try {
      const r = await api("/api/organizer/checkin", { method: "POST", body: { eventId: +sel.value, code: value } });
      show(true, `Giriş onaylandı: ${r.attendeeName}`, `${r.tierName} · ${r.code}`);
      addLog(true, `${r.attendeeName} · ${r.tierName}`);
      counter(r.checkedIn, r.issued);
      code.value = "";
    } catch (err) {
      show(false, "Giriş reddedildi", err.message);
      addLog(false, `${value.slice(0, 24)} · ${err.message}`);
    } finally { busy(btn, false); code.focus(); }
  }

  form.addEventListener("submit", e => { e.preventDefault(); check(); });
  sel.addEventListener("change", () => { location.href = "/giris-kontrol?etkinlik=" + sel.value; });
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "fillCode") { code.value = a.dataset.v; check(a.dataset.v); }
    if (a.dataset.act === "scan") stream ? stopCam() : startCam();
  });

  const scanButton = $("#scanBtn"), video = $("#cam");
  if (navigator.mediaDevices?.getUserMedia && (window.BarcodeDetector || window.jsQR)) scanButton.hidden = false;

  async function startCam() {
    if (starting) return;
    starting = true;
    try {
      const active = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      stream = active;
      video.srcObject = active;
      video.hidden = false;
      await video.play();
      let native = null;
      try { if (window.BarcodeDetector) native = new BarcodeDetector({ formats: ["qr_code"] }); } catch {}
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });

      const loop = async () => {
        if (stream !== active) return;
        let value;
        if (video.readyState >= 2 && video.videoWidth) {
          if (native) {
            try { value = (await native.detect(video))[0]?.rawValue; }
            catch { native = null; }
          }
          if (!native && context && window.jsQR) {
            const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const frame = context.getImageData(0, 0, canvas.width, canvas.height);
            value = window.jsQR(frame.data, frame.width, frame.height)?.data;
          }
        }
        if (stream !== active) return;
        if (value) { stopCam(); check(value); }
        else setTimeout(loop, 125);
      };
      loop();
    } catch {
      show(false, "Kamera açılamadı", "Tarayıcıya kamera izni ver ya da kodu elle yaz.");
      stopCam();
    } finally { starting = false; }
  }
  function stopCam() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    video.hidden = true;
  }
  window.addEventListener("pagehide", stopCam);

  stats();
})();
