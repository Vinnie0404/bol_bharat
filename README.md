# Bol Bharo (बोल भरो) – fill bank forms by speaking

Many elderly and low-literacy people in India cannot fill bank forms on their own. They depend on strangers or busy staff, and must share Aadhaar, account and phone numbers with them. **Bol Bharo** lets them fill a form just by talking, in their own language. It asks one question at a time, repeats every answer back, waits for "yes", and prints a correctly filled slip for the bank staff to verify.

- **Languages:** Hindi, Marathi, English (add more in `app/i18n.js`)
- **Forms:** Withdrawal slip, Deposit slip, Account opening form (name, father/husband, date of birth, gender, address, mobile, nominee)
- **No typing or reading needed:** every question is spoken *and* shown in large text with an icon
- **Hybrid understanding:** fast built-in rules first; an **LLM steps in only when the rules can't understand an answer** (see [How the LLM is used](#how-the-llm-is-used))

## Run it

### With Docker (recommended)
```bash
docker compose up --build
# open http://localhost:8080
```
No `.env` file or API keys are needed. The main screen loads without them, and the one optional feature that needs a key (the LLM) shows **"key not set"** and the app uses its built-in rules.

To turn the LLM on, copy `.env.example` to `.env`, put your key in `LLM_API_KEY`, and run `docker compose up --build` again.

### Without Docker
Rules only (no LLM):
```bash
cd app
python3 -m http.server 8080
# open http://localhost:8080  (localhost counts as secure, so the microphone works)
```
With the LLM (needs Node 18+, no npm install):
```bash
LLM_API_KEY=your_key node server/server.js
# open http://localhost:3000
```

### Live deployment (Netlify)
Connect this repo in Netlify. `netlify.toml` publishes the `app/` folder and routes `/api/*` to the two functions in `netlify/functions/`. To enable the LLM, add `LLM_API_KEY` (and optionally the other variables below) under **Site configuration -> Environment variables** and redeploy. Dragging only the `app/` folder into Netlify Drop also works, but then there is no LLM (rules only).
The microphone **requires HTTPS**, which Netlify provides automatically.

> **Use Chrome** (Android or desktop). Firefox and many other browsers do not support the Web Speech recognition API.

## Environment variables
All optional. See `.env.example`.

| Variable | Default | What it does |
|---|---|---|
| `LLM_API_KEY` | _(empty)_ | Key for the LLM. Stays on the server and is **never sent to the browser**. Empty = the first screen shows "key not set" and only the built-in rules are used. |
| `LLM_PROVIDER` | `anthropic` | `anthropic` (Claude API) or `openai` (any OpenAI-compatible chat-completions endpoint). |
| `LLM_MODEL` | provider default | Anthropic default: `claude-haiku-5-5`. Required for `openai`. |
| `LLM_API_URL` | provider default | Anthropic default: `https://api.anthropic.com/v1/messages`. Required for `openai` (full chat-completions URL). |
| `LLM_API_VERSION` | `2026-10-21` | Anthropic API version header. |
| `LLM_ALLOW_SENSITIVE` | `false` | `false` = mobile and account numbers are **never** sent to the LLM. `true` = allow it. |
| `APP_DEMO_MODE` | `false` | `true` starts in demo mode: answers are typed, the app still speaks. |
| `PORT` | `8080` | Host port for `docker compose`. |

## How the LLM is used
Speech-to-text comes from the browser. The LLM is the **language-understanding layer** on top of it.

1. **Rules first.** `app/parsers.js` handles the common cases instantly, for free and offline (digits, common Hindi/Marathi/English number words, names, dates, yes/no).
2. **LLM only as a fallback.** If the rules cannot understand an answer (for example romanised Hindi like "ek hazaar rupaye", a messy Hinglish name, an unusual way of saying a date or gender), the browser sends that one transcript to our own `/api/interpret` endpoint. The server adds the API key, calls the model with a strict prompt, and returns a single value.
3. **Never trusted blindly.** The value the LLM returns goes back through the **same validators** (a mobile number must still be a valid 10-digit number, an amount a positive integer, a choice one of the allowed options). Then the app **reads it back and waits for the person to say yes**. The LLM can never put anything in the form that the person has not confirmed.
4. **Prompt-injection safe.** The transcript is passed as data, the system prompt says it is never an instruction, and the output is validated anyway.
5. **Privacy by default.** Mobile and account numbers are not sent to the LLM unless `LLM_ALLOW_SENSITIVE=true`. Nothing is stored by our server. The server keeps no logs of transcripts. The LLM provider does receive the transcript text of the answers that reach it, so choose a provider and data terms that suit a banking setting.
6. **Graceful degradation.** No key, no network, a timeout (9 s) or an invalid reply all fall back to the normal "sorry, I did not understand, please say it again" flow.

