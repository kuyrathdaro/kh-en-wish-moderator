import { useEffect, useMemo, useRef, useState } from "react";
import { API_URL, call } from "./api.js";
import ScoreMeter, { riskTier } from "./components/ScoreMeter.jsx";
import {
  COLAB_NOTEBOOK_URL,
  LANGUAGES,
  QA_TEST_WISHES,
  guessLang,
  hasKhmer,
  languageLabel,
  parseModelLink,
} from "./i18n.js";

const EXAMPLES_PAGE_SIZE = 50;
const WORDS_PAGE_SIZE = 120;
const MAX_LIVE_TEST_LINES = 15;
const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || "");

function csvCell(value) {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) || /^[=+\-@]/.test(s.trimStart()) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const SAMPLE_CSV = [
  "text,lang,label",
  '"Wishing you both a lifetime of love and happiness!",en,0',
  '"សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល",km,0',
  '"choun por kou svami pheriya thmey mean sok pheab laor",km-latn,0',
].join("\n") + "\n";

function countNonEmptyLines(text) {
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
}

function summarizeImport({ added, duplicates, blank, invalid }, lang = "en") {
  if (lang === "km") {
    const parts = [`បានបន្ថែម ${added}។`, `រំលងស្ទួន ${duplicates}, ជួរទទេ ${blank}។`];
    if (invalid.length > 0) {
      const shown = invalid.slice(0, 10).join(", ") + (invalid.length > 10 ? ", …" : "");
      parts.push(`មិនអាចប្រើបាន ${invalid.length} (ជួរ ${shown})។`);
    }
    return parts.join(" ");
  }
  const parts = [`Added ${added}.`, `Skipped ${duplicates} duplicate, ${blank} blank.`];
  if (invalid.length > 0) {
    const shown = invalid.slice(0, 10).join(", ") + (invalid.length > 10 ? ", …" : "");
    parts.push(`Could not use ${invalid.length} (row ${shown}).`);
  }
  return parts.join(" ");
}

