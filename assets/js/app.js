/**
 * MIT《How to Speak》· 英语精听精读工作台前端引擎
 * 优先从 episodes/*.json 加载数据，支持 file:// 离线兜底 (window.EMBEDDED_EPISODES)
 */

let currentEpisode = null;
let currentEpisodeMetaList = [];
let CHAPTERS = [];
let VOCAB_LIST = [];
let SENTENCES = [];
let CLOZE_ITEMS = [];
let QUIZ_ITEMS = [];

let fcIndex = 0;
let fcFlipped = false;
let flashcardSource = "builtin";
let masteredSet = new Set();
let notebookItems = [];
let pendingSelection = null;
let allChaptersCollapsed = false;
let activeVocabCat = "all";
let vocabSearchQuery = "";
let localMountedObjectUrl = "";
let isLocalVideoMounted = false;

let currentAudio = null;
let cachedVoices = [];
let speakTimer = null;

function storageKey(suffix) {
  const id = (currentEpisode && currentEpisode.id) || "default";
  return `studyhub:${id}:${suffix}`;
}

function getQueryEpisodeId() {
  try {
    return new URLSearchParams(window.location.search).get("episode") || "";
  } catch (_) {
    return "";
  }
}

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchJson(url) {
  const sep = url.includes("?") ? "&" : "?";
  const res = await fetch(`${url}${sep}_ts=${Date.now()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function loadEpisodeIndex() {
  const preferEmbedded = window.STUDYHUB_SINGLE_FILE === true || window.location.protocol === "file:";
  if (preferEmbedded && Array.isArray(window.EMBEDDED_EPISODE_INDEX) && window.EMBEDDED_EPISODE_INDEX.length) {
    return window.EMBEDDED_EPISODE_INDEX;
  }
  try {
    const data = await fetchJson("episodes/index.json");
    if (Array.isArray(data) && data.length) return data;
  } catch (_) { /* fallback to embedded */ }
  if (typeof window !== "undefined" && Array.isArray(window.EMBEDDED_EPISODE_INDEX) && window.EMBEDDED_EPISODE_INDEX.length) {
    return window.EMBEDDED_EPISODE_INDEX;
  }
  throw new Error("无法加载 episodes/index.json，且未找到离线索引数据");
}

async function loadEpisodePayload(meta) {
  const preferEmbedded = window.STUDYHUB_SINGLE_FILE === true || window.location.protocol === "file:";
  if (preferEmbedded && window.EMBEDDED_EPISODES && window.EMBEDDED_EPISODES[meta.id]) {
    return window.EMBEDDED_EPISODES[meta.id];
  }
  const file = meta.file || `${meta.id}.json`;
  try {
    return await fetchJson(`episodes/${file}`);
  } catch (_) {
    if (typeof window !== "undefined" && window.EMBEDDED_EPISODES && window.EMBEDDED_EPISODES[meta.id]) {
      return window.EMBEDDED_EPISODES[meta.id];
    }
    throw new Error(`无法加载剧集 ${meta.id}`);
  }
}

function populateEpisodeSelect(list, selectedId) {
  currentEpisodeMetaList = list || [];
  const select = document.getElementById("episodeSelect");
  if (!select) return;
  select.innerHTML = currentEpisodeMetaList.map(item => {
    const label = item.titleZh || item.title || item.id;
    const sel = item.id === selectedId ? " selected" : "";
    return `<option value="${escapeHtml(item.id)}"${sel}>${escapeHtml(label)}</option>`;
  }).join("");
}

async function switchEpisode(episodeId) {
  const index = await loadEpisodeIndex();
  const meta = index.find(e => e.id === episodeId) || index[0];
  if (!meta) throw new Error("剧集索引为空");
  const payload = await loadEpisodePayload(meta);
  stopSpeaking();
  clearLocalMountedVideo();
  allChaptersCollapsed = false;
  const toggleBtn = document.getElementById("toggleAllChaptersBtn");
  if (toggleBtn) toggleBtn.textContent = "全部折叠";
  applyEpisode(payload);
  populateEpisodeSelect(index, payload.id);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("episode", payload.id);
    window.history.replaceState({}, "", url.toString());
  } catch (_) { /* ignore under file:// */ }
}

function getCategoryLabelMap(ep) {
  const map = {
    startup: "创业经济学与商业模式",
    sales: "销售谈判与渠道分销",
    case_study: "医疗与消费品实战案例",
    sla: "二语习得理论与核心概念",
    action: "七大实操行动与工具",
    psychology: "心理状态与生理训练",
    macro: "宏观周期与央行政策",
    investing: "投资定价与组合策略",
    geopolitics: "历史周期与地缘政治",
    rhetoric: "演讲修辞与方法论",
    academic: "学术科研与认知表达",
    idiom: "地道口语与隐喻习语",
    delivery: "控场、板书与幻灯片搭配",
    core: "核心高频词"
  };
  if (ep && Array.isArray(ep.vocabCategories)) {
    ep.vocabCategories.forEach(c => {
      if (c && c.key && c.label) map[c.key] = c.label;
    });
  }
  return map;
}

function applyEpisode(episode) {
  currentEpisode = episode;
  CHAPTERS = episode.chapters || [];
  VOCAB_LIST = episode.vocab || [];
  SENTENCES = episode.sentences || [];
  CLOZE_ITEMS = episode.cloze || [];
  QUIZ_ITEMS = episode.quiz || [];

  try {
    masteredSet = new Set(JSON.parse(localStorage.getItem(storageKey("mastered")) || "[]"));
  } catch (_) {
    masteredSet = new Set();
  }
  notebookItems = loadNotebook();
  fcIndex = 0;
  fcFlipped = false;
  flashcardSource = "builtin";
  activeVocabCat = "all";
  vocabSearchQuery = "";
  const searchInput = document.getElementById("vocabSearchInput");
  if (searchInput) searchInput.value = "";

  renderEpisodeMeta();
  renderChapters();
  renderVocabFilters(episode);
  renderVocab("all");
  renderSentences();
  renderFlashcard();
  renderCloze();
  renderQuiz();
  renderWritingPrompt();
  renderNotebook();

  const builtinBtn = document.getElementById("fcSourceBuiltin");
  const notebookBtn = document.getElementById("fcSourceNotebook");
  if (builtinBtn) {
    builtinBtn.classList.add("active");
    builtinBtn.textContent = `内置 ${VOCAB_LIST.length} 词`;
  }
  if (notebookBtn) notebookBtn.classList.remove("active");

  const essay = localStorage.getItem(storageKey("essay")) || "";
  const essayBox = document.getElementById("userEssayBox");
  if (essayBox) {
    essayBox.value = essay;
    updateEssayWordCount(essay);
  }

  const clozeScore = document.getElementById("clozeScore");
  const quizScore = document.getElementById("quizScoreText");
  if (clozeScore) clozeScore.textContent = "";
  if (quizScore) quizScore.textContent = "";
}

function renderEpisodeMeta() {
  const ep = currentEpisode;
  if (!ep) return;

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text || "";
  };

  setText("epShowTag", ep.show || "Study Hub");
  setText("epDurationTag", ep.duration ? `时长 ${ep.duration}` : "");
  setText("epLevelTag", ep.level || "");
  setText("epAccentTag", ep.accent || "");
  setText("epTitle", ep.title || "");
  setText("epTitleZh", ep.titleZh || "");
  setText("epSummary", ep.summaryZh || "");
  document.title = `${ep.titleZh || ep.title} · 视频英语精学工作台`;

  const ytPlayer = document.getElementById("ytPlayer");
  const localPlayer = document.getElementById("localPlayer");
  const ytLink = document.getElementById("ytSourceLink");
  const restoreBtn = document.getElementById("restoreOnlineVideoBtn");

  if (restoreBtn) restoreBtn.hidden = !isLocalVideoMounted;

  if (isLocalVideoMounted && localMountedObjectUrl) {
    if (ytPlayer) {
      ytPlayer.hidden = true;
      ytPlayer.src = "";
    }
    if (localPlayer) {
      localPlayer.hidden = false;
      localPlayer.removeAttribute("poster");
      if (localPlayer.getAttribute("data-src") !== localMountedObjectUrl) {
        localPlayer.src = localMountedObjectUrl;
        localPlayer.setAttribute("data-src", localMountedObjectUrl);
      }
    }
  } else if (ep.videoUrl && !ep.youtubeId) {
    if (ytPlayer) {
      ytPlayer.hidden = true;
      ytPlayer.src = "";
    }
    if (localPlayer) {
      localPlayer.hidden = false;
      if (ep.posterUrl) localPlayer.poster = ep.posterUrl;
      else localPlayer.removeAttribute("poster");
      if (localPlayer.getAttribute("data-src") !== ep.videoUrl) {
        localPlayer.src = ep.videoUrl;
        localPlayer.setAttribute("data-src", ep.videoUrl);
      }
    }
    if (ytLink) {
      ytLink.href = ep.sourceUrl || ep.videoUrl;
      ytLink.textContent = ep.sourceLabel || "查看原推文与视频来源 ↗";
    }
  } else {
    if (localPlayer) {
      localPlayer.pause();
      localPlayer.hidden = true;
      localPlayer.removeAttribute("src");
      localPlayer.removeAttribute("data-src");
    }
    if (ytPlayer) {
      ytPlayer.hidden = false;
      const targetSrc = ep.youtubeId ? `https://www.youtube.com/embed/${ep.youtubeId}?enablejsapi=1&rel=0` : "";
      if (ytPlayer.getAttribute("src") !== targetSrc) {
        ytPlayer.setAttribute("src", targetSrc);
      }
    }
    if (ytLink) {
      ytLink.href = ep.sourceUrl || `https://www.youtube.com/watch?v=${ep.youtubeId || ""}`;
      ytLink.textContent = ep.sourceLabel || "在 YouTube 打开原视频 ↗";
    }
  }

  const nbKeyCode = document.getElementById("notebookKeyCode");
  if (nbKeyCode) nbKeyCode.textContent = storageKey("notebook");

  const presetHint = document.getElementById("notebookPresetHint");
  const presetLen = Array.isArray(ep.presetNotebook) ? ep.presetNotebook.length : 0;
  if (presetHint) {
    presetHint.innerHTML = presetLen
      ? `已为您按全片 ${CHAPTERS.length} 章预先整理了 <strong>${presetLen} 组精选核心生词</strong>（含音标、词性、释义与原句语境），可直接编辑、删减或切到模块 4.1 闪卡复习；在任意 <strong>英文原文、例句或长难句</strong> 上划选 1–8 个词还可随时新增并自动去重。`
      : `提示：在任意 <strong>英文原文、例句或长难句</strong> 上划选 1–8 个英文词，将弹出浮层「加入生词本」与「发音」。收藏后可直接切到模块 4.1 闪卡进行专项复习。`;
  }

  const speakerGrid = document.getElementById("speakerGrid");
  if (speakerGrid && Array.isArray(ep.speakers)) {
    speakerGrid.innerHTML = ep.speakers.map(s => `
      <div class="speaker-item">
        <strong>${escapeHtml(s.name || "")}</strong>
        <span>${escapeHtml(s.blurb || "")}</span>
      </div>
    `).join("");
  }

  const quickNav = document.getElementById("chapterQuickNav");
  if (quickNav && CHAPTERS.length) {
    quickNav.innerHTML = CHAPTERS.map(ch => `
      <button class="quick-pill" onclick="jumpToChapter(${ch.num})" title="${escapeHtml(ch.titleZh || ch.title)}">
        Ch.${ch.num} ${escapeHtml(ch.time)}
      </button>
    `).join("");
  }

  setText("navTimelineBtn", `1. 章节精讲 (${CHAPTERS.length})`);
  setText("navVocabBtn", `2. 核心词库 (${VOCAB_LIST.length})`);
  setText("navSentencesBtn", `3. 长难句拆解 (${SENTENCES.length})`);
  setText("timelineSectionTitle", `模块一：章节时间轴与原声双语精讲（全片 ${CHAPTERS.length} 章）`);
  setText("vocabSectionTitle", `模块二：核心词汇与短语搭配库（${VOCAB_LIST.length} 组）`);
  setText("sentencesSectionTitle", `模块三：核心原声金句与长难句语法拆解（${SENTENCES.length} 句）`);
  updateNotebookNavCount();
}