## How it works (end to end)
1. **Choose a language** (tap a big button). The app speaks in that language from now on.
2. **Choose a form** by voice ("withdraw money") or by tapping a card.
3. **One question per field.** The app speaks the question and shows it with an icon. The user answers by voice.
4. **Repeat-back.** "You said: 98765, 43210. Is this correct?" Nothing is saved until the user says yes. If the user says a corrected value instead of yes/no, the app picks it up and confirms again.
5. **Review.** The whole form is read out. The user can say or tap which item to change.
6. **Printable slip.** A filled slip (labels in the user's language plus English) with a signature line. Print or "Save as PDF" from the browser. Staff verify it and check ID proof.
7. **Privacy.** Nothing is stored. Data is cleared when the session ends or the page closes.

### Commands the user can say at any time
back · repeat · help (also available as big buttons). "Help" shows a "staff is coming" screen (a demo of the staff-call flow).

### When things go wrong
| Situation | What the app does |
|---|---|
| Silence for 9 s | Gently asks again. After 2 tries it shows a type/tap fallback (and amount buttons). After 3 it offers the Help button. |
| Noise / low confidence | "It is a bit noisy here, please speak closer to the phone." |
| Answer not understood (bad number, invalid date…) | Tries the recogniser's alternative transcripts, then asks the LLM (if a key is set), then says so and re-asks. |
| Accents / Hinglish | Uses the regional recogniser (`hi-IN`, `mr-IN`, `en-IN`), accepts English number words in any language, strips fillers like "ji" and "मेरा नाम", and always confirms by reading back. |
| Microphone blocked | Switches to demo mode (typing) automatically. |
| "I don't have an account number" (or "पता नहीं", "नाही", "skip", or the Skip button) on a withdrawal/deposit slip | Says a slip can't be filled without one and offers to **open a new account**. If yes, it switches to the account opening form and keeps the name already given. If no, it leaves the field for staff ("Not given (staff to fill)") and continues. |
| "I don't have it" for father's name, mobile number or nominee | Skips that item and marks it "Not given". Nothing blocks the flow. |
| Multiple-choice questions (gender) | Tap buttons are always shown next to the voice option. |

## Project layout
```
app/                static web app (index.html, app.js, parsers.js, i18n.js, style.css, PWA files)
server/llm.js       LLM interpreter (Anthropic or OpenAI-compatible), shared by the two entry points below
server/server.js    zero-dependency Node server: serves app/ and /api/status, /api/interpret (used by Docker)
netlify/functions/  the same two endpoints as Netlify Functions
tests/              parser tests and LLM/server tests (no API key needed)
Dockerfile, docker-compose.yml, netlify.toml, .env.example
```

## Tests
```bash
node tests/parsers.test.js   # speech parsers
node tests/llm.test.js       # LLM module and server, against a local fake LLM (no key or network needed)
```
The first covers amounts in digits and words, mobile and account numbers, names, dates of birth, yes/no in three languages, voice commands and "I don't have it". The second covers both LLM providers, request format, input validation, the privacy rule for mobile/account numbers, upstream failures and static-file safety.

## Known limitations (prototype)
- Speech recognition and voices come from the browser (Chrome sends audio to Google's service). A phone without a Marathi voice reads Marathi with a Hindi voice.
- Number words are best-effort. Digits are what the recogniser usually returns; spoken Hindi/Marathi number words work for common cases only.
- Dates of birth are most reliable when spoken as digits ("15 March 1950").
- Names stay in the script the user spoke in (Devanagari). Transliteration to English for the bank copy is a next step.
- The LLM was tested against a fake LLM server and with mocked answers in simulated sessions. Accuracy with a real model and real accents still has to be measured.
- The LLM adds a network round trip (a second or two) only for answers the rules cannot read.
- Aadhaar/PAN are deliberately **not** collected: staff verify ID.
- The slip is a generic layout, not a specific bank's official form.

## Next steps
Server-side speech-to-text built for Indian languages (Sarvam or Bhashini) for noisy rooms and strong accents, LLM transliteration of names for the bank copy, more languages, bank-specific form templates, measuring accuracy on real recordings, and pilots at branches and BC points with NGO partners.
