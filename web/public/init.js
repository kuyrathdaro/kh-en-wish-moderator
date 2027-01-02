try {
  var savedTheme = localStorage.getItem("wm-theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.dataset.theme = savedTheme;
  }
  var savedLang = localStorage.getItem("wm-lang");
  if (savedLang === "en" || savedLang === "km") {
    document.documentElement.lang = savedLang;
  }
} catch (_) {}