function jumpToChapter(num) {
  const card = document.getElementById(`chapter-card-${num}`);
  if (!card) return;
  card.classList.remove("collapsed");
  const btn = card.querySelector(".chapter-collapse-btn");
  if (btn) btn.textContent = "收起";
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function toggleChapterCollapse(num) {
  const card = document.getElementById(`chapter-card-${num}`);
  if (!card) return;
  const collapsed = card.classList.toggle("collapsed");
  const btn = card.querySelector(".chapter-collapse-btn");
  if (btn) btn.textContent = collapsed ? "展开" : "收起";
}

function toggleAllChapters() {
  allChaptersCollapsed = !allChaptersCollapsed;
  CHAPTERS.forEach(ch => {
    const card = document.getElementById(`chapter-card-${ch.num}`);
    if (!card) return;
    card.classList.toggle("collapsed", allChaptersCollapsed);
    const btn = card.querySelector(".chapter-collapse-btn");
    if (btn) btn.textContent = allChaptersCollapsed ? "展开" : "收起";
  });
  const toggleBtn = document.getElementById("toggleAllChaptersBtn");
  if (toggleBtn) toggleBtn.textContent = allChaptersCollapsed ? "全部展开" : "全部折叠";
}

function clearLocalMountedVideo() {
  if (localMountedObjectUrl) {
    try { URL.revokeObjectURL(localMountedObjectUrl); } catch (_) {}
    localMountedObjectUrl = "";
  }
  isLocalVideoMounted = false;
  const input = document.getElementById("localVideoInput");
  if (input) input.value = "";
  const restoreBtn = document.getElementById("restoreOnlineVideoBtn");
  if (restoreBtn) restoreBtn.hidden = true;
}

function triggerLocalVideoPicker() {
  const input = document.getElementById("localVideoInput");
  if (input) input.click();
}

function mountLocalVideoFile(file) {
  if (!file) return;
  clearLocalMountedVideo();
  localMountedObjectUrl = URL.createObjectURL(file);
  isLocalVideoMounted = true;
  renderEpisodeMeta();
  showToast(`已挂载本地媒体：${file.name}`);
}

function restoreOnlinePlayer() {
  clearLocalMountedVideo();
  renderEpisodeMeta();
  showToast("已恢复在线播放器");
}

function seekVideo(seconds) {
  const sec = Math.max(0, Number(seconds) || 0);
  if (isLocalVideoMounted || (currentEpisode && currentEpisode.videoUrl && !currentEpisode.youtubeId)) {
    const lp = document.getElementById("localPlayer");
    if (lp) {
      if (lp.readyState >= 1) {
        lp.currentTime = sec;
      } else {
        lp.dataset.pendingSeek = String(sec);
        lp.addEventListener("loadedmetadata", () => {
          const target = Number(lp.dataset.pendingSeek || 0);
          lp.currentTime = target;
        }, { once: true });
      }
      lp.play().catch(() => {});
    }
  } else {
    const iframe = document.getElementById("ytPlayer");
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(JSON.stringify({
        event: "command",
        func: "seekTo",
        args: [sec, true]
      }), "*");
      iframe.contentWindow.postMessage(JSON.stringify({
        event: "command",
        func: "playVideo",
        args: []
      }), "*");
    }
    const ytLink = document.getElementById("ytSourceLink");
    if (ytLink && currentEpisode && currentEpisode.youtubeId) {
      ytLink.href = `https://www.youtube.com/watch?v=${currentEpisode.youtubeId}&t=${sec}s`;
    }
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
  showToast(`已定位播放器至 ${formatSeconds(sec)}`);
}

function formatSeconds(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/* ======================== 语音合成 (TTS) ======================== */

function loadVoices() {
  if (!("speechSynthesis" in window)) return;
  cachedVoices = window.speechSynthesis.getVoices() || [];
  const select = document.getElementById("voiceSelect");
  if (!select || cachedVoices.length === 0) return;

  const currentVal = select.value || "auto-us";
  const enVoices = cachedVoices.filter(v => /^en(-|_)/i.test(v.lang));
  if (enVoices.length === 0) return;

  enVoices.sort((a, b) => scoreVoice(b, "en-US") - scoreVoice(a, "en-US"));
  select.innerHTML = `
    <option value="auto-us">高清美音 (US Auto)</option>
    <option value="auto-uk">高清英音 (UK Auto)</option>
    ${enVoices.map(v => `<option value="${escapeHtml(v.name)}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join("")}
  `;
  if ([...select.options].some(o => o.value === currentVal)) {
    select.value = currentVal;
  }
}

function scoreVoice(voice, targetLang = "en-US") {
  if (!voice) return -999;
  const name = (voice.name || "").toLowerCase();
  const lang = (voice.lang || "").toLowerCase();
  let score = 0;

  if (!lang.startsWith("en")) return -1000;
  if (lang === targetLang.toLowerCase()) score += 40;
  else if (targetLang === "en-US" && lang.includes("us")) score += 35;
  else if (targetLang === "en-GB" && (lang.includes("gb") || lang.includes("uk"))) score += 35;

  if (name.includes("natural") || name.includes("neural")) score += 100;
  if (name.includes("online")) score += 60;
  if (name.includes("google us english") || name.includes("google uk english")) score += 85;
  if (name.includes("premium") || name.includes("enhanced") || name.includes("siri")) score += 75;
  if (/(aria|jenny|guy|ava|andrew|sonia|ryan|libby|emma|brian|daniel|serena|samantha|alex|allison)/i.test(name)) score += 45;
  if (voice.localService === false) score += 30;
  if (name.includes("compact") || name.includes("espeak") || name.includes("festival") || name.includes("mbrola")) score -= 120;
  return score;
}

function pickBestVoice(preferredLang = "en-US") {
  if (!cachedVoices || cachedVoices.length === 0) {
    cachedVoices = ("speechSynthesis" in window) ? window.speechSynthesis.getVoices() : [];
  }
  const select = document.getElementById("voiceSelect");
  const selectedMode = select ? select.value : "auto-us";

  if (selectedMode && selectedMode !== "auto-uk" && selectedMode !== "auto-us") {
    const manual = cachedVoices.find(v => v.name === selectedMode);
    if (manual) return manual;
  }

  const targetLang = selectedMode === "auto-uk" ? "en-GB" : (preferredLang || "en-US");
  const candidates = cachedVoices.filter(v => /^en/i.test(v.lang));
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => scoreVoice(b, targetLang) - scoreVoice(a, targetLang));
  return candidates[0];
}

function stopSpeaking() {
  if (speakTimer) {
    clearTimeout(speakTimer);
    speakTimer = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function onVoiceSelectChange() {
  stopSpeaking();
}

function cleanSpeechText(raw) {
  return String(raw || "")
    .replace(/\.{2,}/g, ", ")
    .replace(/—/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function speakText(text, lang = "en-US", isShortTerm = false) {
  stopSpeaking();
  const cleaned = cleanSpeechText(text);
  if (!cleaned) return;

  const select = document.getElementById("voiceSelect");
  const selectedMode = select ? select.value : "auto-us";
  const useUk = selectedMode === "auto-uk" || (selectedMode !== "auto-us" && lang === "en-GB");

  const wordCount = cleaned.split(/\s+/).length;
  if (isShortTerm || wordCount <= 4) {
    const dictType = useUk ? 1 : 2;
    const dictUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(cleaned)}&type=${dictType}`;
    const audio = new Audio(dictUrl);
    currentAudio = audio;
    let fallbackTriggered = false;
    const triggerFallback = () => {
      if (fallbackTriggered) return;
      fallbackTriggered = true;
      speakWithWebSpeech(cleaned, useUk ? "en-GB" : "en-US");
    };
    audio.onerror = triggerFallback;
    audio.play().catch(triggerFallback);
    return;
  }

  speakWithWebSpeech(cleaned, useUk ? "en-GB" : "en-US");
}

function speakWithWebSpeech(cleanedText, targetLang) {
  if (!("speechSynthesis" in window)) {
    showToast("当前浏览器不支持语音合成");
    return;
  }
  speakTimer = setTimeout(() => {
    const utter = new SpeechSynthesisUtterance(cleanedText);
    const bestVoice = pickBestVoice(targetLang);
    if (bestVoice) {
      utter.voice = bestVoice;
      utter.lang = bestVoice.lang;
    } else {
      utter.lang = targetLang;
    }
    utter.rate = 0.98;
    utter.pitch = 1.0;
    utter.volume = 1.0;
    window.speechSynthesis.speak(utter);
  }, 60);
}

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

/* ======================== 模块一：章节精讲 ======================== */

function renderChapters() {
  const container = document.getElementById("chapterContainer");
  if (!container) return;
  if (!CHAPTERS.length) {
    container.innerHTML = `<div class="card">暂无章节内容。</div>`;
    return;
  }

  container.innerHTML = CHAPTERS.map((ch, chIdx) => {
    const turns = ch.turns || [];
    return `
      <article id="chapter-card-${ch.num}" class="chapter-card">
        <div class="chapter-top">
          <div class="chapter-title-wrap">
            <button class="time-btn" onclick="seekVideo(${Number(ch.sec) || 0})">▶ ${escapeHtml(ch.time)}</button>
            <span class="chapter-title-en">Ch.${ch.num} ${escapeHtml(ch.title)}</span>
            <span class="chapter-title-zh">— ${escapeHtml(ch.titleZh || "")}</span>
          </div>
          <div class="chapter-meta-right">
            <span class="tag">${turns.length} 段精讲</span>
            <button class="btn-sm" onclick="speakChapter(${chIdx})">🔊 朗读全章</button>
            <button class="btn-sm chapter-collapse-btn" onclick="toggleChapterCollapse(${ch.num})">收起</button>
          </div>
        </div>
        <div class="chapter-body">
          ${turns.map((t, tIdx) => `
            <div class="quote-box">
              <div class="turn-head">
                <span class="turn-speaker">${escapeHtml(t.sp || ch.speaker || "Patrick Winston")}</span>
                <button class="btn-sm" onclick="speakTurn(${chIdx}, ${tIdx})">🔊 朗读此段</button>
              </div>
              <p class="en-text">${escapeHtml(t.en || "")}</p>
              <p class="zh-text">${escapeHtml(t.zh || "")}</p>
            </div>
          `).join("")}
          ${(ch.notes && ch.notes.length) ? `
            <div class="takeaway-line">
              <strong>本章核心表达：</strong>
              ${ch.notes.map(n => `<span class="hl-term">${escapeHtml(n)}</span>`).join("")}
            </div>
          ` : ""}
        </div>
      </article>
    `;
  }).join("");
}

function speakTurn(chIdx, tIdx) {
  const ch = CHAPTERS[chIdx];
  const turn = ch && ch.turns && ch.turns[tIdx];
  if (turn && turn.en) speakText(turn.en, "en-US", false);
}

function speakChapter(chIdx) {
  const ch = CHAPTERS[chIdx];
  if (!ch || !ch.turns) return;
  const full = ch.turns.map(t => t.en).join(" ");
  speakText(full, "en-US", false);
}

function setLangMode(mode) {
  const list = document.getElementById("chapterContainer");
  if (!list) return;
  list.classList.remove("hide-zh", "hide-en");
  ["mode-both", "mode-en", "mode-zh"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove("active");
  });
  if (mode === "en") {
    list.classList.add("hide-zh");
    document.getElementById("mode-en")?.classList.add("active");
  } else if (mode === "zh") {
    list.classList.add("hide-en");
    document.getElementById("mode-zh")?.classList.add("active");
  } else {
    document.getElementById("mode-both")?.classList.add("active");
  }
}

