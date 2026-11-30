/* Bol Bharo - turns raw speech transcripts into clean form values.
   Pure functions, no DOM. Works in the browser (window.Parsers) and in Node (tests). */
(function (root) {
  'use strict';

  const DEV = '०१२३४५६७८९';
  const normDigits = (s) => String(s || '').replace(/[०-९]/g, (d) => DEV.indexOf(d));
  // Drop chandrabindu / anusvara / visarga / nukta so spelling variants match (पाँच = पांच, हज़ार = हजार)
  const nz = (s) => String(s || '').replace(/[ँंः़]/g, '');

  function clean(s) {
    return normDigits(s)
      .toLowerCase()
      .replace(/(\d),(?=\d)/g, '$1')
      .replace(/[,;:!?'"“”()\[\]।+]/g, ' ')
      .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const tokens = (s) => (clean(s) ? clean(s).split(' ') : []);

  /* ---------- number words (English, Hindi, a little Marathi) ---------- */
  const NUM = {};
  const add = (word, n) => { NUM[nz(word)] = n; };

  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
    .split(' ').forEach((w, i) => add(w, i));
  Object.entries({ twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 })
    .forEach(([w, n]) => add(w, n));

  ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस ' +
   'इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस ' +
   'इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास ' +
   'इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ ' +
   'इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर ' +
   'इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी ' +
   'इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे ' +
   'इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे')
    .split(' ').forEach((w, i) => add(w, i));
  add('छ', 6); add('पांच', 5);

  // Marathi extras
  Object.entries({
    दोन: 2, सहा: 6, नऊ: 9, दहा: 10, अकरा: 11, बारा: 12, तेरा: 13, चौदा: 14, पंधरा: 15, सोळा: 16, सतरा: 17,
    अठरा: 18, एकोणीस: 19, वीस: 20, पंचवीस: 25, चाळीस: 40, पन्नास: 50, ऐंशी: 80, नव्वद: 90, पाच: 5,
  }).forEach(([w, n]) => add(w, n));

  add('डेढ़', 1.5); add('ढाई', 2.5); add('dedh', 1.5); // डेढ़ सौ = 150, ढाई हज़ार = 2500

  const HUNDRED = new Set(['hundred', 'सौ', 'सो', 'शंभर'].map(nz));
  const MULT = {};
  [['thousand', 1e3], ['k', 1e3], ['हजार', 1e3], ['lakh', 1e5], ['lakhs', 1e5], ['lac', 1e5], ['लाख', 1e5],
   ['crore', 1e7], ['करोड', 1e7], ['करोड़', 1e7], ['कोटी', 1e7]].forEach(([w, n]) => { MULT[nz(w)] = n; });

  function wordsToNumber(toks) {
    let total = 0, cur = 0, seen = false;
    for (const raw of toks) {
      const k = nz(raw);
      if (/^\d+$/.test(k)) { cur += parseInt(k, 10); seen = true; continue; }
      const kk = k.match(/^(\d+)k$/);
      if (kk) { total += parseInt(kk[1], 10) * 1000; seen = true; continue; }
      if (NUM[k] !== undefined) { cur += NUM[k]; seen = true; continue; }
      const she = k.match(/^(.+)शे$/); // पाचशे = 500
      if (she && NUM[she[1]] !== undefined) { cur += NUM[she[1]] * 100; seen = true; continue; }
      if (HUNDRED.has(k)) { cur = (cur || 1) * 100; seen = true; continue; }
      if (MULT[k]) { total += (cur || 1) * MULT[k]; cur = 0; seen = true; continue; }
    }
    return seen ? total + cur : null;
  }

  function parseAmount(text) {
    const raw = wordsToNumber(tokens(text));
    const n = raw == null ? null : Math.round(raw);
    return n && n > 0 && n <= 10000000 ? n : null;
  }

  /* ---------- digit strings: mobile / account ---------- */
  const DIGIT_WORDS = {};
  [['zero', 0], ['oh', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
   ['शून्य', 0], ['एक', 1], ['दो', 2], ['तीन', 3], ['चार', 4], ['पाँच', 5], ['पांच', 5], ['छह', 6], ['छः', 6], ['छ', 6], ['सात', 7], ['आठ', 8], ['नौ', 9],
   ['दोन', 2], ['पाच', 5], ['सहा', 6], ['नऊ', 9]].forEach(([w, n]) => { DIGIT_WORDS[nz(w)] = n; });

  function parseDigits(text, min, max) {
    let out = '', rep = 1;
    for (const raw of tokens(text)) {
      const k = nz(raw);
      if (/^\d+$/.test(k)) { out += k.length === 1 ? k.repeat(rep) : k; rep = 1; continue; }
      if (k === 'double' || k === 'डबल') { rep = 2; continue; }
      if (k === 'triple' || k === 'ट्रिपल') { rep = 3; continue; }
      if (DIGIT_WORDS[k] !== undefined) { out += String(DIGIT_WORDS[k]).repeat(rep); rep = 1; continue; }
    }
    return out.length >= min && out.length <= max ? out : null;
  }

  function parseMobile(text) {
    let d = parseDigits(text, 10, 13);
    if (!d) return null;
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? d : null;
  }

  function parseAccount(text) {
    return parseDigits(text, 9, 18);
  }

  /* ---------- names, address ---------- */
  const FILLER = new Set(['ji', 'shri', 'shree', 'sri', 'smt', 'shrimati', 'mr', 'mrs', 'ms', 'my', 'name', 'is', 'am', 'i', 'this',
    'मेरा', 'मेरी', 'नाम', 'है', 'जी', 'श्री', 'श्रीमती', 'सुश्री', 'श्रीयुत', 'माझे', 'माझं', 'माझा', 'नाव', 'आहे', 'हूँ', 'हूं', 'मैं', 'मी']
    .map(nz));

  function parseName(text) {
    const words = String(text || '')
      .replace(/[^\p{L}\p{M}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .filter((w) => !FILLER.has(nz(w.toLowerCase())));
    if (!words.length) return null;
    const out = words.map((w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ');
    return out.length >= 2 ? out : null;
  }

  function parseAddress(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length >= 4 ? t : null;
  }

  /* ---------- date of birth ---------- */
  const MONTHS = [
    ['jan', 'जनवरी', 'जानेवारी'], ['feb', 'फरवरी', 'फेब्रुवारी'], ['mar', 'मार्च'], ['apr', 'अप्रैल', 'अप्रेल', 'एप्रिल'],
    ['may', 'मई', 'मे'], ['jun', 'जून'], ['jul', 'जुलाई', 'जुलै'], ['aug', 'अगस्त', 'अगस्ट', 'ऑगस्ट'],
    ['sep', 'सितंबर', 'सितम्बर', 'सप्टेंबर'], ['oct', 'अक्टूबर', 'अक्तूबर', 'ऑक्टोबर'],
    ['nov', 'नवंबर', 'नवम्बर', 'नोव्हेंबर'], ['dec', 'दिसंबर', 'दिसम्बर', 'डिसेंबर'],
  ];
  function monthOf(tok) {
    const k = nz(tok);
    for (let i = 0; i < 12; i++) {
      for (const v of MONTHS[i]) {
        if (/^[a-z]+$/.test(v)) { if (/^[a-z]+$/.test(k) && k.length >= 3 && k.startsWith(v)) return i; }
        else if (k === nz(v)) return i;
      }
    }
    return -1;
  }
  const pad = (n) => String(n).padStart(2, '0');

  function parseDob(text) {
    const t = clean(text).replace(/(\d)[\/\-.](?=\d)/g, '$1 ').replace(/(\d)[\/\-.](?=\d)/g, '$1 ');
    const toks = t.split(' ').filter(Boolean);
    const nums = toks.filter((x) => /^\d+$/.test(x)).map(Number);
    let mi = -1;
    for (const tk of toks) { const m = monthOf(tk); if (m >= 0) { mi = m; break; } }
    let d, m, y;
    if (mi >= 0) {
      if (nums.length < 2) return null;
      d = nums[0]; y = nums[1]; m = mi + 1;
      if (nums[0] > 31 && nums[1] <= 31) { y = nums[0]; d = nums[1]; }
    } else {
      if (nums.length < 3) return null;
      if (nums[0] >= 1000) { y = nums[0]; m = nums[1]; d = nums[2]; } else { d = nums[0]; m = nums[1]; y = nums[2]; }
    }
    if (y < 100) y += 1900;
    if (y < 1900 || y > new Date().getFullYear()) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return `${pad(d)}/${pad(m)}/${y}`;
  }

  /* ---------- yes / no and spoken commands ---------- */
  const YES = new Set(['हाँ', 'हां', 'हा', 'जी', 'ठीक', 'सही', 'बिल्कुल', 'होय', 'हो', 'बरोबर', 'yes', 'yeah', 'yep', 'ok', 'okay',
    'correct', 'right', 'haan', 'han', 'ha', 'sahi', 'theek', 'thik', 'ho', 'hoy', 'barobar'].map(nz));
  const NO = new Set(['नहीं', 'नही', 'ना', 'नको', 'नाही', 'गलत', 'चूक', 'चुकीचे', 'चुकीचं', 'no', 'nope', 'nahi', 'nahin', 'nako', 'galat',
    'wrong', 'incorrect'].map(nz));

  function yesNo(text) {
    const tk = tokens(text).map(nz);
    if (tk.some((x) => NO.has(x))) return 'no';
    if (tk.some((x) => YES.has(x))) return 'yes';
    return null;
  }

  const BACK = new Set(['पीछे', 'पिछला', 'वापस', 'मागे', 'मागील', 'back', 'previous'].map(nz));
  const HELP = new Set(['मदद', 'सहायता', 'मदत', 'सहाय्य', 'help', 'staff', 'स्टाफ', 'कर्मचारी'].map(nz));
  const REPEAT = new Set(['दोबारा', 'दुबारा', 'फिर', 'पुन्हा', 'परत', 'पुनः', 'repeat', 'again'].map(nz));

  // Only short utterances count as commands, so "back" inside an address is not a command.
  function command(text) {
    const tk = tokens(text).map(nz);
    if (!tk.length || tk.length > 4) return null;
    if (tk.some((x) => HELP.has(x))) return 'help';
    if (tk.some((x) => BACK.has(x))) return 'back';
    if (tk.some((x) => REPEAT.has(x))) return 'repeat';
    return null;
  }

  /* ---------- "I don't have it / I don't know / skip" ---------- */
  const NEG = new Set(['नहीं', 'नही', 'नाही', 'नको', 'no', 'not', 'don', 'dont', 'nahi', 'nahin', 'nai', 'without'].map(nz));
  const HAVEKNOW = new Set(['है', 'हैं', 'पता', 'मालूम', 'आहे', 'माहित', 'माहीत', 'माहिती', 'have', 'know', 'account', 'खाता', 'खाते',
    'number', 'नंबर', 'पास', 'कोई', 'पासबुक', 'passbook'].map(nz));
  const SKIPW = new Set(['skip', 'छोड़ो', 'छोड़ें', 'छोड़', 'स्किप', 'सोडा', 'वगळा'].map(nz));

  // "मेरे पास खाता नहीं है", "पता नहीं", "I don't have it", "skip"
  function dontHave(text) {
    const tk = tokens(text).map(nz);
    if (tk.some((x) => SKIPW.has(x))) return true;
    return tk.some((x) => NEG.has(x)) && tk.some((x) => HAVEKNOW.has(x));
  }
  // Also treat a bare "नहीं" / "no" as a skip (only used for fields that can be skipped).
  function wantsSkip(text) {
    if (dontHave(text)) return true;
    const tk = tokens(text);
    return tk.length > 0 && tk.length <= 2 && yesNo(text) === 'no';
  }

  const api = { clean, nz, wordsToNumber, parseAmount, parseDigits, parseMobile, parseAccount, parseName, parseAddress, parseDob, yesNo, command, dontHave, wantsSkip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Parsers = api;
})(typeof window !== 'undefined' ? window : globalThis);
