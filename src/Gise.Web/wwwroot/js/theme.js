try {
  const theme = localStorage.getItem("gise-theme");
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
} catch {}