/* ======================== 模块二：核心词库 ======================== */

function renderVocabFilters(ep) {
  const group = document.getElementById("vocabFilterGroup");
  if (!group) return;

  const catMap = getCategoryLabelMap(ep);
  let cats = [];
  if (ep && Array.isArray(ep.vocabCategories) && ep.vocabCategories.length) {
    cats = ep.vocabCategories;
  } else {
    const seen = [];
    VOCAB_LIST.forEach(v => {
      if (v.cat && !seen.includes(v.cat)) seen.push(v.cat);
    });
    cats = seen.map(k => ({ key: k, label: catMap[k] || k }));
  }

  group.innerHTML = [
    `<button class="btn-sm active" data-cat="all" onclick="filterVocab('all', this)">全部 (${VOCAB_LIST.length})</button>`,
    ...cats.map(c => {
      const count = VOCAB_LIST.filter(v => v.cat === c.key).length;
      return `<button class="btn-sm" data-cat="${escapeHtml(c.key)}" onclick="filterVocab('${escapeHtml(c.key)}', this)">${escapeHtml(c.label)} (${count})</button>`;
    })
  ].join("");
}

function filterVocab(cat, btnEl) {
  activeVocabCat = cat || "all";
  const group = document.getElementById("vocabFilterGroup");
  if (group) {
    group.querySelectorAll(".btn-sm").forEach(b => b.classList.remove("active"));
  }
  if (btnEl) btnEl.classList.add("active");
  renderVocab(activeVocabCat, vocabSearchQuery);
}

