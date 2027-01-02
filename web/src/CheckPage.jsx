import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "./api.js";
import ScoreMeter, { riskTier } from "./components/ScoreMeter.jsx";
import { BATCH_SAMPLE_TEXT, SAMPLES, parseModelLink } from "./i18n.js";

const MAX_LENGTH = 2000;
const MAX_HISTORY = 8;
const MAX_BATCH_LINES = 15;
const DEFAULT_MODEL_URL = "https://huggingface.co/kuyrathdaro/xlmr-kh-en-wish-moderator";
const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || "");

function csvCell(value) {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) || /^[=+\-@]/.test(s.trimStart()) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function modelHubUrl(version) {
  return parseModelLink(version).url || DEFAULT_MODEL_URL;
}

export default function CheckPage({ t, apiStatus, modelVersion, onModelVersion }) {
  const [mode, setMode] = useState("single");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);

  const [batchText, setBatchText] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchSlow, setBatchSlow] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 });
  const [batchRows, setBatchRows] = useState([]);
  const [batchError, setBatchError] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [copiedSafe, setCopiedSafe] = useState(false);
  const batchRunRef = useRef(0);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    if (!batchBusy) {
      setBatchSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setBatchSlow(true), 3000);
    return () => window.clearTimeout(timer);
  }, [batchBusy]);

  const allBatchLines = useMemo(
    () =>
      batchText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [batchText]
  );

  async function runCheck(overrideText) {
    const candidate = typeof overrideText === "string" ? overrideText : text;
    if (!candidate.trim() || busy) return;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const reply = await call("/web/check", { body: { text: candidate } });
      const data = await reply.json();
      setResult(data);
      if (data.model_version && onModelVersion) onModelVersion(data.model_version);
      setHistory((prev) => {
        const cleaned = prev.filter((item) => item.text !== candidate);
        return [{ text: candidate, result: data, id: Date.now() }, ...cleaned].slice(0, MAX_HISTORY);
      });
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  async function runBatchCheck(overrideText) {
    const source = typeof overrideText === "string" ? overrideText : batchText;
    const lines = source
      .split(/\r?\n/)
      .map((line) => line.trim().slice(0, MAX_LENGTH))
      .filter(Boolean)
      .slice(0, MAX_BATCH_LINES);
    if (!lines.length || batchBusy) return;

    const runId = ++batchRunRef.current;
    setBatchBusy(true);
    setBatchError("");
    setBatchRows([]);
    setBatchFilter("all");
    setBatchProgress({ done: 0, total: lines.length });

    try {
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const reply = await call("/web/check", { body: { text: line } });
        const data = await reply.json();
        if (batchRunRef.current !== runId) return;
        if (data.model_version && onModelVersion) onModelVersion(data.model_version);
        setBatchRows((prev) => [
          ...prev,
          { id: `${runId}-${i}`, index: i + 1, text: line, result: data },
        ]);
        setBatchProgress({ done: i + 1, total: lines.length });
      }
    } catch (problem) {
      if (batchRunRef.current !== runId) return;
      setBatchError(problem.message);
    } finally {
      if (batchRunRef.current === runId) setBatchBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    runCheck();
  }

  function submitBatch(event) {
    event.preventDefault();
    runBatchCheck();
  }

  function handleKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && text.trim() && !busy) {
      event.preventDefault();
      runCheck();
    }
  }

  function handleBatchKeyDown(event) {
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key === "Enter" &&
      allBatchLines.length > 0 &&
      !batchBusy
    ) {
      event.preventDefault();
      runBatchCheck();
    }
  }

  function clickSample(sampleText) {
    if (busy) return;
    setText(sampleText);
    runCheck(sampleText);
  }

  function loadHistory(entry) {
    setText(entry.text);
    setResult(entry.result);
    setError("");
  }

  function verdictLabel(tierValue) {
    if (tierValue === "rude") return t("verdictRude");
    if (tierValue === "borderline") return t("verdictBorderline");
    return t("verdictFine");
  }

  function clearBatch() {
    batchRunRef.current += 1;
    setBatchBusy(false);
    setBatchText("");
    setBatchRows([]);
    setBatchError("");
    setBatchFilter("all");
    setCopiedSafe(false);
    setBatchProgress({ done: 0, total: 0 });
  }

  async function copySafeWishes() {
    const safeLines = batchRows.filter((row) => !row.result.flagged).map((row) => row.text);
    if (!safeLines.length) return;
    try {
      await navigator.clipboard.writeText(safeLines.join("\n"));
      setCopiedSafe(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedSafe(false), 2000);
    } catch {
      setBatchError(t("clipboardDenied"));
    }
  }

  function downloadBatchCsv() {
    if (!batchRows.length) return;
    const header = "wish,verdict,score_percent,layer,model_version";
    const lines = batchRows.map((row) => {
      const rowTier = riskTier(row.result.score, row.result.flagged);
      const verdict = rowTier === "rude" ? "rude" : rowTier === "borderline" ? "borderline" : "safe";
      const pct = Math.round(row.result.score * 100);
      return [
        csvCell(row.text),
        verdict,
        pct,
        csvCell(row.result.reason),
        csvCell(row.result.model_version ?? ""),
      ].join(",");
    });
    const csv = `\ufeff${header}\n${lines.join("\n")}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "wish_check_results.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const nearLimit = text.length > 1800;
  const percent = result ? Math.round(result.score * 100) : 0;
  const tier = result ? riskTier(result.score, result.flagged) : null;
  const verdictHeading = tier ? verdictLabel(tier) : t("verdictFine");
  const verdictSub =
    tier === "rude"
      ? t("verdictRudeSub")
      : tier === "borderline"
        ? t("verdictBorderlineSub")
        : t("verdictFineSub");

  const safeCount = batchRows.filter(
    (row) => !row.result.flagged && riskTier(row.result.score, row.result.flagged) === "fine"
  ).length;
  const borderlineCount = batchRows.filter(
    (row) => !row.result.flagged && riskTier(row.result.score, row.result.flagged) === "borderline"
  ).length;
  const rudeCount = batchRows.filter((row) => row.result.flagged).length;
  const totalSafeCount = safeCount + borderlineCount;
  const filteredBatchRows = batchRows.filter((row) => {
    if (batchFilter === "rude") return row.result.flagged;
    if (batchFilter === "safe") return !row.result.flagged;
    return true;
  });

  return (
    <div className="checker-stack">
      <div className="page-intro">
        <h1>{t("checkTitle")}</h1>
        <p>{t("checkSubtitle")}</p>
      </div>

      <div className="checker-mode-row">
        <div className="mode-switch" role="tablist" aria-label={t("checkTitle")}>
          <button
            id="checker-mode-single"
            type="button"
            role="tab"
            aria-selected={mode === "single"}
            className="mode-btn"
            onClick={() => setMode("single")}
          >
            {t("modeSingle")}
          </button>
          <button
            id="checker-mode-batch"
            type="button"
            role="tab"
            aria-selected={mode === "batch"}
            className="mode-btn"
            onClick={() => setMode("batch")}
          >
            {t("modeBatch")}
          </button>
        </div>
      </div>

      {mode === "single" ? (
        <div className="single-stack">
          <section className="surface-card checker-composer" aria-label={t("wishMessage")}>
            <form className="form-stack" onSubmit={submit}>
              <div className="field">
                <div className="field-header">
                  <label className="field-label" htmlFor="text">
                    {t("wishMessage")}
                  </label>
                  <span className={`char-counter${nearLimit ? " is-near-limit" : ""}`}>
                    {text.length.toLocaleString()} / {MAX_LENGTH.toLocaleString()}
                  </span>
                </div>
                <textarea
                  id="text"
                  className="textarea textarea-check"
                  rows={5}
                  maxLength={MAX_LENGTH}
                  required
                  placeholder={t("wishPlaceholder")}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setResult(null);
                    setError("");
                  }}
                  onKeyDown={handleKeyDown}
                />
              </div>

              <div className="samples-row" aria-label={t("tryExample")}>
                <span className="samples-label">{t("tryExample")}</span>
                {SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    id={sample.id}
                    type="button"
                    className={`sample-chip${text === sample.text ? " is-active" : ""}`}
                    disabled={busy}
                    onClick={() => clickSample(sample.text)}
                  >
                    {t(sample.labelKey)}
                  </button>
                ))}
              </div>

              {slow && <p className="cold-start-hint">{t("wakingUp")}</p>}

              <div className="action-bar">
                <div className="action-bar-left">
                  <button
                    id="check-clear"
                    type="button"
                    className="btn btn-secondary"
                    disabled={!text || busy}
                    onClick={() => {
                      setText("");
                      setResult(null);
                      setError("");
                    }}
                  >
                    {t("clear")}
                  </button>
                </div>
                <div className="action-bar-right">
                  <span className="shortcut-hint">
                    <kbd className="kbd">{IS_MAC ? "⌘" : "Ctrl"}</kbd> +{" "}
                    <kbd className="kbd">Enter</kbd>
                  </span>
                  <button
                    id="check-submit"
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy || !text.trim()}
                  >
                    {busy && <span className="spinner" aria-hidden="true" />}
                    {busy ? t("checking") : t("checkWish")}
                  </button>
                </div>
              </div>
            </form>
          </section>

          {(busy || result || error) && (
            <section
              className={`surface-card decision-card decision-reveal${result ? ` is-${tier}` : ""}`}
              aria-label={t("decisionTitle")}
              aria-live="polite"
            >
              <div className="decision-card-head">
                <h2 className="decision-label">{t("decisionTitle")}</h2>
              </div>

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

              {!error && busy && !result && (
                <div className="decision-skeleton" aria-label={t("checkingSkeleton")}>
                  <div className="skeleton-top">
                    <div className="skeleton-circle" />
                    <div className="skeleton-lines">
                      <div className="skeleton-bar w-40" />
                      <div className="skeleton-bar w-70" />
                    </div>
                    <div className="skeleton-bar skeleton-score" />
                  </div>
                  <div className="skeleton-bar skeleton-meter" />
                  <div className="skeleton-rows">
                    <div className="skeleton-bar skeleton-row" />
                    <div className="skeleton-bar skeleton-row" />
                  </div>
                </div>
              )}

              {!error && result && (
                <div className="decision-body">
                  <div className="result-top">
                    <div className="result-verdict">
                      <div className="result-icon" aria-hidden="true">
                        {tier === "rude" ? (
                          <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                            <path d="M12 9v4" />
                            <path d="M12 17h.01" />
                          </svg>
                        ) : tier === "borderline" ? (
                          <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 8v4" />
                            <path d="M12 16h.01" />
                          </svg>
                        ) : (
                          <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        )}
                      </div>
                      <div>
                        <strong className="result-heading">{verdictHeading}</strong>
                        <p className="result-sub">{verdictSub}</p>
                      </div>
                    </div>
                    <div className="result-score-box">
                      <div className="result-score-value">{percent}%</div>
                      <div className="result-score-label">{t("rudenessScore")}</div>
                    </div>
                  </div>

                  <ScoreMeter
                    score={result.score}
                    flagged={result.flagged}
                    label={t("meterLabel")}
                    cutoffLabel={t("thresholdCutoff")}
                  />
                </div>
              )}
            </section>
          )}

          {history.length > 0 && (
            <section className="surface-card history-card" aria-label={t("recentChecks")}>
              <div className="history-head">
                <div className="history-title-wrap">
                  <h2>{t("recentChecks")}</h2>
                  <span className="history-hint">{t("recentChecksHint")}</span>
                </div>
                <button
                  id="history-clear"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setHistory([])}
                >
                  {t("clear")}
                </button>
              </div>
              <ul className="history-list">
                {history.map((entry) => {
                  const entryTier = riskTier(entry.result.score, entry.result.flagged);
                  const entryPct = Math.round(entry.result.score * 100);
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className={`history-item${text === entry.text ? " is-active" : ""}`}
                        onClick={() => loadHistory(entry)}
                      >
                        <span className="history-text">{entry.text}</span>
                        <span className={`tag tag-${entryTier}`}>
                          {verdictLabel(entryTier)} · {entryPct}%
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <div className="batch-stack">
          <section className="surface-card checker-composer" aria-label={t("batchInputLabel")}>
            <form className="form-stack" onSubmit={submitBatch}>
              <div className="field">
                <div className="field-header">
                  <label className="field-label" htmlFor="batch-text">
                    {t("batchInputLabel")}
                  </label>
                  <span
                    className={`char-counter${allBatchLines.length > MAX_BATCH_LINES ? " is-near-limit" : ""}`}
                  >
                    {allBatchLines.length}{" "}
                    {allBatchLines.length === 1 ? t("wishReady") : t("wishesReady")}
                  </span>
                </div>
                <textarea
                  id="batch-text"
                  className="textarea textarea-check"
                  rows={7}
                  placeholder={t("batchPlaceholder")}
                  value={batchText}
                  onChange={(event) => {
                    setBatchText(event.target.value);
                    setBatchError("");
                  }}
                  onKeyDown={handleBatchKeyDown}
                />
              </div>

              <div className="samples-row">
                <button
                  id="batch-load-samples"
                  type="button"
                  className="sample-chip"
                  disabled={batchBusy}
                  onClick={() => {
                    setBatchText(BATCH_SAMPLE_TEXT);
                    runBatchCheck(BATCH_SAMPLE_TEXT);
                  }}
                >
                  {t("batchTryExamples")}
                </button>
              </div>

              {allBatchLines.length > MAX_BATCH_LINES && (
                <p className="field-hint">{t("maxLinesNotice")}</p>
              )}
              {batchSlow && <p className="cold-start-hint">{t("wakingUp")}</p>}

              <div className="action-bar">
                <div className="action-bar-left">
                  <button
                    id="batch-clear"
                    type="button"
                    className="btn btn-secondary"
                    disabled={!batchText && batchRows.length === 0 && !batchError}
                    onClick={clearBatch}
                  >
                    {t("clear")}
                  </button>
                </div>
                <div className="action-bar-right">
                  <span className="shortcut-hint">
                    <kbd className="kbd">{IS_MAC ? "⌘" : "Ctrl"}</kbd> +{" "}
                    <kbd className="kbd">Enter</kbd>
                  </span>
                  <button
                    id="batch-submit"
                    type="submit"
                    className="btn btn-primary"
                    disabled={batchBusy || allBatchLines.length === 0}
                  >
                    {batchBusy && <span className="spinner" aria-hidden="true" />}
                    {batchBusy
                      ? `${t("testingProgress")} ${batchProgress.done} / ${batchProgress.total}…`
                      : t("batchCheckAll")}
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section
            className="surface-card"
            aria-label={t("batchResultsTitle")}
            aria-live="polite"
          >
            {batchBusy && batchProgress.total > 0 && (
              <div
                className="batch-progress-track"
                role="progressbar"
                aria-valuenow={batchProgress.done}
                aria-valuemin={0}
                aria-valuemax={batchProgress.total}
              >
                <div
                  className="batch-progress-fill"
                  style={{
                    width: `${Math.max(8, (batchProgress.done / batchProgress.total) * 100)}%`,
                  }}
                />
              </div>
            )}

            <div className="batch-summary-bar">
              <div className="batch-summary-left">
                <h2>{t("batchResultsTitle")}</h2>
                {batchRows.length > 0 && (
                  <div className="batch-summary-counts">
                    <span className="tag tag-fine">
                      {t("verdictFine")}: {safeCount}
                    </span>
                    {borderlineCount > 0 && (
                      <span className="tag tag-borderline">
                        {t("verdictBorderline")}: {borderlineCount}
                      </span>
                    )}
                    <span className="tag tag-rude">
                      {t("verdictRude")}: {rudeCount}
                    </span>
                    <span className="field-hint">
                      {batchRows.length} {t("batchCheckedCount")}
                    </span>
                  </div>
                )}
              </div>

              {batchRows.length > 0 && (
                <div className="batch-controls">
                  {!batchBusy && (
                    <div className="batch-export-actions">
                      {totalSafeCount > 0 && (
                        <button
                          id="batch-copy-safe"
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={copySafeWishes}
                        >
                          {copiedSafe ? t("copiedSafe") : t("copySafeWishes")}
                        </button>
                      )}
                      <button
                        id="batch-download-csv"
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={downloadBatchCsv}
                      >
                        {t("downloadBatchCsv")}
                      </button>
                    </div>
                  )}
                  <div className="script-pills" role="group" aria-label={t("batchResultsTitle")}>
                    {[
                      { value: "all", label: t("batchFilterAll") },
                      { value: "rude", label: t("batchFilterFlagged") },
                      { value: "safe", label: t("batchFilterSafe") },
                    ].map((pill) => (
                      <button
                        key={pill.value}
                        id={`batch-filter-${pill.value}`}
                        type="button"
                        className={`pill-btn${batchFilter === pill.value ? " is-active" : ""}`}
                        aria-pressed={batchFilter === pill.value}
                        onClick={() => setBatchFilter(pill.value)}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {batchError && (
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
                <span>{batchError}</span>
              </div>
            )}

            {batchRows.length === 0 && !batchBusy && !batchError && (
              <p className="empty-state">{t("batchEmptySub")}</p>
            )}

            {batchRows.length > 0 && filteredBatchRows.length === 0 && (
              <p className="empty-state">{t("batchNoFilterMatch")}</p>
            )}

            {filteredBatchRows.length > 0 && (
              <div className="batch-results-list">
                {filteredBatchRows.map((row) => {
                  const rowTier = riskTier(row.result.score, row.result.flagged);
                  const rowPct = Math.round(row.result.score * 100);
                  return (
                    <article key={row.id} className={`batch-row is-${rowTier}`}>
                      <div className="batch-row-top">
                        <span className="batch-row-index">#{row.index}</span>
                        <span className="batch-row-text">{row.text}</span>
                        <div className="batch-row-right">
                          <span className={`tag tag-${rowTier}`}>{verdictLabel(rowTier)}</span>
                          <strong className="live-score-num">{rowPct}%</strong>
                        </div>
                      </div>
                      <ScoreMeter
                        score={row.result.score}
                        flagged={row.result.flagged}
                        label={t("meterLabel")}
                        cutoffLabel={t("thresholdCutoff")}
                      />
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <aside className="notice-strip" aria-label={t("accuracyNoticeTitle")}>
        <div className="notice-item notice-item-full">
          <div className="notice-icon" aria-hidden="true">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="4" y="4" width="16" height="16" rx="2" />
              <rect x="9" y="9" width="6" height="6" />
              <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
            </svg>
          </div>
          <div className="notice-copy">
            <strong>{t("modelNoticeTitle")}</strong>
            <p>{t("modelNoticeBody")}</p>
            <div className="notice-link-row">
              <a
                href={modelHubUrl(modelVersion)}
                target="_blank"
                rel="noopener noreferrer"
                className={`model-live-pill is-${apiStatus || "online"}`}
                title={t("viewModelOnHf")}
              >
                <span className="model-live-dot" aria-hidden="true" />
                <span className="model-live-name">
                  {modelVersion || "kuyrathdaro/xlmr-kh-en-wish-moderator"}
                </span>
                <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
        </div>

        <div className="notice-item">
          <div className="notice-icon" aria-hidden="true">
            <svg
              width="17"
              height="17"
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
          <div className="notice-copy">
            <strong>{t("privacyNoticeTitle")}</strong>
            <p>{t("privacyNoticeBody")}</p>
          </div>
        </div>
        <div className="notice-item">
          <div className="notice-icon is-warning" aria-hidden="true">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4" />
              <path d="M12 16h.01" />
            </svg>
          </div>
          <div className="notice-copy">
            <strong>{t("accuracyNoticeTitle")}</strong>
            <p>{t("accuracyNoticeBody")}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