function triggerDownload(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function AdminPage({ lang, t }) {
  // Kept in memory only: reloading the page signs you out.
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [data, setData] = useState(null);
  const [modelInfo, setModelInfo] = useState(null);
  const [apiKeysInfo, setApiKeysInfo] = useState({ keys: [], has_env_key: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState("examples");
  const [retrainPending, setRetrainPending] = useState(0);
  const [toasts, setToasts] = useState([]);
  const toastTimers = useRef([]);

  useEffect(() => {
    const timers = toastTimers.current;
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  function notify(message, tone = "success") {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3500);
    toastTimers.current.push(timer);
  }

  async function fetchModelMetrics(pw = password) {
    try {
      const info = await (await call("/admin/api/model-metrics", { password: pw })).json();
      setModelInfo(info);
    } catch {
      // Optional card: ignore if older backend or model service is unavailable.
    }
  }

  async function fetchApiKeys(pw = password) {
    try {
      const info = await (await call("/admin/api/keys", { password: pw })).json();
      setApiKeysInfo({
        keys: Array.isArray(info.keys) ? info.keys : [],
        has_env_key: Boolean(info.has_env_key),
      });
    } catch {
      // Ignore if an older backend does not expose /admin/api/keys yet.
    }
  }

  // Runs one admin API request; returns updated data or null on failure.
  async function send(path, body, { silentError = false } = {}) {
    setBusy(true);
    if (!silentError) setError("");
    try {
      const latest = await (await call(`/admin/api/${path}`, { body, password })).json();
      setData(latest);
      if (path === "examples" || path.startsWith("examples/")) {
        setRetrainPending((count) => count + 1);
      }
      return latest;
    } catch (problem) {
      if (!silentError) setError(problem.message);
      throw problem;
    } finally {
      setBusy(false);
    }
  }

  async function safeSend(path, body) {
    try {
      return await send(path, body);
    } catch {
      return null;
    }
  }

  async function downloadExamplesCsv() {
    setError("");
    try {
      const file = await (await call("/admin/api/examples.csv", { password })).blob();
      triggerDownload(file, "examples.csv");
      notify(t("toastCsvDownloaded"));
    } catch (problem) {
      setError(problem.message);
    }
  }

  function signOut() {
    setData(null);
    setModelInfo(null);
    setApiKeysInfo({ keys: [], has_env_key: false });
    setPassword("");
    setShowPassword(false);
    setError("");
    setActiveTab("examples");
    setRetrainPending(0);
    setToasts([]);
  }

  const problem = (
    <div role="alert">
      {error && (
        <div className="banner banner-error">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4" />
            <path d="M12 16h.01" />
          </svg>
          <span>{error}</span>
        </div>
      )}
    </div>
  );

  if (!data) {
    return (
      <div className="auth-wrapper">
        <section className="surface-card auth-card" aria-label={t("adminSignIn")}>
          <div className="auth-head">
            <div className="auth-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <h1>{t("adminSignIn")}</h1>
            <p>{t("adminSignInSub")}</p>
          </div>
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await safeSend("data")) {
                fetchModelMetrics(password);
                fetchApiKeys(password);
              }
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="password">
                {t("password")}
              </label>
              <div className="password-field">
                <input
                  id="password"
                  className="input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  id="toggle-password"
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? t("hide") : t("show")}
                  onClick={() => setShowPassword((current) => !current)}
                >
                  {showPassword ? t("hide") : t("show")}
                </button>
              </div>
            </div>
            <button id="admin-signin" type="submit" className="btn btn-primary" disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {busy ? t("signingIn") : t("signIn")}
            </button>
          </form>
          {problem}
        </section>
      </div>
    );
  }

  return (
    <div className="admin-stack">
      <div className="admin-header">
        <div className="admin-header-meta">
          <h1>{t("adminWorkspace")}</h1>
          <div className="storage-status">
            <span
              className={`storage-dot ${data.permanent ? "is-synced" : "is-local"}`}
              aria-hidden="true"
            />
            <span>{data.permanent ? t("storageSynced") : t("storageLocal")}</span>
          </div>
        </div>
        <div className="admin-actions">
          <button
            id="admin-refresh"
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={async () => {
              if (await safeSend("data")) {
                fetchModelMetrics();
                fetchApiKeys();
                notify(t("refreshedToast"));
              }
            }}
          >
            {t("refresh")}
          </button>
          <button
            id="admin-signout"
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={signOut}
          >
            {t("signOut")}
          </button>
        </div>
      </div>

      {!data.permanent && (
        <div className="banner banner-warning">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <span>{t("localWarning")}</span>
        </div>
      )}

      {problem}

      {retrainPending > 0 && (
        <div className="banner banner-info retrain-banner" role="status">
          <div className="retrain-banner-copy">
            <strong>{t("retrainReminderTitle")}</strong>
            <span>{t("retrainReminderBody")}</span>
          </div>
          <a
            href={COLAB_NOTEBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-sm"
          >
            {t("openColabRetrain")} ↗
          </a>
        </div>
      )}

      <OverviewCard examples={data.examples} uiLang={lang} t={t} />
      <ModelMetricsCard modelInfo={modelInfo} uiLang={lang} t={t} />

      <div className="admin-tabs" role="tablist" aria-label={t("adminWorkspace")}>
        <button
          id="tab-examples"
          type="button"
          role="tab"
          aria-selected={activeTab === "examples"}
          aria-controls="panel-examples"
          className="admin-tab"
          onClick={() => setActiveTab("examples")}
        >
          <span>{t("tabExamples")}</span>
          <span className="tab-count">{data.examples.length}</span>
        </button>
        <button
          id="tab-live-test"
          type="button"
          role="tab"
          aria-selected={activeTab === "live-test"}
          aria-controls="panel-live-test"
          className="admin-tab"
          onClick={() => setActiveTab("live-test")}
        >
          <span>{t("tabLiveTest")}</span>
        </button>
        <button
          id="tab-api-keys"
          type="button"
          role="tab"
          aria-selected={activeTab === "api-keys"}
          aria-controls="panel-api-keys"
          className="admin-tab"
          onClick={() => setActiveTab("api-keys")}
        >
          <span>{t("tabApiKeys")}</span>
          <span className="tab-count">{apiKeysInfo.keys.length}</span>
        </button>
      </div>

      {activeTab === "examples" && (
        <div id="panel-examples" role="tabpanel" aria-labelledby="tab-examples">
          <ExamplesPanel
            examples={data.examples}
            send={safeSend}
            busy={busy}
            download={downloadExamplesCsv}
            notify={notify}
            uiLang={lang}
            t={t}
          />
        </div>
      )}
      {activeTab === "live-test" && (
        <div id="panel-live-test" role="tabpanel" aria-labelledby="tab-live-test">
          <LiveTestPanel send={send} password={password} notify={notify} uiLang={lang} t={t} />
        </div>
      )}
      {activeTab === "api-keys" && (
        <div id="panel-api-keys" role="tabpanel" aria-labelledby="tab-api-keys">
          <ApiKeysPanel
            apiKeysInfo={apiKeysInfo}
            setApiKeysInfo={setApiKeysInfo}
            password={password}
            notify={notify}
            t={t}
          />
        </div>
      )}

      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast is-${toast.tone}`}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {toast.tone === "info" ? (
                  <>
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 16v-4" />
                    <path d="M12 8h.01" />
                  </>
                ) : (
                  <path d="M20 6 9 17l-5-5" />
                )}
              </svg>
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OverviewCard({ examples, uiLang, t }) {
  const stats = useMemo(() => {
    const byLang = {
      km: { fine: 0, rude: 0 },
      "km-latn": { fine: 0, rude: 0 },
      en: { fine: 0, rude: 0 },
    };
    let totalFine = 0;
    let totalRude = 0;
    for (const ex of examples) {
      if (!byLang[ex.lang]) byLang[ex.lang] = { fine: 0, rude: 0 };
      if (ex.label) {
        byLang[ex.lang].rude += 1;
        totalRude += 1;
      } else {
        byLang[ex.lang].fine += 1;
        totalFine += 1;
      }
    }
    return { totalFine, totalRude, byLang };
  }, [examples]);

  return (
    <section className="surface-card overview-card" aria-label={t("overviewBalance")}>
      <div className="overview-metrics">
        <div className="overview-metric">
          <span className="overview-metric-label">{t("overviewExamples")}</span>
          <strong className="overview-metric-value">{examples.length}</strong>
          <span className="overview-metric-sub">
            {stats.totalFine} {t("fine")} · {stats.totalRude} {t("rude")}
          </span>
        </div>
      </div>

      <div className="balance-wrap">
        <div className="balance-head">
          <span className="balance-title">{t("overviewBalance")}</span>
          <span className="balance-legend">
            <span>
              <i className="legend-dot is-fine" aria-hidden="true" />
              {t("fine")}
            </span>
            <span>
              <i className="legend-dot is-rude" aria-hidden="true" />
              {t("rude")}
            </span>
          </span>
        </div>
        <div className="balance-rows">
          {["km", "km-latn", "en"].map((code) => {
            const entry = stats.byLang[code] ?? { fine: 0, rude: 0 };
            const total = entry.fine + entry.rude;
            const finePct = total ? (entry.fine / total) * 100 : 0;
            const rudePct = total ? (entry.rude / total) * 100 : 0;
            return (
              <div key={code} className="balance-row">
                <span className="balance-lang">{languageLabel(code, uiLang)}</span>
                <div className="balance-bar" aria-hidden="true">
                  <span className="balance-seg is-fine" style={{ width: `${finePct}%` }} />
                  <span className="balance-seg is-rude" style={{ width: `${rudePct}%` }} />
                </div>
                <span className="balance-counts">
                  {entry.fine} / {entry.rude}
                </span>
              </div>
            );
          })}
        </div>
        <div className="health-strip">
          {(() => {
            const tips = [];
            for (const code of ["km", "km-latn", "en"]) {
              const entry = stats.byLang[code] ?? { fine: 0, rude: 0 };
              const total = entry.fine + entry.rude;
              const name = languageLabel(code, uiLang);
              if (total < 30) {
                tips.push(`${name}: ${t("healthLowData")} (${entry.fine}/${entry.rude})`);
              } else if (entry.fine === 0 || entry.rude / entry.fine >= 2) {
                tips.push(`${name}: ${t("healthNeedMoreFine")} (${entry.fine}/${entry.rude})`);
              } else if (entry.rude === 0 || entry.fine / entry.rude >= 2) {
                tips.push(`${name}: ${t("healthNeedMoreRude")} (${entry.fine}/${entry.rude})`);
              }
            }
            if (tips.length === 0) {
              return <span className="health-pill is-ok">{t("healthBalanced")}</span>;
            }
            return tips.map((tip) => (
              <span key={tip} className="health-pill is-warn">
                {tip}
              </span>
            ));
          })()}
        </div>
      </div>
    </section>
  );
}

function fmtPct(value) {
  return typeof value === "number" && Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—";
}

function weightedAverage(section, field) {
  if (!section) return null;
  let totalWeight = 0;
  let weightedSum = 0;
  for (const entry of Object.values(section)) {
    if (typeof entry?.[field] !== "number" || typeof entry?.n !== "number" || entry.n <= 0) {
      return null;
    }
    weightedSum += entry[field] * entry.n;
    totalWeight += entry.n;
  }
  return totalWeight > 0 ? weightedSum / totalWeight : null;
}

function macroAverage(section, field) {
  if (!section) return null;
  const values = Object.values(section)
    .map((entry) => entry?.[field])
    .filter((v) => typeof v === "number" && Number.isFinite(v));
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function ModelMetricsCard({ modelInfo, uiLang, t }) {
  const metrics = modelInfo?.metrics;
  const after = metrics?.xlmr_after;
  if (!after || Object.keys(after).length === 0) return null;

  const before = metrics.xlmr_before || null;
  const train = metrics.xlmr_train || null;

  const preferredOrder = ["km", "km-latn", "en"];
  const extraLangs = Object.keys(after)
    .filter((code) => !preferredOrder.includes(code))
    .sort();
  const langCodes = [...preferredOrder.filter((code) => code in after), ...extraLangs];

  const totalTestN = langCodes.reduce((sum, code) => sum + (after[code]?.n || 0), 0);
  const overallTrainAcc = weightedAverage(train, "accuracy");
  const overallTestAcc = weightedAverage(after, "accuracy");
  const macroF1 = macroAverage(after, "f1");
  const macroPrecision = macroAverage(after, "precision");
  const macroRecall = macroAverage(after, "recall");

  const hasTrainAcc = langCodes.some((code) => typeof train?.[code]?.accuracy === "number");
  const hasTestAcc = langCodes.some((code) => typeof after[code]?.accuracy === "number");

  const rawVersion = modelInfo?.model_version || "";
  const modelLink = parseModelLink(rawVersion);

  return (
    <section className="surface-card metrics-card" aria-label={t("modelPerfTitle")}>
      <div className="metrics-head">
        <div className="metrics-head-left">
          <h2>{t("modelPerfTitle")}</h2>
          <div className="metrics-meta">
            {typeof metrics.trained_on === "number" && (
              <span>
                {t("trainedOnLabel")}: <strong>{metrics.trained_on}</strong>
              </span>
            )}
            {totalTestN > 0 && (
              <span>
                {t("testSetLabel")}: <strong>{totalTestN}</strong>
              </span>
            )}
            {typeof metrics.best_epoch === "number" && (
              <span>
                {t("bestEpochLabel")}:{" "}
                <strong>
                  {metrics.best_epoch}
                  {typeof metrics.epochs === "number" ? ` / ${metrics.epochs}` : ""}
                </strong>
              </span>
            )}
          </div>
        </div>
        {rawVersion &&
          (modelLink.url ? (
            <a
              href={modelLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="metrics-model-link"
              title={rawVersion}
            >
              <span>{modelLink.repo}</span>
              <span aria-hidden="true">↗</span>
            </a>
          ) : (
            <span className="mono-badge">{rawVersion}</span>
          ))}
      </div>

      <div className="metrics-kpis">
        {overallTrainAcc !== null && (
          <div className="metrics-kpi">
            <span className="metrics-kpi-label">{t("trainAccuracy")}</span>
            <strong className="metrics-kpi-value">{fmtPct(overallTrainAcc)}</strong>
          </div>
        )}
        {overallTestAcc !== null && (
          <div className="metrics-kpi">
            <span className="metrics-kpi-label">{t("testAccuracy")}</span>
            <strong className="metrics-kpi-value is-good">{fmtPct(overallTestAcc)}</strong>
          </div>
        )}
        <div className="metrics-kpi">
          <span className="metrics-kpi-label">{t("testF1")}</span>
          <strong className="metrics-kpi-value is-good">{fmtPct(macroF1)}</strong>
        </div>
        <div className="metrics-kpi">
          <span className="metrics-kpi-label">
            {t("precisionLabel")} / {t("recallLabel")}
          </span>
          <strong className="metrics-kpi-value">
            {fmtPct(macroPrecision)} / {fmtPct(macroRecall)}
          </strong>
        </div>
      </div>

      <div className="metrics-table-wrap">
        <table className="metrics-table">
          <thead>
            <tr>
              <th>{t("languageLabel")}</th>
              <th>n</th>
              {hasTrainAcc && <th>{t("trainAccuracy")}</th>}
              {hasTestAcc && <th>{t("testAccuracy")}</th>}
              <th>{t("testF1")}</th>
              <th>{t("precisionLabel")}</th>
              <th>{t("recallLabel")}</th>
            </tr>
          </thead>
          <tbody>
            {langCodes.map((code) => {
              const entry = after[code] || {};
              const trainEntry = train?.[code];
              const beforeF1 = before?.[code]?.f1;
              const f1Delta =
                typeof entry.f1 === "number" && typeof beforeF1 === "number"
                  ? entry.f1 - beforeF1
                  : null;
              const showDelta = f1Delta !== null && Math.abs(f1Delta) >= 0.005;
              return (
                <tr key={code}>
                  <td>{languageLabel(code, uiLang)}</td>
                  <td>{entry.n ?? "—"}</td>
                  {hasTrainAcc && <td>{fmtPct(trainEntry?.accuracy)}</td>}
                  {hasTestAcc && <td>{fmtPct(entry.accuracy)}</td>}
                  <td>
                    <span>{fmtPct(entry.f1)}</span>
                    {showDelta && (
                      <span
                        className={`metrics-delta ${f1Delta < 0 ? "is-down" : ""}`}
                        title={`${fmtPct(beforeF1)} → ${fmtPct(entry.f1)}`}
                      >
                        {f1Delta > 0 ? "+" : ""}
                        {(f1Delta * 100).toFixed(1)}%
                      </span>
                    )}
                  </td>
                  <td>{fmtPct(entry.precision)}</td>
                  <td>{fmtPct(entry.recall)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!hasTestAcc && <p className="metrics-note">{t("accuracyRetrainNote")}</p>}
    </section>
  );
}

function LabelToggle({ idPrefix, label, setLabel, t }) {
  return (
    <div className="field">
      <span className="field-label" id={`${idPrefix}-label-heading`}>
        {t("thisIsLabel")}
      </span>
      <div className="label-switch" role="group" aria-labelledby={`${idPrefix}-label-heading`}>
        <button
          id={`${idPrefix}-label-fine`}
          type="button"
          className={`label-option is-fine${label === "0" ? " is-active" : ""}`}
          aria-pressed={label === "0"}
          onClick={() => setLabel("0")}
        >
          {t("fine")}
        </button>
        <button
          id={`${idPrefix}-label-rude`}
          type="button"
          className={`label-option is-rude${label === "1" ? " is-active" : ""}`}
          aria-pressed={label === "1"}
          onClick={() => setLabel("1")}
        >
          {t("rude")}
        </button>
      </div>
    </div>
  );
}

function WordsPanel({ words, send, busy, notify, uiLang, t }) {
  const [mode, setMode] = useState("one");
  const [word, setWord] = useState("");
  const [bulkLines, setBulkLines] = useState("");
  const [bulkDone, setBulkDone] = useState("");
  const [query, setQuery] = useState("");
  const [scriptFilter, setScriptFilter] = useState("all");
  const [visibleCount, setVisibleCount] = useState(WORDS_PAGE_SIZE);
  const [confirmWord, setConfirmWord] = useState(null);
  const [removingWord, setRemovingWord] = useState(null);

  const lineCount = useMemo(() => countNonEmptyLines(bulkLines), [bulkLines]);

  const filteredWords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return words.filter((item) => {
      if (scriptFilter === "km" && !hasKhmer(item)) return false;
      if (scriptFilter === "latin" && hasKhmer(item)) return false;
      if (q && !item.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [words, query, scriptFilter]);

  const shown = filteredWords.slice(0, visibleCount);
  const remaining = filteredWords.length - shown.length;

  function downloadWordsCsv() {
    if (!words.length) return;
    const csv = `\ufeffword\n${words.map((item) => csvCell(item)).join("\n")}\n`;
    triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), "words.csv");
    notify(t("toastWordsCsvDownloaded"));
  }

  async function handleRemove(item) {
    setRemovingWord(item);
    const latest = await send("words/remove", { value: item });
    setRemovingWord(null);
    setConfirmWord(null);
    if (latest) notify(`${t("toastWordRemoved")}: ${item}`);
  }

  return (
    <section className="surface-card" aria-label={t("wordsTitle")}>
      <div className="section-head">
        <div>
          <div className="section-title-row">
            <h2>
              {t("wordsTitle")} ({words.length})
            </h2>
            <span className="status-pill is-instant">{t("instantBadge")}</span>
          </div>
          <p>{t("wordsDesc")}</p>
        </div>
        {words.length > 0 && (
          <div className="section-head-actions">
            <button
              id="download-words-csv"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={downloadWordsCsv}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              {t("downloadWordsCsv")}
            </button>
          </div>
        )}
      </div>

      <div className="add-panel">
        <div className="mode-switch" role="tablist" aria-label={t("wordsTitle")}>
          <button
            id="words-mode-one"
            type="button"
            role="tab"
            aria-selected={mode === "one"}
            className="mode-btn"
            onClick={() => {
              setMode("one");
              setBulkDone("");
            }}
          >
            {t("addOne")}
          </button>
          <button
            id="words-mode-many"
            type="button"
            role="tab"
            aria-selected={mode === "many"}
            className="mode-btn"
            onClick={() => setMode("many")}
          >
            {t("pasteMany")}
          </button>
        </div>

        {mode === "one" ? (
          <form
            className="inline-add-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const addedWord = word.trim();
              if (!addedWord) return;
              if (await send("words", { word: addedWord })) {
                setWord("");
                notify(`${t("toastWordAdded")}: ${addedWord}`);
              }
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="word">
                {t("newWordLabel")}
              </label>
              <input
                id="word"
                className="input"
                maxLength={100}
                required
                placeholder={t("newWordPlaceholder")}
                value={word}
                onChange={(event) => setWord(event.target.value)}
              />
            </div>
            <button id="word-add" type="submit" className="btn btn-primary" disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {t("addWord")}
            </button>
          </form>
        ) : (
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              setBulkDone("");
              const latest = await send("words/import", { lines: bulkLines });
              if (latest) {
                const msg = summarizeImport(latest.result, uiLang);
                setBulkDone(msg);
                setBulkLines("");
                notify(msg);
              }
            }}
          >
            <div className="field">
              <div className="field-header">
                <label className="field-label" htmlFor="words-bulk-lines">
                  {t("pasteWordsLabel")}
                </label>
                <span className="char-counter">
                  {lineCount} {lineCount === 1 ? t("wordReady") : t("wordsReady")}
                </span>
              </div>
              <textarea
                id="words-bulk-lines"
                className="textarea"
                rows={5}
                required
                placeholder={t("pasteWordsPlaceholder")}
                value={bulkLines}
                onChange={(event) => setBulkLines(event.target.value)}
              />
            </div>
            <div className="form-footer-row">
              <span className="field-hint">{t("appendNoteWords")}</span>
              <button
                id="words-bulk-submit"
                type="submit"
                className="btn btn-primary"
                disabled={busy || lineCount === 0}
              >
                {busy && <span className="spinner" aria-hidden="true" />}
                {busy ? t("adding") : t("addAllWords")}
              </button>
            </div>
            {bulkDone && (
              <div className="banner banner-success" role="status">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>{bulkDone}</span>
              </div>
            )}
          </form>
        )}
      </div>

      {words.length > 0 && (
        <div className="words-toolbar">
          <div className="field">
            <label className="sr-only" htmlFor="words-search">
              {t("filterWordsPlaceholder")}
            </label>
            <input
              id="words-search"
              className="input"
              type="search"
              placeholder={t("filterWordsPlaceholder")}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setVisibleCount(WORDS_PAGE_SIZE);
              }}
            />
          </div>
          <div className="script-pills" role="group" aria-label="Script filter">
            {[
              { value: "all", label: t("allScripts") },
              { value: "km", label: t("khmerScript") },
              { value: "latin", label: t("latinScript") },
            ].map((pill) => (
              <button
                key={pill.value}
                id={`words-filter-${pill.value}`}
                type="button"
                className={`pill-btn${scriptFilter === pill.value ? " is-active" : ""}`}
                aria-pressed={scriptFilter === pill.value}
                onClick={() => {
                  setScriptFilter(pill.value);
                  setVisibleCount(WORDS_PAGE_SIZE);
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {words.length > 0 && (
        <div className="filter-meta">
          <span>
            {t("showing")} {shown.length} {t("of")} {filteredWords.length}
          </span>
        </div>
      )}

      {words.length === 0 ? (
        <p className="empty-state">{t("noWordsYet")}</p>
      ) : filteredWords.length === 0 ? (
        <p className="empty-state">{t("noWordsMatch")}</p>
      ) : (
        <>
          <div className="word-grid" role="list">
            {shown.map((item) => {
              const confirming = confirmWord === item;
              const removing = removingWord === item;
              return (
                <div
                  key={item}
                  role="listitem"
                  className={`word-chip${confirming ? " is-confirming" : ""}`}
                >
                  <span className="word-chip-text">{item}</span>
                  {confirming ? (
                    <span className="word-chip-confirm">
                      <button
                        type="button"
                        className="chip-action is-danger"
                        disabled={removing}
                        onClick={() => handleRemove(item)}
                      >
                        {removing ? "…" : t("yes")}
                      </button>
                      <button
                        type="button"
                        className="chip-action"
                        disabled={removing}
                        onClick={() => setConfirmWord(null)}
                      >
                        {t("no")}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="word-chip-remove"
                      disabled={busy}
                      aria-label={`${t("remove")} ${item}`}
                      title={`${t("remove")} ${item}`}
                      onClick={() => setConfirmWord(item)}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {remaining > 0 && (
            <div className="list-footer">
              <button
                id="words-show-more"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVisibleCount((count) => count + WORDS_PAGE_SIZE)}
              >
                {t("showMore")} {Math.min(WORDS_PAGE_SIZE, remaining)} {t("more")} ({remaining}{" "}
                {t("remaining")})
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ExamplesPanel({ examples, send, busy, download, notify, uiLang, t }) {
  const [mode, setMode] = useState("one");
  const [text, setText] = useState("");
  const [bulkLines, setBulkLines] = useState("");
  const [lang, setLang] = useState("km");
  const [label, setLabel] = useState("0");
  const [bulkDone, setBulkDone] = useState("");
  const [dragging, setDragging] = useState(false);

  const [query, setQuery] = useState("");
  const [filterLang, setFilterLang] = useState("all");
  const [filterLabel, setFilterLabel] = useState("all");
  const [visibleCount, setVisibleCount] = useState(EXAMPLES_PAGE_SIZE);
  const [confirmText, setConfirmText] = useState(null);
  const [removingText, setRemovingText] = useState(null);

  const lineCount = useMemo(() => countNonEmptyLines(bulkLines), [bulkLines]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return examples.filter((item) => {
      if (filterLang !== "all" && item.lang !== filterLang) return false;
      if (filterLabel !== "all" && String(item.label) !== filterLabel) return false;
      if (q && !item.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [examples, query, filterLang, filterLabel]);

  const shown = filtered.slice(0, visibleCount);
  const remaining = filtered.length - shown.length;

  async function handleCsvFile(file) {
    if (!file || busy) return;
    setBulkDone("");
    const latest = await send("examples/import-csv", { csv: await file.text() });
    if (latest) {
      const msg = summarizeImport(latest.result, uiLang);
      setBulkDone(msg);
      notify(msg);
    }
  }

  function downloadSampleCsv() {
    triggerDownload(new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8" }), "sample_examples.csv");
    notify(t("toastSampleCsvDownloaded"));
  }

  async function handleRemove(itemText) {
    setRemovingText(itemText);
    const latest = await send("examples/remove", { value: itemText });
    setRemovingText(null);
    setConfirmText(null);
    if (latest) notify(t("toastExampleRemoved"));
  }

  return (
    <section className="surface-card" aria-label={t("examplesTitle")}>
      <div className="section-head">
        <div>
          <div className="section-title-row">
            <h2>
              {t("examplesTitle")} ({examples.length})
            </h2>
            <span className="status-pill is-retrain">{t("retrainBadge")}</span>
          </div>
          <p>{t("examplesDesc")}</p>
        </div>
        <div className="section-head-actions">
          {examples.length > 0 && (
            <button
              id="download-examples-csv"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={download}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              {t("downloadCsv")}
            </button>
          )}
          <a
            id="open-colab-retrain"
            href={COLAB_NOTEBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-sm"
          >
            {t("openColabRetrain")} ↗
          </a>
        </div>
      </div>

      <div className="add-panel">
        <div className="mode-switch" role="tablist" aria-label={t("examplesTitle")}>
          <button
            id="examples-mode-one"
            type="button"
            role="tab"
            aria-selected={mode === "one"}
            className="mode-btn"
            onClick={() => {
              setMode("one");
              setBulkDone("");
            }}
          >
            {t("addOne")}
          </button>
          <button
            id="examples-mode-many"
            type="button"
            role="tab"
            aria-selected={mode === "many"}
            className="mode-btn"
            onClick={() => {
              setMode("many");
              setBulkDone("");
            }}
          >
            {t("pasteMany")}
          </button>
          <button
            id="examples-mode-csv"
            type="button"
            role="tab"
            aria-selected={mode === "csv"}
            className="mode-btn"
            onClick={() => {
              setMode("csv");
              setBulkDone("");
            }}
          >
            {t("uploadCsv")}
          </button>
        </div>

        {mode === "one" && (
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await send("examples", { text, lang, label: Number(label) })) {
                setText("");
                notify(t("toastExampleAdded"));
              }
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="example">
                {t("sentenceLabel")}
              </label>
              <textarea
                id="example"
                className="textarea"
                rows={2}
                maxLength={2000}
                required
                placeholder={t("sentencePlaceholder")}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </div>
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="example-lang">
                  {t("languageLabel")}
                </label>
                <select
                  id="example-lang"
                  className="select"
                  value={lang}
                  onChange={(event) => setLang(event.target.value)}
                >
                  {Object.keys(LANGUAGES).map((code) => (
                    <option key={code} value={code}>
                      {languageLabel(code, uiLang)}
                    </option>
                  ))}
                </select>
              </div>
              <LabelToggle idPrefix="example" label={label} setLabel={setLabel} t={t} />
            </div>
            <div>
              <button id="example-add" type="submit" className="btn btn-primary" disabled={busy}>
                {busy && <span className="spinner" aria-hidden="true" />}
                {t("addExample")}
              </button>
            </div>
          </form>
        )}

        {mode === "many" && (
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              setBulkDone("");
              const latest = await send("examples/import", {
                lines: bulkLines,
                lang,
                label: Number(label),
              });
              if (latest) {
                const msg = summarizeImport(latest.result, uiLang);
                setBulkDone(msg);
                setBulkLines("");
                notify(msg);
              }
            }}
          >
            <div className="field">
              <div className="field-header">
                <label className="field-label" htmlFor="examples-bulk-lines">
                  {t("pasteExamplesLabel")}
                </label>
                <span className="char-counter">
                  {lineCount} {lineCount === 1 ? t("lineReady") : t("linesReady")}
                </span>
              </div>
              <textarea
                id="examples-bulk-lines"
                className="textarea"
                rows={5}
                required
                placeholder={t("pasteExamplesPlaceholder")}
                value={bulkLines}
                onChange={(event) => setBulkLines(event.target.value)}
              />
            </div>
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="bulk-lang">
                  {t("languageLabel")}
                </label>
                <select
                  id="bulk-lang"
                  className="select"
                  value={lang}
                  onChange={(event) => setLang(event.target.value)}
                >
                  {Object.keys(LANGUAGES).map((code) => (
                    <option key={code} value={code}>
                      {languageLabel(code, uiLang)}
                    </option>
                  ))}
                </select>
              </div>
              <LabelToggle idPrefix="bulk" label={label} setLabel={setLabel} t={t} />
            </div>
            <div className="form-footer-row">
              <span className="field-hint">{t("appendNoteExamples")}</span>
              <button
                id="examples-bulk-submit"
                type="submit"
                className="btn btn-primary"
                disabled={busy || lineCount === 0}
              >
                {busy && <span className="spinner" aria-hidden="true" />}
                {busy ? t("adding") : t("addAllExamples")}
              </button>
            </div>
            {bulkDone && (
              <div className="banner banner-success" role="status">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>{bulkDone}</span>
              </div>
            )}
          </form>
        )}

        {mode === "csv" && (
          <div className="form-stack">
            <div
              className={`dropzone${dragging ? " is-dragging" : ""}${busy ? " is-disabled" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={async (event) => {
                event.preventDefault();
                setDragging(false);
                const [file] = event.dataTransfer.files;
                await handleCsvFile(file);
              }}
            >
              <div className="dropzone-icon" aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
              <span className="dropzone-title">
                {busy ? t("dropCsvImporting") : t("dropCsvTitle")}
              </span>
              <span className="dropzone-sub">{t("dropCsvSub")}</span>
              <input
                id="csv"
                className="dropzone-input"
                type="file"
                accept=".csv,text/csv"
                aria-label={t("dropCsvSub")}
                disabled={busy}
                onChange={async (event) => {
                  const input = event.target;
                  const [file] = input.files;
                  await handleCsvFile(file);
                  input.value = "";
                }}
              />
            </div>

            <div className="form-footer-row">
              <span className="field-hint">{t("appendNoteExamples")}</span>
              <button
                id="download-sample-csv"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={downloadSampleCsv}
              >
                {t("downloadSampleCsv")}
              </button>
            </div>

            {bulkDone && (
              <div className="banner banner-success" role="status">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>{bulkDone}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {examples.length > 0 && (
        <>
          <div className="filter-bar">
            <div className="field">
              <label className="sr-only" htmlFor="examples-search">
                {t("searchExamplesPlaceholder")}
              </label>
              <input
                id="examples-search"
                className="input"
                type="search"
                placeholder={t("searchExamplesPlaceholder")}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(EXAMPLES_PAGE_SIZE);
                }}
              />
            </div>
            <div className="field">
              <label className="sr-only" htmlFor="examples-filter-lang">
                {t("languageLabel")}
              </label>
              <select
                id="examples-filter-lang"
                className="select"
                value={filterLang}
                onChange={(event) => {
                  setFilterLang(event.target.value);
                  setVisibleCount(EXAMPLES_PAGE_SIZE);
                }}
              >
                <option value="all">{t("allLanguages")}</option>
                {Object.keys(LANGUAGES).map((code) => (
                  <option key={code} value={code}>
                    {languageLabel(code, uiLang)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="sr-only" htmlFor="examples-filter-label">
                {t("thisIsLabel")}
              </label>
              <select
                id="examples-filter-label"
                className="select"
                value={filterLabel}
                onChange={(event) => {
                  setFilterLabel(event.target.value);
                  setVisibleCount(EXAMPLES_PAGE_SIZE);
                }}
              >
                <option value="all">{t("allLabels")}</option>
                <option value="1">{t("rude")}</option>
                <option value="0">{t("fine")}</option>
              </select>
            </div>
          </div>

          <div className="filter-meta">
            <span>
              {t("showing")} {shown.length} {t("of")} {filtered.length} {t("matching")}
            </span>
          </div>
        </>
      )}

      {examples.length === 0 ? (
        <p className="empty-state">{t("noExamplesYet")}</p>
      ) : filtered.length === 0 ? (
        <p className="empty-state">{t("noExamplesMatch")}</p>
      ) : (
        <>
          <ul className="item-list">
            {shown.map((item) => {
              const confirming = confirmText === item.text;
              const removing = removingText === item.text;
              return (
                <li key={item.text} className="item-row">
                  <div className="item-body">
                    <span className="item-text">{item.text}</span>
                    <div className="item-tags">
                      <span className={`tag ${item.label ? "tag-rude" : "tag-fine"}`}>
                        {item.label ? t("rude") : t("fine")}
                      </span>
                      <span className="tag">{languageLabel(item.lang, uiLang)}</span>
                    </div>
                  </div>
                  <div className="item-actions">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={removing}
                          onClick={() => handleRemove(item.text)}
                        >
                          {removing && <span className="spinner" aria-hidden="true" />}
                          {t("confirm")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={removing}
                          onClick={() => setConfirmText(null)}
                        >
                          {t("cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        disabled={busy}
                        aria-label={`${t("remove")} ${item.text}`}
                        onClick={() => setConfirmText(item.text)}
                      >
                        {t("remove")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {remaining > 0 && (
            <div className="list-footer">
              <button
                id="examples-show-more"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVisibleCount((count) => count + EXAMPLES_PAGE_SIZE)}
              >
                {t("showMore")} {Math.min(EXAMPLES_PAGE_SIZE, remaining)} {t("more")} ({remaining}{" "}
                {t("remaining")})
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function LiveTestPanel({ send, password, notify, uiLang, t }) {
  const [input, setInput] = useState("");
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [showJson, setShowJson] = useState(false);
  const [results, setResults] = useState([]);
  const [error, setError] = useState("");

  const allLines = useMemo(
    () => input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
    [input],
  );
  const linesToTest = allLines.slice(0, MAX_LIVE_TEST_LINES);

  async function runLiveTest(event, overrideText) {
    if (event) event.preventDefault();
    const source = typeof overrideText === "string" ? overrideText : input;
    const targets = source
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, MAX_LIVE_TEST_LINES);
    if (targets.length === 0 || testing) return;
    setTesting(true);
    setError("");
    setResults([]);
    setProgress({ done: 0, total: targets.length });
    const collected = [];
    try {
      for (let i = 0; i < targets.length; i += 1) {
        const line = targets[i];
        const reply = await call("/admin/api/check", { body: { text: line }, password });
        const payload = await reply.json();
        collected.push({
          id: `${Date.now()}-${i}`,
          text: line,
          payload,
          lang: guessLang(line),
          savedLabel: null, // null | "fine" | "rude" | "exists"
          saving: false,
          rechecking: false,
          wordOpen: false,
          wordInput: "",
          wordSaving: false,
          wordSaved: "",
        });
        setProgress({ done: i + 1, total: targets.length });
        setResults([...collected]);
      }
    } catch (problem) {
      setError(problem.message);
    } finally {
      setTesting(false);
    }
  }

  function patchRow(id, update) {
    setResults((prev) => prev.map((row) => (row.id === id ? { ...row, ...update } : row)));
  }

  async function recheckRow(row) {
    patchRow(row.id, { rechecking: true });
    try {
      const reply = await call("/admin/api/check", { body: { text: row.text }, password });
      const payload = await reply.json();
      patchRow(row.id, { payload, rechecking: false });
    } catch (problem) {
      patchRow(row.id, { rechecking: false });
      setError(problem.message);
    }
  }

  async function saveExample(row, numericLabel) {
    patchRow(row.id, { saving: true });
    try {
      await send(
        "examples",
        { text: row.text, lang: row.lang, label: numericLabel },
        { silentError: true },
      );
      const kind = numericLabel === 1 ? "rude" : "fine";
      patchRow(row.id, { saving: false, savedLabel: kind });
      notify(numericLabel === 1 ? t("savedRude") : t("savedFine"));
    } catch (problem) {
      const exists = /already in the list/i.test(problem.message);
      patchRow(row.id, { saving: false, savedLabel: exists ? "exists" : null });
      if (exists) notify(t("alreadySaved"), "info");
      else setError(problem.message);
    }
  }

  async function blockWord(row) {
    const candidate = row.wordInput.trim();
    if (!candidate) return;
    patchRow(row.id, { wordSaving: true });
    try {
      await send("words", { word: candidate }, { silentError: true });
      patchRow(row.id, { wordSaving: false, wordSaved: candidate, wordInput: "", wordOpen: false });
      notify(`${t("blockedToast")}: ${candidate}`);
      await recheckRow(row);
    } catch (problem) {
      const exists = /already in the list/i.test(problem.message);
      patchRow(row.id, { wordSaving: false });
      if (exists) {
        patchRow(row.id, { wordSaved: candidate, wordOpen: false });
        notify(t("alreadySaved"), "info");
        await recheckRow(row);
      } else {
        setError(problem.message);
      }
    }
  }

  function handleLiveKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && linesToTest.length > 0 && !testing) {
      event.preventDefault();
      runLiveTest();
    }
  }

  return (
    <section className="surface-card" aria-label={t("liveTestTitle")}>
      <div className="section-head">
        <div>
          <div className="section-title-row">
            <h2>{t("liveTestTitle")}</h2>
            <span className="status-pill is-instant">{t("liveTestBadge")}</span>
          </div>
          <p>{t("liveTestDesc")}</p>
        </div>
        <label className="json-toggle">
          <input
            id="live-test-json-toggle"
            type="checkbox"
            checked={showJson}
            onChange={(event) => setShowJson(event.target.checked)}
          />
          <span>{t("showRawJson")}</span>
        </label>
      </div>

      <form className="form-stack" onSubmit={runLiveTest}>
        <div className="field">
          <div className="field-header">
            <label className="field-label" htmlFor="live-test-input">
              {t("liveTestInputLabel")}
            </label>
            <span className="char-counter">
              {allLines.length} {allLines.length === 1 ? t("wishReady") : t("wishesReady")}
            </span>
          </div>
          <textarea
            id="live-test-input"
            className="textarea"
            rows={4}
            placeholder={t("liveTestPlaceholder")}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleLiveKeyDown}
          />
          {allLines.length > MAX_LIVE_TEST_LINES && (
            <span className="field-hint">{t("maxLinesNotice")}</span>
          )}
        </div>

        <div className="samples-row">
          <button
            id="live-test-load-qa"
            type="button"
            className="sample-chip"
            disabled={testing}
            onClick={() => {
              setInput(QA_TEST_WISHES);
              runLiveTest(null, QA_TEST_WISHES);
            }}
          >
            {t("loadQaWishes")}
          </button>
        </div>

        <div className="action-bar">
          <button
            id="live-test-clear"
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={testing || (!input && results.length === 0)}
            onClick={() => {
              setInput("");
              setResults([]);
              setError("");
            }}
          >
            {t("clear")}
          </button>
          <div className="action-bar-right">
            <span className="shortcut-hint">
              <kbd className="kbd">{IS_MAC ? "⌘" : "Ctrl"}</kbd> + <kbd className="kbd">Enter</kbd>
            </span>
            <button
              id="live-test-submit"
              type="submit"
              className="btn btn-primary"
              disabled={testing || linesToTest.length === 0}
            >
              {testing && <span className="spinner" aria-hidden="true" />}
              {testing
                ? `${t("testingProgress")} ${progress.done} / ${progress.total}…`
                : t("runTest")}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="banner banner-error" style={{ marginTop: "1rem" }} role="alert">
          <span>{error}</span>
        </div>
      )}

      {results.length === 0 && !testing ? (
        <p className="empty-state" style={{ marginTop: "1.25rem" }}>
          {t("liveTestEmpty")}
        </p>
      ) : (
        <div className="live-results">
          {results.map((row) => {
            const tier = riskTier(row.payload.score, row.payload.flagged);
            const pct = Math.round(row.payload.score * 100);
            const badgeText =
              tier === "rude"
                ? t("verdictRude")
                : tier === "borderline"
                  ? t("verdictBorderline")
                  : t("verdictFine");

            return (
              <article key={row.id} className={`live-test-card is-${tier}`}>
                <div className="live-test-top">
                  <div className="live-test-text">{row.text}</div>
                  <div className="live-test-score">
                    <span className={`tag tag-${tier}`}>{badgeText}</span>
                    <strong className="live-score-num">{pct}%</strong>
                  </div>
                </div>

                <ScoreMeter
                  score={row.payload.score}
                  flagged={row.payload.flagged}
                  label={t("meterLabel")}
                  cutoffLabel={t("thresholdCutoff")}
                />

                {row.payload.model_version && (
                  <div className="live-test-meta">
                    <span className="mono-badge">{row.payload.model_version}</span>
                  </div>
                )}

                {showJson && (
                  <pre className="json-preview">{JSON.stringify(row.payload, null, 2)}</pre>
                )}

                <div className="fix-toolbar">
                  <select
                    className="select select-compact"
                    aria-label={t("languageLabel")}
                    value={row.lang}
                    onChange={(event) => patchRow(row.id, { lang: event.target.value })}
                  >
                    {Object.keys(LANGUAGES).map((code) => (
                      <option key={code} value={code}>
                        {languageLabel(code, uiLang)}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={row.saving || row.savedLabel === "fine" || row.savedLabel === "exists"}
                    onClick={() => saveExample(row, 0)}
                  >
                    {row.savedLabel === "fine"
                      ? `${t("savedFine")} ✓`
                      : row.savedLabel === "exists"
                        ? t("alreadySaved")
                        : t("saveAsFine")}
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={row.saving || row.savedLabel === "rude" || row.savedLabel === "exists"}
                    onClick={() => saveExample(row, 1)}
                  >
                    {row.savedLabel === "rude"
                      ? `${t("savedRude")} ✓`
                      : row.savedLabel === "exists"
                        ? t("alreadySaved")
                        : t("saveAsRude")}
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={row.rechecking || testing}
                    onClick={() => recheckRow(row)}
                  >
                    {row.rechecking ? t("rechecking") : t("recheck")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ApiKeysPanel({ apiKeysInfo, setApiKeysInfo, password, notify, t }) {
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [createdKey, setCreatedKey] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [snippetMode, setSnippetMode] = useState("single");
  const [error, setError] = useState("");

  const apiBase =
    API_URL || (typeof window !== "undefined" ? window.location.origin : "https://kuyrathdaro-kh-en-wish-moderator.hf.space");

  const curlSnippet =
    snippetMode === "single"
      ? `curl -X POST "${apiBase}/v1/check" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: $WISH_MOD_API_KEY" \\\n  -d '{"text": "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល"}'`
      : `curl -X POST "${apiBase}/v1/check/batch" \\\n  -H "Content-Type: application/json" \\\n  -H "X-API-Key: $WISH_MOD_API_KEY" \\\n  -d '{"texts": ["សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល", "Wishing you both love and happiness!"]}'`;

  const jsSnippet =
    snippetMode === "single"
      ? `// Run on your wedding site's server/backend (never in browser code)\nconst res = await fetch("${apiBase}/v1/check", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "X-API-Key": process.env.WISH_MOD_API_KEY,\n  },\n  body: JSON.stringify({ text: wishMessage }),\n});\nconst { flagged, score, reason } = await res.json();`
      : `// Check up to 50 wishes in one server-side request\nconst res = await fetch("${apiBase}/v1/check/batch", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "X-API-Key": process.env.WISH_MOD_API_KEY,\n  },\n  body: JSON.stringify({ texts: wishMessages }),\n});\nconst { results } = await res.json();`;

  async function copyText(text, marker) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(marker);
      window.setTimeout(() => setCopiedId((cur) => (cur === marker ? "" : cur)), 2000);
    } catch {
      setError(t("clipboardDenied"));
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    const label = name.trim();
    if (!label || creating) return;
    setCreating(true);
    setError("");
    try {
      const reply = await (
        await call("/admin/api/keys", { body: { name: label }, password })
      ).json();
      setApiKeysInfo({
        keys: Array.isArray(reply.keys) ? reply.keys : [],
        has_env_key: Boolean(reply.has_env_key),
      });
      setCreatedKey(reply.key || "");
      setName("");
      notify(t("toastKeyCreated"));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id) {
    setRevokingId(id);
    setError("");
    try {
      const reply = await (
        await call("/admin/api/keys/revoke", { body: { id }, password })
      ).json();
      setApiKeysInfo({
        keys: Array.isArray(reply.keys) ? reply.keys : [],
        has_env_key: Boolean(reply.has_env_key),
      });
      setConfirmId(null);
      notify(t("toastKeyRevoked"));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <section className="surface-card panel-stack" aria-label={t("apiKeysTitle")}>
      <div className="section-head">
        <div>
          <div className="section-title-row">
            <h2>{t("apiKeysTitle")}</h2>
            <span className="status-pill is-instant">{t("unlimitedBadge")}</span>
          </div>
          <p className="section-desc">{t("apiKeysDesc")}</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="banner banner-error">
          <span>{error}</span>
        </div>
      )}

      {createdKey && (
        <div className="key-reveal-box" role="status">
          <div className="key-reveal-head">
            <strong>{t("newKeyBannerTitle")}</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setCreatedKey("")}
            >
              {t("dismiss")}
            </button>
          </div>
          <p className="key-reveal-body">{t("newKeyBannerBody")}</p>
          <div className="key-reveal-row">
            <code className="key-secret" id="created-api-key">
              {createdKey}
            </code>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => copyText(createdKey, "new-key")}
            >
              {copiedId === "new-key" ? t("copiedKey") : t("copyKey")}
            </button>
          </div>
        </div>
      )}

      <form className="inline-add-form" onSubmit={handleCreate}>
        <div className="field">
          <label className="field-label" htmlFor="new-api-key-name">
            {t("newKeyLabel")}
          </label>
          <input
            id="new-api-key-name"
            type="text"
            className="input"
            maxLength={80}
            placeholder={t("newKeyPlaceholder")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>
        <button
          id="create-api-key-btn"
          type="submit"
          className="btn btn-primary"
          disabled={creating || !name.trim()}
        >
          {creating && <span className="spinner" aria-hidden="true" />}
          {creating ? t("creatingKey") : t("createKey")}
        </button>
      </form>

      {apiKeysInfo.has_env_key && (
        <div className="banner banner-info">
          <span>{t("envKeyActive")}</span>
        </div>
      )}

      {apiKeysInfo.keys.length === 0 ? (
        <div className="empty-state">
          <p>{t("noApiKeysYet")}</p>
        </div>
      ) : (
        <ul className="item-list">
          {apiKeysInfo.keys.map((item) => (
            <li key={item.id} className="item-row">
              <div className="item-main">
                <div className="item-text">{item.name}</div>
                <div className="item-meta">
                  <span className="mono-badge">{item.prefix}</span>
                  <span>
                    {t("createdLabel")}: {item.created_at}
                  </span>
                </div>
              </div>
              <div className="item-actions">
                {confirmId === item.id ? (
                  <>
                    <span className="confirm-prompt">{t("revokeConfirm")}</span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={revokingId === item.id}
                      onClick={() => handleRevoke(item.id)}
                    >
                      {t("yes")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={revokingId === item.id}
                      onClick={() => setConfirmId(null)}
                    >
                      {t("no")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    disabled={revokingId === item.id}
                    onClick={() => setConfirmId(item.id)}
                  >
                    {t("revoke")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="integration-stack">
        <div className="section-head">
          <div>
            <h3>{t("integrationTitle")}</h3>
            <p className="section-desc">{t("integrationDesc")}</p>
          </div>
          <div className="mode-switch" role="tablist" aria-label={t("integrationTitle")}>
            <button
              type="button"
              role="tab"
              aria-selected={snippetMode === "single"}
              className="mode-btn"
              onClick={() => setSnippetMode("single")}
            >
              {t("snippetSingle")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={snippetMode === "batch"}
              className="mode-btn"
              onClick={() => setSnippetMode("batch")}
            >
              {t("snippetBatch")}
            </button>
          </div>
        </div>

        <div className="code-block-wrap">
          <div className="code-block-head">
            <span>JavaScript / Node (fetch)</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => copyText(jsSnippet, "js")}
            >
              {copiedId === "js" ? t("copiedKey") : t("copyCode")}
            </button>
          </div>
          <pre className="code-block">
            <code>{jsSnippet}</code>
          </pre>
        </div>

        <div className="code-block-wrap">
          <div className="code-block-head">
            <span>cURL</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => copyText(curlSnippet, "curl")}
            >
              {copiedId === "curl" ? t("copiedKey") : t("copyCode")}
            </button>
          </div>
          <pre className="code-block">
            <code>{curlSnippet}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}

