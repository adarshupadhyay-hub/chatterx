# AI Reply Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A button that offers 3 short replies using Groq's free plan.

**Architecture:** A dependency-free Vercel function (`api/suggest.js`) verifies the Firebase sign-in and calls Groq. A separate browser file (`suggest.js`) sends the last 10 text messages and shows the suggestions.

**Tech Stack:** Plain JavaScript, Vercel Node.js function, Groq `openai/gpt-oss-20b`, Firebase Auth REST, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-23-reply-suggestions-design.md`

## Global Constraints
- Free plan only; no npm dependencies; no build step.
- Key only in the Vercel variable `GROQ_API_KEY`.
- Signed-in users only. Last 10 text messages only. Never auto-send. Store nothing.

## Review Focus
- User switches chat while waiting: old suggestions must not appear in the new chat.
- Chat with no text messages: say so, send nothing.
- Hidden mystery drops, polls, lists, pulses: never sent.
- Groq limit reached (429): a plain "try again shortly" message.
- Model returns extra text or numbering: still at most 3 clean suggestions.

### Task 1: Server function
**Files:** Create `api/suggest.js`, `tests/suggest-api.test.js`
**Produces:** `POST` with `Authorization: Bearer <Firebase ID token>`, body `{messages:[{mine:boolean,text:string}]}`, returns `{suggestions:string[]}` or `{error:string}`.
- [ ] Write tests (fake `global.fetch`): OPTIONS 204; wrong method 405; no or bad token 401; empty messages 400; only the last 10 sent, each cut to 500 characters; Groq 429 gives 429; missing key 500; at most 3 suggestions, numbering removed.
- [ ] Run `node --test tests/`; expect FAIL (module missing).
- [ ] Implement `module.exports = async (request, response)`. Verify the token with `identitytoolkit.googleapis.com/v1/accounts:lookup`. CORS: allow origin from `ALLOWED_ORIGIN`, default `*`. Groq: `reasoning_effort:'low'`, `include_reasoning:false`, `max_completion_tokens:600`.
- [ ] Run tests; expect PASS. Commit.

### Task 2: Button and suggestions
**Files:** Create `suggest.js`, `tests/suggest-client.test.js`; modify `index.html`, `chatterx.css`
**Consumes:** Task 1's request and response. Globals `getChat`, `auth`, `toast`, `autosize`, `ME`, `esc`.
**Produces:** `recentTexts(messages, me): {mine,text}[]`; setting `window.CHATTERX_AI_URL`, default `/api/suggest`.
- [ ] Write tests: `recentTexts` drops empty, mystery, poll, todo and pulse messages and keeps the last 10.
- [ ] Run; expect FAIL.
- [ ] Implement: ✨ button in the composer, chips above it, tap fills `#messageInput` only, ignore a reply if the chat changed, clear chips on chat change and send.
- [ ] Run tests and `node --check suggest.js`; view the page in a headless browser. Commit.

### Task 3: Setup guide
**Files:** Modify `README.md`
- [ ] Add steps: Groq key, Zero Data Retention, Vercel import, `GROQ_API_KEY`, `CHATTERX_AI_URL` if the app is hosted elsewhere. Commit.