function renderVocab(cat = activeVocabCat, query = vocabSearchQuery) {
  const container = document.getElementById("vocabContainer");
  if (!container) return;
  const catNames = getCategoryLabelMap(currentEpisode);
  const q = String(query || "").trim().toLowerCase();
  const indexed = VOCAB_LIST.map((v, idx) => ({ v, idx }))
    .filter(({ v }) => (cat === "all" || v.cat === cat))
    .filter(({ v }) => {
      if (!q) return true;
      return `${v.word || ""} ${v.zh || ""} ${v.ex || ""}`.toLowerCase().includes(q);
    });

  if (!indexed.length) {
    container.innerHTML = `<div class="card empty-state" style="grid-column: 1 / -1;">未找到匹配的词汇，请尝试更换分类或搜索词。</div>`;
    return;
  }

  container.innerHTML = indexed.map(({ v, idx }) => `
    <article class="vocab-card">
      <div>
        <div class="vocab-head">
          <div>
            <div class="vocab-word">${escapeHtml(v.word)}</div>
            <div class="vocab-phonetic">${escapeHtml(v.phonetic || "")}${v.pos ? " · " + escapeHtml(v.pos) : ""}</div>
          </div>
          <button class="btn-sm" onclick="speakVocabWord(${idx})">🔊 发音</button>
        </div>
        <div class="vocab-meaning" style="margin-top: 8px;">${escapeHtml(v.zh || "")}</div>
      </div>
      <div>
        <div class="vocab-example">${escapeHtml(v.ex || "")}</div>
        <div style="margin-top: 8px; display: flex; justify-content: space-between; align-items: center;">
          <span class="tag">${escapeHtml(catNames[v.cat] || v.cat || "core")}</span>
          <button class="btn-sm" onclick="speakVocabExample(${idx})">朗读例句</button>
        </div>
      </div>
    </article>
  `).join("");
}

