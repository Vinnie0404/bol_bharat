/* Bol Bharo - voice-first bank form filler.
   Flow: language -> choose form -> one question per field (speak, listen, repeat back, confirm) -> review -> printable slip.
   Speech in/out uses the browser's built-in Web Speech API (no key needed). */
(() => {
  'use strict';

  const P = window.Parsers;
  const cfg = window.APP_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const CANCEL = Symbol('cancel');
  const SKIP = '__skip__'; // stored as a field value when the person does not have / does not know it
  const LLM = { available: false, provider: '', sensitive: false }; // filled in by checkLLM()

  const S = {
    lang: null, screen: 'lang', run: 0, formKey: null, values: {},
    demo: !!cfg.demoMode || !SR, rec: null, pending: null, queued: null, voices: [],
    helpResolve: null, helpReject: null,
  };
  const L = () => I18N[S.lang];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- screens and small UI helpers ---------------- */
  const MIC = {
    form: ['#micBtnForm', '#micStateForm', '#transcriptForm', '#formBubble'],
    talk: ['#micBtn', '#micState', '#transcript', '#bubble'],
    review: ['#micBtnReview', '#micStateReview', '#transcriptReview', '#reviewBubble'],
  };
  function show(name) {
    S.screen = name;
    ['lang', 'form', 'talk', 'review', 'done'].forEach((n) => { $('#screen-' + n).hidden = n !== name; });
    $('#btnLang').hidden = name === 'lang';
    window.scrollTo(0, 0);
  }
  function mic() {
    const m = MIC[S.screen];
    return m ? { btn: $(m[0]), state: $(m[1]), tr: $(m[2]), bubble: $(m[3]) } : null;
  }
  function setMic(state) {
    const m = mic(); if (!m) return;
    m.btn.dataset.state = state;
    m.state.textContent = state === 'listening' ? L().listening : state === 'speaking' ? L().speaking
      : state === 'thinking' ? L().thinking : (S.demo ? L().typeToAnswer : L().tapToSpeak);
  }
  function setBubble(text) { const m = mic(); if (m) m.bubble.textContent = text; }
  function setTranscript(text) { const m = mic(); if (m) m.tr.textContent = text || ''; }
  function setBanner(text) { const b = $('#banner'); b.textContent = text || ''; b.hidden = !text; }

  function applyLangUI() {
    document.documentElement.lang = S.lang;
    document.querySelectorAll('[data-i]').forEach((el) => { el.textContent = L()[el.dataset.i]; });
    document.querySelectorAll('[data-ip]').forEach((el) => { el.placeholder = L()[el.dataset.ip]; });
    $('#btnLang').textContent = '🌐 ' + L().native;
    $('#formTitle').textContent = L().chooseFormTitle;
    $('#reviewTitle').textContent = L().reviewTitle;
    $('#doneTitle').textContent = L().doneTitle;
    $('#helpTitle').textContent = L().helpTitle;
    $('#btnHelpContinue').textContent = L().helpContinue;
  }

  function showTypeBox(on) { $('#typeBox').hidden = !(on || S.demo); }
  function enableDemo(on, why) {
    S.demo = on; $('#demoToggle').checked = on; showTypeBox(on);
    if (on && why) setBanner(why);
    if (!on) setBanner('');
    if (on) stopRec();
  }

  /* ---------------- speech output ---------------- */
  function loadVoices() { if ('speechSynthesis' in window) S.voices = speechSynthesis.getVoices() || []; }
  function pickVoice(locale) {
    const base = locale.split('-')[0];
    const norm = (v) => v.lang.replace('_', '-').toLowerCase();
    return S.voices.find((v) => norm(v) === locale.toLowerCase())
      || S.voices.find((v) => norm(v).startsWith(base))
      || (base === 'mr' ? S.voices.find((v) => norm(v).startsWith('hi')) : null)
      || null;
  }
  function speak(text) {
    const run = S.run;
    return new Promise((resolve, reject) => {
      if (!('speechSynthesis' in window) || !text) { resolve(); return; }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = L().locale;
      const v = pickVoice(L().locale);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = 0.85;
      let finished = false;
      let guard = null;
      const done = () => {
        if (finished) return; finished = true; clearTimeout(guard);
        if (S.run !== run) reject(CANCEL); else resolve();
      };
      u.onend = done; u.onerror = done;
      guard = setTimeout(done, Math.max(4000, text.length * 150) + 3000);
      setMic('speaking');
      speechSynthesis.speak(u);
    });
  }

  /* ---------------- speech input ---------------- */
  function stopRec() {
    if (!S.rec) return;
    const r = S.rec; S.rec = null;
    r.onresult = r.onerror = r.onend = null;
    try { r.abort(); } catch (_) { /* ignore */ }
  }
  function startRec(finish) {
    stopRec();
    const rec = new SR(); S.rec = rec;
    rec.lang = L().locale; rec.interimResults = true; rec.maxAlternatives = 3; rec.continuous = false;
    let got = false;
    rec.onresult = (e) => {
      let interim = '', final = null;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final = { text: r[0].transcript, confidence: r[0].confidence, alts: Array.from(r).map((a) => a.transcript) };
        else interim += r[0].transcript;
      }
      if (interim) setTranscript('“' + interim + '”');
      if (final) { got = true; setTranscript('“' + final.text + '”'); finish(final); }
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech') finish({ silence: true });
      else if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') finish({ micDenied: true });
      else if (e.error === 'aborted') { /* we stopped it */ }
      else finish({ error: e.error });
    };
    rec.onend = () => { if (!got) setTimeout(() => finish({ silence: true }), 60); };
    rec.start();
  }

  // Wait for ONE input: speech, a typed answer, or a tapped button - whichever comes first.
  function hear(ms = 9000) {
    const run = S.run;
    return new Promise((resolve, reject) => {
      if (S.queued) { const q = S.queued; S.queued = null; resolve(q); return; }
      let done = false, timer = null;
      const finish = (v) => {
        if (done) return; done = true; clearTimeout(timer); stopRec(); S.pending = null; setMic('idle');
        if (S.run !== run) reject(CANCEL); else resolve(v);
      };
      const cancel = () => { if (done) return; done = true; clearTimeout(timer); stopRec(); S.pending = null; reject(CANCEL); };
      const startListening = () => {
        if (done || S.demo || !SR) return;
        try { startRec(finish); setMic('listening'); } catch (_) { finish({ micDenied: true }); }
      };
      S.pending = { finish, cancel, startListening };
      setMic('idle');
      if (!S.demo && SR) { startListening(); timer = setTimeout(() => finish({ silence: true }), ms); }
    });
  }

  // Buttons and typed text feed the same pipe as speech.
  function submitInput(v) {
    if (S.pending) S.pending.finish(v);
    else { S.queued = v; if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  }

  function cancelAll() {
    S.run++; S.queued = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (S.pending) S.pending.cancel();
    if (S.helpReject) S.helpReject(CANCEL);
    stopRec();
    $('#helpOverlay').hidden = true;
  }

  /* ---------------- value formatting ---------------- */
  const spaced = (s) => s.split('').join(' ');
  const optLabel = (f, v) => { const o = (f.options || []).find((x) => x.v === v); return o ? o.label[S.lang] : v; };
  function display(f, v) {
    if (v === SKIP) return L().notGiven;
    switch (f.type) {
      case 'choice': return optLabel(f, v);
      case 'amount': return '₹ ' + Number(v).toLocaleString('en-IN');
      case 'mobile': return v.slice(0, 5) + ' ' + v.slice(5);
      case 'account': return v.replace(/(\d{4})(?=\d)/g, '$1 ');
      default: return v;
    }
  }
  function speakable(f, v) {
    if (v === SKIP) return L().notGiven;
    switch (f.type) {
      case 'choice': return optLabel(f, v);
      case 'mobile': return spaced(v.slice(0, 5)) + ', ' + spaced(v.slice(5));
      case 'account': return v.match(/\d{1,4}/g).map(spaced).join(', ');
      case 'amount': return v + ' ' + L().rupees;
      case 'dob': case 'date': { const [d, m, y] = v.split('/'); return `${+d} ${L().months[+m - 1]} ${y}`; }
      default: return v;
    }
  }
  function todayStr() {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  function parseOne(f, text) {
    switch (f.type) {
      case 'name': return P.parseName(text);
      case 'mobile': return P.parseMobile(text);
      case 'account': return P.parseAccount(text);
      case 'amount': return P.parseAmount(text);
      case 'dob': return P.parseDob(text);
      case 'address': return P.parseAddress(text);
      case 'choice': {
        const toks = P.clean(text).split(' ');
        const o = f.options.find((x) => x.kw.some((k) => toks.includes(k)));
        return o ? o.v : null;
      }
      default: return null;
    }
  }
  // Try the best transcript first, then the recogniser's alternatives.
  function parseField(f, r) {
    for (const t of [r.text, ...(r.alts || [])]) {
      if (!t) continue;
      const v = parseOne(f, t);
      if (v != null) return v;
    }
    return null;
  }
  const field = (id) => Object.assign({ id }, FIELDS[id]);

  /* ---------------- LLM fallback ----------------
     Rules run first (instant, free, work offline). Only if they cannot understand an answer do we ask the LLM
     through our own server (the API key never reaches the browser). Whatever the LLM returns is re-checked by the
     same parsers below and still has to be confirmed by the person's voice. */
  function showLLMStatus() {
    $('#statusLLM').textContent = LLM.available
      ? `🧠 AI understanding (LLM): ready – used only when simple rules cannot understand an answer${LLM.sensitive ? '' : ' (mobile/account numbers are never sent)'}`
      : '🧠 AI understanding (LLM): key not set – using built-in rules only';
  }
  async function checkLLM() {
    try {
      const res = await fetch('api/status', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        LLM.available = !!j.llm; LLM.provider = j.provider || ''; LLM.sensitive = !!j.sensitive;
      }
    } catch (_) { /* static hosting without the API: rules only */ }
    showLLMStatus();
  }
  function validateLLM(f, v) {
    if (v == null) return null;
    switch (f.type) {
      case 'name': return P.parseName(String(v));
      case 'mobile': return P.parseMobile(String(v));
      case 'account': return P.parseAccount(String(v));
      case 'amount': { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 10000000 ? n : null; }
      case 'dob': return P.parseDob(String(v));
      case 'address': return P.parseAddress(String(v));
      case 'choice': return f.options.some((o) => o.v === v) ? v : null;
      default: return null;
    }
  }
  async function askLLM(f, r) {
    if (!LLM.available || !r.text) return null;
    if ((f.type === 'mobile' || f.type === 'account') && !LLM.sensitive) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch('api/interpret', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({
          lang: S.lang,
          field: { type: f.type, label: f.label.en, options: f.type === 'choice' ? f.options.map((o) => o.v) : undefined },
          transcript: r.text,
          alternatives: (r.alts || []).filter((a) => a !== r.text).slice(0, 2),
        }),
      });
      if (!res.ok) return null;
      const j = await res.json();
      return validateLLM(f, j.value);
    } catch (_) {
      return null;
    } finally { clearTimeout(timer); }
  }

  /* ---------------- conversation pieces ---------------- */
  async function helpFlow() {
    $('#helpOverlay').hidden = false;
    await speak(L().helpMsg);
    await new Promise((res, rej) => { S.helpResolve = res; S.helpReject = rej; });
    S.helpResolve = S.helpReject = null;
    $('#helpOverlay').hidden = true;
  }
  async function offerHelp() {
    $('#btnHelp').classList.add('pulse'); $('#btnHelpReview').classList.add('pulse');
    await speak(L().helpOffer);
  }

  async function chooseForm() {
    show('form');
    const cards = $('#formCards');
    cards.innerHTML = '';
    Object.entries(FORMS).forEach(([key, f]) => {
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = `<span class="ico">${f.icon}</span><span>${esc(f.short[S.lang])}</span>`;
      b.onclick = () => submitInput({ intent: 'form', key });
      cards.appendChild(b);
    });
    let lead = '';
    for (;;) {
      const msg = (lead ? lead + ' ' : '') + L().chooseForm;
      setBubble(msg); setTranscript(''); await speak(msg); lead = '';
      const r = await hear(10000);
      if (r.intent === 'form') return r.key;
      if (r.intent === 'help') { await helpFlow(); continue; }
      if (r.micDenied) { enableDemo(true, L().micDenied); lead = L().micDenied; continue; }
      if (r.text) {
        const key = pickForm(r.text);
        if (key) return key;
        lead = L().notUnderstood;
      } else if (r.silence) lead = L().didntHear;
    }
  }
  function pickForm(text) {
    const t = text.toLowerCase();
    for (const [key, f] of Object.entries(FORMS)) {
      if (f.kw.some((k) => t.includes(k.toLowerCase()))) return key;
    }
    return null;
  }

  function showTalk(f, n, total) {
    show('talk');
    $('#stepLabel').textContent = `${L().step} ${n} / ${total}`;
    $('#progressFill').style.width = Math.round(((n - 1) / total) * 100) + '%';
    $('#promptIcon').textContent = f.icon;
    $('#promptHint').textContent = f.hint[S.lang];
    $('#confirmRow').hidden = true;
    $('#btnHelp').classList.remove('pulse');
    $('#btnSkip').hidden = !f.skip;
    setTranscript('');
    const chips = $('#chips');
    chips.innerHTML = '';
    chips.hidden = true;
    showTypeBox(false);
    if (f.type === 'choice') showChips(f); // tap buttons are always shown for multiple-choice questions
  }
  function showChips(f) {
    const chips = $('#chips');
    chips.innerHTML = '';
    const add = (label, text) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.onclick = () => submitInput({ text, typed: true, confidence: 1 });
      chips.appendChild(b);
    };
    if (f.type === 'amount') [500, 1000, 2000, 5000, 10000].forEach((n) => add('₹ ' + n.toLocaleString('en-IN'), String(n)));
    else if (f.type === 'choice') f.options.forEach((o) => add(o.label[S.lang], o.label[S.lang]));
    chips.hidden = !chips.children.length;
  }
  function showFallback(f) {
    showTypeBox(true);
    showChips(f);
  }

  // Repeat the value back and wait for yes / no. A fresh value spoken instead of "yes" replaces the old one.
  async function confirmValue(f, value) {
    let silences = 0;
    const row = $('#confirmRow');
    const showIt = () => { $('#confirmValue').hidden = false; $('#confirmValue').textContent = display(f, value); row.hidden = false; };
    showIt();
    for (;;) {
      const msg = `${L().youSaid} ${speakable(f, value)}. ${L().isCorrect}`;
      setBubble(msg); await speak(msg);
      const r = await hear(8000);
      if (r.intent === 'yes' || r.intent === 'no') { row.hidden = true; return { answer: r.intent, value }; }
      if (r.intent === 'back') { row.hidden = true; return { answer: 'back', value }; }
      if (r.intent === 'help') { await helpFlow(); continue; }
      if (r.micDenied) { enableDemo(true, L().micDenied); continue; }
      if (r.silence || r.error) { if (++silences >= 3) { await offerHelp(); silences = 0; } continue; }
      if (r.text) {
        const yn = P.yesNo(r.text);
        if (yn) { row.hidden = true; return { answer: yn, value }; }
        const cmd = P.command(r.text);
        if (cmd === 'back') { row.hidden = true; return { answer: 'back', value }; }
        if (cmd === 'help') { await helpFlow(); continue; }
        if (cmd === 'repeat') continue;
        const nv = parseField(f, r);
        if (nv != null && nv !== value) { value = nv; showIt(); continue; }
        await speak(L().pleaseYesNo);
      }
    }
  }

  async function collectField(f, n, total) {
    showTalk(f, n, total);
    let fails = 0, lead = '';
    for (;;) {
      $('#confirmRow').hidden = true;
      const msg = (lead ? lead + ' ' : '') + f.q[S.lang];
      setBubble(msg); setTranscript(''); await speak(msg); lead = '';
      const r = await hear(9000);

      if (r.intent === 'back') return { back: true };
      if (r.intent === 'help') { await helpFlow(); continue; }
      if (r.intent === 'repeat') continue;
      if (r.intent === 'skip') { if (f.skip) return handleSkip(f); continue; }
      if (r.micDenied) { enableDemo(true, L().micDenied); lead = L().micDenied; continue; }
      if (r.silence) {
        fails++; lead = L().didntHear;
        if (fails >= 2) showFallback(f);
        if (fails >= 3) { await offerHelp(); fails = 1; }
        continue;
      }
      if (r.error) { fails++; lead = L().notUnderstood; if (fails >= 2) showFallback(f); continue; }

      // From here on we have text (spoken or typed).
      if (!r.typed && r.confidence > 0 && r.confidence < 0.4) {
        fails++; lead = L().noisy; if (fails >= 2) showFallback(f); continue;
      }
      const cmd = P.command(r.text);
      if (cmd === 'back') return { back: true };
      if (cmd === 'help') { await helpFlow(); continue; }
      if (cmd === 'repeat') continue;

      // "I don't have it", "I don't know", "skip" - only for fields that may be skipped
      if (f.skip && P.wantsSkip(r.text)) return handleSkip(f);

      let value = parseField(f, r);
      let viaLLM = false;
      if (value == null && LLM.available) {
        setMic('thinking'); setTranscript('…');
        value = await askLLM(f, r);
        viaLLM = value != null;
        setTranscript(viaLLM ? '✨ ' + L().aiHelped : '“' + r.text + '”');
      }
      if (value == null) {
        fails++; lead = L().notUnderstood;
        if (fails >= 2) showFallback(f);
        if (fails >= 3) lead += ' ' + L().helpHint;
        continue;
      }
      const res = await confirmValue(f, value);
      if (res.answer === 'yes') return { value: res.value };
      if (res.answer === 'back') return { back: true };
      lead = L().retry;
    }
  }

  // Plain yes/no question (buttons + voice). Returns 'yes' or 'no'.
  async function askYesNo(question) {
    const row = $('#confirmRow');
    $('#confirmValue').hidden = true; row.hidden = false;
    let silences = 0;
    try {
      for (;;) {
        setBubble(question); await speak(question);
        const r = await hear(9000);
        if (r.intent === 'yes' || r.intent === 'no') return r.intent;
        if (r.intent === 'back') return 'no';
        if (r.intent === 'help') { await helpFlow(); continue; }
        if (r.micDenied) { enableDemo(true, L().micDenied); continue; }
        if (r.silence || r.error) { if (++silences >= 3) { await offerHelp(); silences = 0; } continue; }
        if (r.text) {
          const yn = P.yesNo(r.text);
          if (yn) return yn;
          if (P.command(r.text) === 'help') { await helpFlow(); continue; }
          await speak(L().pleaseYesNo);
        }
      }
    } finally { row.hidden = true; $('#confirmValue').hidden = false; }
  }

  // The person does not have / does not know this item.
  async function handleSkip(f) {
    if (f.skip === 'account' && S.formKey !== 'open') {
      // No account number: a withdrawal/deposit slip makes no sense. Offer to open a new account instead.
      const yn = await askYesNo(L().noAccountQ);
      if (yn === 'yes') return { switchForm: 'open' };
      await speak(L().staffWillFill);
      return { value: SKIP };
    }
    await speak(L().skipped);
    return { value: SKIP };
  }

  /* ---------------- review and finish ---------------- */
  function renderReview(fields) {
    const rows = $('#reviewRows');
    rows.innerHTML = '';
    fields.forEach((f, i) => {
      const div = document.createElement('div');
      div.className = 'row'; div.id = 'row-' + i;
      div.innerHTML = `<div class="ico">${f.icon}</div><div><div class="lbl">${esc(f.label[S.lang])}</div><div class="val">${esc(display(f, S.values[f.id]))}</div></div>`;
      if (!f.auto) {
        const b = document.createElement('button');
        b.textContent = L().change;
        b.onclick = () => submitInput({ intent: 'edit', idx: i });
        div.appendChild(b);
      } else div.appendChild(document.createElement('span'));
      rows.appendChild(div);
    });
  }
  function matchField(fields, text) {
    const t = text.toLowerCase();
    let best = -1, bestLen = 0;
    fields.forEach((f, i) => {
      if (f.auto) return;
      f.kw.forEach((k) => { if (t.includes(k.toLowerCase()) && k.length > bestLen) { best = i; bestLen = k.length; } });
    });
    return best;
  }

  async function reviewLoop(fields) {
    let readout = true;
    for (;;) {
      renderReview(fields); show('review');
      $('#btnHelpReview').classList.remove('pulse');
      if (readout) {
        setBubble(L().reviewIntro); await speak(L().reviewIntro);
        for (let i = 0; i < fields.length; i++) {
          const f = fields[i];
          $('#row-' + i).classList.add('reading');
          await speak(`${f.label[S.lang]}: ${speakable(f, S.values[f.id])}`);
          $('#row-' + i).classList.remove('reading');
        }
      }
      readout = false;
      let asking = 'submit', silences = 0;
      for (;;) {
        const q = asking === 'submit' ? L().submitQ : L().tapToChange;
        setBubble(q); setTranscript(''); await speak(q);
        const r = await hear(12000);
        if (r.intent === 'edit') return { edit: r.idx };
        if (r.intent === 'submit' || r.intent === 'yes') return { submit: true };
        if (r.intent === 'no') { asking = 'change'; continue; }
        if (r.intent === 'help') { await helpFlow(); continue; }
        if (r.micDenied) { enableDemo(true, L().micDenied); continue; }
        if (r.silence || r.error) { if (++silences >= 3) { await offerHelp(); silences = 0; } continue; }
        if (r.text) {
          if (P.command(r.text) === 'help') { await helpFlow(); continue; }
          const idx = matchField(fields, r.text);
          if (idx >= 0) return { edit: idx };
          const yn = P.yesNo(r.text);
          if (yn === 'yes') return { submit: true };
          if (yn === 'no') { asking = 'change'; continue; }
          await speak(L().pleaseYesNo);
        }
      }
    }
  }

  function buildSlip(fields) {
    const lang = S.lang;
    const rows = fields.map((f) => `<tr><td class="k">${esc(f.label[lang])}<small>${lang === 'en' ? '' : esc(f.label.en)}</small></td><td>${esc(display(f, S.values[f.id]))}</td></tr>`).join('');
    $('#slip').innerHTML =
      `<div class="slip-bank">${esc(L().slipBank)}: ______________________</div>` +
      `<h2>${esc(FORMS[S.formKey].title[lang])}${lang === 'en' ? '' : ' / ' + esc(FORMS[S.formKey].title.en)}</h2>` +
      `<table>${rows}</table>` +
      `<div class="sign">${esc(L().signature)}</div>` +
      `<div class="note">${esc(L().slipNote)}</div>`;
  }

  /* ---------------- the whole session ---------------- */
  async function runSession(lang) {
    cancelAll();
    S.lang = lang; applyLangUI();
    const run = S.run;
    try {
      let nextForm = null, carry = {};
      for (;;) { // outer loop: "Back" on the first question returns to the form choice; "no account" switches form
        S.values = { ...carry };
        S.formKey = nextForm || await chooseForm();
        const pre = new Set(Object.keys(carry)); // answers carried over from the previous form (already confirmed)
        nextForm = null; carry = {};
        const fields = FORMS[S.formKey].fields.map(field);
        const skipField = (f) => f.auto || pre.has(f.id);
        const asked = fields.filter((f) => !skipField(f));
        const stepOf = (f) => Math.max(1, asked.indexOf(f) + 1);
        let i = 0, restart = false, switched = null;
        while (i < fields.length) {
          const f = fields[i];
          if (f.auto) { S.values[f.id] = todayStr(); i++; continue; }
          if (pre.has(f.id)) { i++; continue; }
          const out = await collectField(f, stepOf(f), asked.length);
          if (out.switchForm) { switched = out.switchForm; break; }
          if (out.back) {
            let j = i - 1;
            while (j >= 0 && skipField(fields[j])) j--;
            if (j < 0) { restart = true; break; }
            i = j; continue;
          }
          S.values[f.id] = out.value; i++;
        }
        if (switched) {
          carry = { name: S.values.name }; nextForm = switched;
          await speak(L().openInstead);
          continue;
        }
        if (restart) continue;

        for (;;) {
          const res = await reviewLoop(fields);
          if (res.submit) break;
          const f = fields[res.edit];
          const out = await collectField(f, stepOf(f), asked.length);
          if (out.value !== undefined) S.values[f.id] = out.value;
        }

        buildSlip(fields);
        show('done');
        await speak(L().done);
        return;
      }
    } catch (e) {
      if (e !== CANCEL) { console.error(e); setBanner('Something went wrong: ' + (e && e.message ? e.message : e)); }
    }
    return run;
  }

  function clearData() { S.values = {}; $('#slip').innerHTML = ''; $('#reviewRows').innerHTML = ''; }

  /* ---------------- wiring ---------------- */
  function init() {
    loadVoices();
    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;

    if (!SR) setBanner('Voice input needs Chrome (Android or desktop). Demo mode is on: you can type answers, and the app still speaks.');
    $('#demoToggle').checked = S.demo;
    $('#statusVoice').textContent = SR ? '🎙️ Voice input: supported in this browser' : '🎙️ Voice input: not supported here (use Chrome) – demo mode on';
    showLLMStatus();
    checkLLM();

    document.querySelectorAll('.lang').forEach((b) => { b.onclick = () => runSession(b.dataset.lang); });
    $('#btnLang').onclick = () => { cancelAll(); clearData(); show('lang'); };
    $('#btnYes').onclick = () => submitInput({ intent: 'yes' });
    $('#btnNo').onclick = () => submitInput({ intent: 'no' });
    $('#btnSubmit').onclick = () => submitInput({ intent: 'submit' });
    $('#btnReviewNo').onclick = () => submitInput({ intent: 'no' });
    $('#btnBack').onclick = () => submitInput({ intent: 'back' });
    $('#btnRepeat').onclick = () => submitInput({ intent: 'repeat' });
    $('#btnHelp').onclick = () => submitInput({ intent: 'help' });
    $('#btnSkip').onclick = () => submitInput({ intent: 'skip' });
    $('#btnHelpReview').onclick = () => submitInput({ intent: 'help' });
    $('#btnHelpContinue').onclick = () => { if (S.helpResolve) S.helpResolve(); };
    $('#btnPrint').onclick = () => window.print();
    $('#btnAgain').onclick = () => { clearData(); runSession(S.lang); };

    ['#micBtnForm', '#micBtn', '#micBtnReview'].forEach((sel) => {
      $(sel).onclick = () => {
        if (S.demo) { $('#typeInput').focus(); return; }
        if (S.pending) S.pending.startListening();
        else if ('speechSynthesis' in window) speechSynthesis.cancel(); // tap while speaking = skip to listening
      };
    });

    $('#typeBox').onsubmit = (e) => {
      e.preventDefault();
      const v = $('#typeInput').value.trim();
      if (!v) return;
      $('#typeInput').value = '';
      setTranscript('“' + v + '”');
      submitInput({ text: v, typed: true, confidence: 1 });
    };
    $('#demoToggle').onchange = (e) => enableDemo(e.target.checked, e.target.checked ? 'Demo mode: type your answers. The app still speaks.' : '');

    window.addEventListener('pagehide', clearData);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    show('lang');
  }

  init();
})();
