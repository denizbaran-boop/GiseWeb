// Refresh only visible passes. Reusing the owner-checked partial also reflects refunds and scans.
(() => {
  async function refresh() {
    if (document.hidden) return;
    for (const qr of document.querySelectorAll("[data-pass-id]")) {
      if (qr.dataset.loading) continue;
      qr.dataset.loading = "1";
      try {
        const response = await fetch("/bilet/goster/" + qr.dataset.passId, { cache: "no-store" });
        const pass = new DOMParser().parseFromString(await response.text(), "text/html").querySelector(".pass");
        if (!response.ok || !pass) throw new Error();
        qr.closest(".pass")?.replaceWith(pass);
      } catch {
        qr.parentElement.querySelector("[data-refresh]").textContent = "QR yenilenemedi. Girişte bilet kodunu göster.";
      } finally {
        delete qr.dataset.loading;
      }
    }
  }
  setInterval(refresh, 45000);
  document.addEventListener("visibilitychange", refresh);
})();