function speakVocabWord(idx) {
  const v = VOCAB_LIST[idx];
  if (v && v.word) speakText(v.word, "en-US", true);
}

function speakVocabExample(idx) {
  const v = VOCAB_LIST[idx];
  if (v && v.ex) speakText(v.ex, "en-US", false);
}

/* ======================== 模块三：长难句拆解 ======================== */

function renderSentences() {
  const container = document.getElementById("sentencesContainer");
  if (!container) return;
  if (!SENTENCES.length) {
    container.innerHTML = `<div class="card">暂无长难句拆解。</div>`;
    return;
  }

  container.innerHTML = SENTENCES.map((s, idx) => `
    <article class="sentence-card">
      <div class="sentence-head">
        <div class="sentence-head-left">
          <button class="time-btn" onclick="seekVideo(${Number(s.sec) || 0})">▶ ${escapeHtml(s.time || "00:00")}</button>
          <span class="tag accent">#${s.id || idx + 1} ${escapeHtml(s.pattern || "句型精析")}</span>
          ${s.speaker ? `<span class="tag">${escapeHtml(s.speaker)}</span>` : ""}
        </div>
        <button class="btn-sm" onclick="speakSentence(${idx})">🔊 朗读原句 (Shadowing)</button>
      </div>
      <p class="en-text">${escapeHtml(s.en || "")}</p>
      <p class="zh-text">${escapeHtml(s.zh || "")}</p>
      ${(s.chunks && s.chunks.length) ? `
        <div class="syntax-breakdown">
          ${s.chunks.map(c => `<span class="syntax-chip">${escapeHtml(c)}</span>`).join("")}
        </div>
      ` : ""}
      ${s.imitation ? `
        <div class="imitation-box">
          <strong>仿写示范：</strong>${escapeHtml(s.imitation)}
        </div>
      ` : ""}
    </article>
  `).join("");
}

function speakSentence(idx) {
  const s = SENTENCES[idx];
  if (s && s.en) speakText(s.en, "en-US", false);
}

/* ======================== 模块四：闪卡 / 完形 / 测验 / 写作 ======================== */

function getFlashcardDeck() {
  if (flashcardSource === "notebook") {
    return notebookItems.map(n => ({
      word: n.term,
      phonetic: n.phonetic || "",
      pos: n.pos || "生词本",
      zh: n.zh || "（暂无释义，可在模块五中编辑）",
      ex: n.context || n.source || ""
    }));
  }
  return VOCAB_LIST;
}

function setFlashcardSource(source) {
  flashcardSource = source === "notebook" ? "notebook" : "builtin";
  const builtinBtn = document.getElementById("fcSourceBuiltin");
  const notebookBtn = document.getElementById("fcSourceNotebook");
  if (builtinBtn) {
    builtinBtn.classList.toggle("active", flashcardSource === "builtin");
    builtinBtn.textContent = `内置 ${VOCAB_LIST.length} 词`;
  }
  if (notebookBtn) notebookBtn.classList.toggle("active", flashcardSource === "notebook");
  fcIndex = 0;
  fcFlipped = false;
  renderFlashcard();
}

function renderFlashcard() {
  const deck = getFlashcardDeck();
  const stage = document.getElementById("flashcardStage");
  const counter = document.getElementById("flashcardCounter");
  if (!stage) return;

  if (!deck.length) {
    stage.innerHTML = `<span class="fc-hint">当前数据源为空。请先划词加入生词本，或切回内置词库。</span>`;
    if (counter) counter.textContent = "0 / 0";
    return;
  }

  if (fcIndex >= deck.length) fcIndex = 0;
  const item = deck[fcIndex];
  const isMastered = masteredSet.has(item.word);

  if (!fcFlipped) {
    stage.innerHTML = `
      <span class="fc-hint">点击卡片翻转查看释义 (${isMastered ? "已掌握 ✓" : "待复习"})</span>
      <div class="fc-word">${escapeHtml(item.word)}</div>
      <span class="vocab-phonetic">${escapeHtml(item.phonetic || "")}${item.pos ? " · " + escapeHtml(item.pos) : ""}</span>
    `;
  } else {
    stage.innerHTML = `
      <div class="fc-zh">${escapeHtml(item.zh)}</div>
      <p class="fc-ex">${escapeHtml(item.ex || "")}</p>
    `;
  }

  const label = flashcardSource === "notebook" ? "生词本" : "内置词库";
  if (counter) {
    counter.textContent = `${label} · 第 ${fcIndex + 1} / ${deck.length} 张 · 已掌握 ${masteredSet.size} 个`;
  }
}

function flipFlashcard() {
  if (!getFlashcardDeck().length) return;
  fcFlipped = !fcFlipped;
  renderFlashcard();
}

function nextFlashcard() {
  const deck = getFlashcardDeck();
  if (!deck.length) return;
  fcIndex = (fcIndex + 1) % deck.length;
  fcFlipped = false;
  renderFlashcard();
}

function prevFlashcard() {
  const deck = getFlashcardDeck();
  if (!deck.length) return;
  fcIndex = (fcIndex - 1 + deck.length) % deck.length;
  fcFlipped = false;
  renderFlashcard();
}

function markFlashcardMastered() {
  const deck = getFlashcardDeck();
  if (!deck.length) return;
  const w = deck[fcIndex].word;
  if (masteredSet.has(w)) masteredSet.delete(w);
  else masteredSet.add(w);
  localStorage.setItem(storageKey("mastered"), JSON.stringify([...masteredSet]));
  renderFlashcard();
}

function speakCurrentFlashcard() {
  const deck = getFlashcardDeck();
  if (!deck.length) return;
  speakText(deck[fcIndex].word, "en-US", true);
}

function renderCloze() {
  const container = document.getElementById("clozeContainer");
  if (!container) return;
  if (!CLOZE_ITEMS.length) {
    container.innerHTML = `<div class="cloze-item">暂无完形填空题目。</div>`;
    return;
  }

  container.innerHTML = CLOZE_ITEMS.map((c, idx) => `
    <div class="cloze-item">
      <span class="cloze-time">[${escapeHtml(c.time || "00:00")}]</span>
      <strong>#${idx + 1}:</strong>
      <span>${escapeHtml(c.prefix || "")}</span>
      <input
        type="text"
        id="cloze_${escapeHtml(c.id)}"
        class="cloze-input"
        placeholder="${escapeHtml(c.hint || "")}"
        autocomplete="off"
      />
      <span>${escapeHtml(c.suffix || "")}</span>
    </div>
  `).join("");
}

function checkClozeAnswers() {
  let right = 0;
  CLOZE_ITEMS.forEach(c => {
    const input = document.getElementById("cloze_" + c.id);
    if (!input) return;
    const val = (input.value || "").trim().toLowerCase();
    input.classList.remove("correct", "wrong");
    if (val === String(c.answer || "").trim().toLowerCase()) {
      input.classList.add("correct");
      right++;
    } else {
      input.classList.add("wrong");
    }
  });
  const scoreEl = document.getElementById("clozeScore");
  if (scoreEl) scoreEl.textContent = `得分：${right} / ${CLOZE_ITEMS.length}`;
}

function revealClozeAnswers() {
  CLOZE_ITEMS.forEach(c => {
    const input = document.getElementById("cloze_" + c.id);
    if (!input) return;
    input.value = c.answer;
    input.classList.remove("wrong");
    input.classList.add("correct");
  });
  const scoreEl = document.getElementById("clozeScore");
  if (scoreEl) scoreEl.textContent = "已显示全部标准答案";
}

function renderQuiz() {
  const container = document.getElementById("quizContainer");
  if (!container) return;
  if (!QUIZ_ITEMS.length) {
    container.innerHTML = `<div class="quiz-item">暂无理解测验题目。</div>`;
    return;
  }

  container.innerHTML = QUIZ_ITEMS.map((item, qIdx) => `
    <div class="quiz-item">
      <div class="quiz-q">${qIdx + 1}. ${escapeHtml(item.q)}</div>
      <div>
        ${(item.options || []).map((opt, oIdx) => `
          <label class="quiz-option">
            <input type="radio" name="quiz_${qIdx}" value="${oIdx}" />
            <span>${escapeHtml(opt)}</span>
          </label>
        `).join("")}
      </div>
      <div id="quiz_exp_${qIdx}" class="quiz-exp"></div>
    </div>
  `).join("");
}

function submitQuiz() {
  let score = 0;
  QUIZ_ITEMS.forEach((item, qIdx) => {
    const selected = document.querySelector(`input[name="quiz_${qIdx}"]:checked`);
    const expBox = document.getElementById(`quiz_exp_${qIdx}`);
    if (!expBox) return;
    expBox.style.display = "block";
    const isRight = selected && Number(selected.value) === item.correct;
    if (isRight) score++;
    expBox.style.borderLeft = isRight ? "3px solid var(--green)" : "3px solid var(--rose)";
    expBox.innerHTML = `<strong>${isRight ? "回答正确 ✓" : "回答有误 ✗"}</strong> · ${escapeHtml(item.explanation || "")}`;
  });
  const scoreText = document.getElementById("quizScoreText");
  if (scoreText) scoreText.textContent = `测验得分：${score} / ${QUIZ_ITEMS.length}`;
}

function renderWritingPrompt() {
  const wp = currentEpisode && currentEpisode.writingPrompt;
  const topicBox = document.getElementById("writingTopicBox");
  const skelBox = document.getElementById("writingSkeletonBox");
  const modelBox = document.getElementById("modelEssayBox");
  if (!wp) return;

  if (topicBox) {
    topicBox.innerHTML = `<strong>写作 / 复述辩题：</strong>${escapeHtml(wp.topic || "")}`;
  }
  if (skelBox) {
    const proHtml = (wp.proPoints || []).map(p => `<div>• ${escapeHtml(p)}</div>`).join("");
    const conHtml = (wp.conPoints || []).map(p => `<div>• ${escapeHtml(p)}</div>`).join("");
    skelBox.innerHTML = `
      ${proHtml ? `<div><strong>核心支撑论点（讲故事与高维框架）：</strong>${proHtml}</div>` : ""}
      ${conHtml ? `<div><strong>对照反思论点（细节堆砌与惯性误区）：</strong>${conHtml}</div>` : ""}
    `;
  }
  if (modelBox) {
    modelBox.innerHTML = wp.modelEssay
      ? `<strong>高分参考范文：</strong><p style="margin-top:6px;">${escapeHtml(wp.modelEssay)}</p>`
      : "暂无参考范文。";
  }
}

function updateEssayWordCount(text) {
  const words = String(text || "").trim() ? String(text).trim().split(/\s+/).length : 0;
  const counter = document.getElementById("essayWordCount");
  if (counter) counter.textContent = `${words} words`;
}

function saveEssayDraft() {
  const box = document.getElementById("userEssayBox");
  if (!box) return;
  localStorage.setItem(storageKey("essay"), box.value);
  updateEssayWordCount(box.value);
}

function toggleModelEssay() {
  const box = document.getElementById("modelEssayBox");
  if (!box) return;
  box.style.display = box.style.display === "none" ? "block" : "none";
}

function resetAllPractice() {
  localStorage.removeItem(storageKey("mastered"));
  localStorage.removeItem(storageKey("essay"));
  masteredSet.clear();
  const essayBox = document.getElementById("userEssayBox");
  if (essayBox) essayBox.value = "";
  updateEssayWordCount("");
  renderFlashcard();
  renderCloze();
  renderQuiz();
  const clozeScore = document.getElementById("clozeScore");
  const quizScore = document.getElementById("quizScoreText");
  if (clozeScore) clozeScore.textContent = "";
  if (quizScore) quizScore.textContent = "";
  showToast("已重置本集练习记录（生词本未删除）");
}

/* ======================== 模块五：划词生词本 ======================== */

function buildPresetNotebookItems() {
  const presets = (currentEpisode && Array.isArray(currentEpisode.presetNotebook))
    ? currentEpisode.presetNotebook
    : [];
  const now = Date.now();
  return presets.map((p, idx) => ({
    id: p.id || `preset_${idx + 1}`,
    term: p.term || "",
    phonetic: p.phonetic || "",
    pos: p.pos || "",
    zh: p.zh || "",
    context: p.context || "",
    source: p.source || "",
    createdAt: now,
    isPreset: true
  })).filter(item => item.term);
}

function mergeNotebookWithPresets(existingItems, presets) {
  const presetMap = new Map();
  presets.forEach(p => {
    const key = String(p.term || "").trim().toLowerCase();
    if (key && !presetMap.has(key)) presetMap.set(key, p);
  });

  const seen = new Set();
  const merged = [];

  (existingItems || []).forEach(item => {
    if (!item || !item.term) return;
    const key = String(item.term).trim().toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const preset = presetMap.get(key);
    if (preset) {
      merged.push({
        ...item,
        phonetic: item.phonetic || preset.phonetic || "",
        pos: item.pos || preset.pos || "",
        zh: item.zh || preset.zh || "",
        source: item.source || preset.source || "",
        context: item.context || preset.context || ""
      });
    } else {
      merged.push(item);
    }
  });

  presets.forEach(p => {
    const key = String(p.term || "").trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    merged.push(p);
  });

  return merged;
}

function loadNotebook() {
  try {
    const mergeKey = storageKey("preset_merged_v1");
    const hasMerged = localStorage.getItem(mergeKey) === "1";
    const rawStr = localStorage.getItem(storageKey("notebook"));
    const raw = JSON.parse(rawStr || "[]");
    const existing = Array.isArray(raw) ? raw : [];

    if (!hasMerged) {
      const presets = buildPresetNotebookItems();
      const merged = presets.length ? mergeNotebookWithPresets(existing, presets) : existing;
      localStorage.setItem(storageKey("notebook"), JSON.stringify(merged));
      localStorage.setItem(mergeKey, "1");
      return merged;
    }

    return existing;
  } catch (_) {
    return buildPresetNotebookItems();
  }
}

function saveNotebook() {
  localStorage.setItem(storageKey("preset_merged_v1"), "1");
  localStorage.setItem(storageKey("notebook"), JSON.stringify(notebookItems));
  updateNotebookNavCount();
}

function restorePresetNotebook() {
  const presets = buildPresetNotebookItems();
  if (!presets.length) {
    showToast("当前课程未配置预置生词本");
    return;
  }
  notebookItems = mergeNotebookWithPresets(notebookItems, presets);
  saveNotebook();
  renderNotebook();
  if (flashcardSource === "notebook") {
    fcIndex = 0;
    renderFlashcard();
  }
  showToast(`已合并并恢复预置生词（共 ${notebookItems.length} 组，已自动去重）`);
}

function updateNotebookNavCount() {
  const btn = document.getElementById("navNotebookBtn");
  if (btn) btn.textContent = `5. 我的生词本 (${notebookItems.length})`;
}

function normalizeTerm(text) {
  return String(text || "")
    .replace(/[“”‘’]/g, '"')
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isValidSelectionTerm(term) {
  if (!term) return false;
  if (!/^[A-Za-z][A-Za-z\s\-']{0,60}$/.test(term)) return false;
  const words = term.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 8;
}

function findBuiltinMatch(term) {
  const key = term.toLowerCase();
  const inVocab = VOCAB_LIST.find(v => v.word.toLowerCase() === key);
  if (inVocab) return inVocab;
  const presets = (currentEpisode && Array.isArray(currentEpisode.presetNotebook))
    ? currentEpisode.presetNotebook
    : [];
  const inPreset = presets.find(p => String(p.term || "").toLowerCase() === key);
  return inPreset ? { word: inPreset.term, phonetic: inPreset.phonetic, pos: inPreset.pos, zh: inPreset.zh } : null;
}

async function lookupDictionary(term) {
  try {
    const word = term.split(/\s+/)[0];
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (!res.ok) return { zh: "", phonetic: "" };
    const data = await res.json();
    const entry = data[0] || {};
    const phonetic = entry.phonetic || (entry.phonetics || []).map(p => p.text).find(Boolean) || "";
    const meaning = (((entry.meanings || [])[0] || {}).definitions || [])[0] || {};
    const enDef = meaning.definition || "";
    return { zh: enDef ? `英释义：${enDef}` : "", phonetic };
  } catch (_) {
    return { zh: "", phonetic: "" };
  }
}

function hideSelectionBubble() {
  const bubble = document.getElementById("selectionBubble");
  if (bubble) bubble.hidden = true;
  pendingSelection = null;
}

function showSelectionBubble(rect, payload) {
  const bubble = document.getElementById("selectionBubble");
  if (!bubble) return;
  pendingSelection = payload;
  bubble.hidden = false;
  const top = window.scrollY + rect.top - 44;
  const left = window.scrollX + rect.left + rect.width / 2 - 110;
  bubble.style.top = `${Math.max(8, top)}px`;
  bubble.style.left = `${Math.max(8, left)}px`;
}

function getSelectionContext(node) {
  if (!node) return { context: "", source: "" };
  const enEl = node.nodeType === 3 ? node.parentElement : node;
  const quote = enEl && enEl.closest ? enEl.closest(".quote-box, .vocab-example, .sentence-card, .chapter-card") : null;
  const enTextEl = quote ? quote.querySelector(".en-text") : (enEl && enEl.classList && enEl.classList.contains("en-text") ? enEl : null);
  const context = enTextEl ? enTextEl.textContent.trim() : (enEl ? enEl.textContent.trim() : "");
  const chapter = enEl && enEl.closest ? enEl.closest(".chapter-card") : null;
  let source = "";
  if (chapter) {
    const title = chapter.querySelector(".chapter-title-en");
    source = title ? title.textContent.trim() : "";
  }
  return { context: context.slice(0, 320), source };
}

function handleTextSelection() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) {
    hideSelectionBubble();
    return;
  }
  const term = normalizeTerm(sel.toString());
  if (!isValidSelectionTerm(term)) {
    hideSelectionBubble();
    return;
  }
  const range = sel.getRangeAt(0);
  const anchor = range.commonAncestorContainer;
  const el = anchor.nodeType === 3 ? anchor.parentElement : anchor;
  if (!el || !el.closest) {
    hideSelectionBubble();
    return;
  }
  if (el.closest("button, input, textarea, select, a, .selection-bubble, .nav-tabs, .toolbar-right")) {
    hideSelectionBubble();
    return;
  }
  const readable = el.closest(".en-text, .vocab-example, .hl-term, .syntax-chip, .chapter-card, .sentence-card, .vocab-card");
  if (!readable) {
    hideSelectionBubble();
    return;
  }
  const { context, source } = getSelectionContext(anchor);
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) {
    hideSelectionBubble();
    return;
  }
  showSelectionBubble(rect, { term, context, source });
}

async function addPendingToNotebook() {
  if (!pendingSelection || !pendingSelection.term) return;
  const term = pendingSelection.term;
  const exists = notebookItems.find(n => n.term.toLowerCase() === term.toLowerCase());
  if (exists) {
    showToast(`「${term}」已在生词本中`);
    hideSelectionBubble();
    scrollToSection("sec-notebook");
    renderNotebook();
    return;
  }

  const builtin = findBuiltinMatch(term);
  let zh = builtin ? builtin.zh : "";
  let phonetic = builtin ? builtin.phonetic : "";
  const pos = builtin ? (builtin.pos || "") : "";
  if (!zh) {
    showToast("正在查询在线词典释义…");
    const looked = await lookupDictionary(term);
    zh = looked.zh;
    phonetic = looked.phonetic || phonetic;
  }

  const item = {
    id: `nb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    term,
    zh: zh || "",
    phonetic: phonetic || "",
    pos,
    context: pendingSelection.context || "",
    source: pendingSelection.source || "",
    createdAt: Date.now()
  };
  notebookItems.unshift(item);
  saveNotebook();
  renderNotebook();
  hideSelectionBubble();
  showToast(`已加入生词本：${term}`);
  if (window.getSelection) window.getSelection().removeAllRanges();
}

function renderNotebook() {
  const container = document.getElementById("notebookContainer");
  const empty = document.getElementById("notebookEmpty");
  if (!container) return;
  updateNotebookNavCount();
  if (!notebookItems.length) {
    container.innerHTML = "";
    if (empty) empty.style.display = "block";
    return;
  }
  if (empty) empty.style.display = "none";

  container.innerHTML = notebookItems.map((n, idx) => `
    <article class="notebook-card">
      <div>
        <div class="nb-term">${escapeHtml(n.term)}</div>
        <div class="nb-meta">${escapeHtml(n.phonetic || "")}${n.pos ? " · " + escapeHtml(n.pos) : ""}${n.source ? " · " + escapeHtml(n.source) : ""}</div>
      </div>
      <input
        type="text"
        class="nb-zh-input"
        value="${escapeHtml(n.zh || "")}"
        placeholder="输入或编辑中文释义…"
        oninput="updateNotebookZh('${escapeHtml(n.id)}', this.value)"
      />
      ${n.context ? `<div class="nb-context"><strong>原文语境：</strong>${escapeHtml(n.context)}</div>` : ""}
      <div class="nb-actions">
        <button class="btn-sm" onclick="speakNotebookTerm(${idx})">🔊 发音</button>
        <button class="btn-sm" onclick="removeNotebookItem('${escapeHtml(n.id)}')">删除</button>
      </div>
    </article>
  `).join("");
}

function speakNotebookTerm(idx) {
  const item = notebookItems[idx];
  if (item && item.term) speakText(item.term, "en-US", true);
}

function updateNotebookZh(id, value) {
  const item = notebookItems.find(n => n.id === id);
  if (!item) return;
  item.zh = value;
  saveNotebook();
  if (flashcardSource === "notebook") renderFlashcard();
}

function removeNotebookItem(id) {
  notebookItems = notebookItems.filter(n => n.id !== id);
  saveNotebook();
  renderNotebook();
  if (flashcardSource === "notebook") {
    fcIndex = 0;
    renderFlashcard();
  }
  showToast("已从生词本删除");
}

function clearNotebook() {
  if (!notebookItems.length) {
    showToast("生词本已经是空的");
    return;
  }
  if (!confirm("确定清空全部生词本？此操作不可撤销。")) return;
  notebookItems = [];
  saveNotebook();
  renderNotebook();
  if (flashcardSource === "notebook") {
    fcIndex = 0;
    renderFlashcard();
  }
  showToast("生词本已清空");
}

function exportNotebookCsv() {
  if (!notebookItems.length) {
    showToast("生词本为空，无法导出");
    return;
  }
  const header = "Term,Phonetic,PartOfSpeech,ChineseMeaning,Context,Source,CreatedAt\n";
  const rows = notebookItems.map(n => {
    const esc = v => `"${String(v || "").replace(/"/g, '""')}"`;
    return [esc(n.term), esc(n.phonetic), esc(n.pos), esc(n.zh), esc(n.context), esc(n.source), esc(new Date(n.createdAt).toISOString())].join(",");
  }).join("\n");
  const blob = new Blob(["\ufeff" + header + rows], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `my-notebook-${(currentEpisode && currentEpisode.id) || "how-to-speak"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("已导出生词本 CSV");
}

function exportCurrentEpisodeJson() {
  if (!currentEpisode) return;
  const blob = new Blob([JSON.stringify(currentEpisode, null, 2)], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${currentEpisode.id || "how-to-speak"}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`已导出 ${currentEpisode.id}.json`);
}

/* ======================== 通用工具与初始化 ======================== */

function showToast(msg) {
  const el = document.getElementById("toastMsg");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "light" ? "dark" : "light";
  if (next === "light") {
    document.documentElement.setAttribute("data-theme", "light");
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  try {
    localStorage.setItem("studyhub:theme", next);
  } catch (_) {}
}

function restoreTheme() {
  try {
    if (localStorage.getItem("studyhub:theme") === "light") {
      document.documentElement.setAttribute("data-theme", "light");
    }
  } catch (_) {}
}

function scrollToSection(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  const navMap = {
    "sec-timeline": "navTimelineBtn",
    "sec-vocab": "navVocabBtn",
    "sec-sentences": "navSentencesBtn",
    "sec-practice": "navPracticeBtn",
    "sec-notebook": "navNotebookBtn"
  };
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  const activeBtn = document.getElementById(navMap[id]);
  if (activeBtn) activeBtn.classList.add("active");
}

function initSelectionHandlers() {
  document.addEventListener("mouseup", (e) => {
    if (e.target && e.target.closest && e.target.closest(".selection-bubble")) return;
    setTimeout(() => handleTextSelection(), 10);
  });
  document.addEventListener("touchend", (e) => {
    if (e.target && e.target.closest && e.target.closest(".selection-bubble")) return;
    setTimeout(() => handleTextSelection(), 50);
  });
  document.addEventListener("mousedown", (e) => {
    if (e.target && e.target.closest && e.target.closest(".selection-bubble")) return;
    hideSelectionBubble();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideSelectionBubble();
  });

  document.getElementById("bubbleAddBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    addPendingToNotebook();
  });
  document.getElementById("bubbleSpeakBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (pendingSelection) speakText(pendingSelection.term, "en-US", true);
  });
  document.getElementById("bubbleCloseBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideSelectionBubble();
  });
}

window.addEventListener("DOMContentLoaded", async () => {
  restoreTheme();
  loadVoices();
  initSelectionHandlers();

  const select = document.getElementById("episodeSelect");
  if (select) {
    select.addEventListener("change", () => {
      switchEpisode(select.value).catch(err => {
        console.error(err);
        showToast("切换剧集失败：" + err.message);
      });
    });
  }

  const vocabSearch = document.getElementById("vocabSearchInput");
  if (vocabSearch) {
    vocabSearch.addEventListener("input", () => {
      vocabSearchQuery = vocabSearch.value || "";
      renderVocab(activeVocabCat, vocabSearchQuery);
    });
  }

  const localVideoInput = document.getElementById("localVideoInput");
  if (localVideoInput) {
    localVideoInput.addEventListener("change", () => {
      const file = localVideoInput.files && localVideoInput.files[0];
      if (file) mountLocalVideoFile(file);
    });
  }

  try {
    const index = await loadEpisodeIndex();
    const preferred = getQueryEpisodeId() || (index[0] && index[0].id);
    await switchEpisode(preferred);
  } catch (err) {
    console.error(err);
    const container = document.getElementById("chapterContainer");
    if (container) {
      container.innerHTML = `<div class="card">课程数据加载失败：${escapeHtml(err.message)}</div>`;
    }
  }
});
