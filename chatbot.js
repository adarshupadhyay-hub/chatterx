/* Chatterbot: the assistant button, its side menu, the ask-anything window and the wake words. */
(function () {
  // Returns what was said after "hey chatbot", or null when the wake words are not there.
  function afterWake(heard) {
    const match = String(heard || '').match(/\bhey[\s,]*(?:chat|chatter)[\s-]*bot\b[\s,.!?]*(.*)$/i);
    return match ? match[1].trim() : null;
  }
  function translateSource(draft, messages, me) {
    if (String(draft || '').trim()) return { text: draft.trim(), draft: true };
    const last = [...(messages || [])].reverse().find(m => m.senderId !== me && (!m.messageKind || m.messageKind === 'text') && m.text?.trim());
    return last ? { text: last.text.trim(), draft: false } : null;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { afterWake, translateSource };
  if (typeof document === 'undefined') return;

  const find = selector => document.querySelector(selector);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const setting = () => { try { return localStorage.getItem('chatterx-wake') === 'on'; } catch { return false; } };
  let history = [], turn = 0, wake = null, dictation = null;

  async function request(body) {
    const reply = await fetch(window.CHATTERX_BOT_URL || '/api/chatbot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() },
      body: JSON.stringify(body)
    });
    const data = await reply.json().catch(() => ({}));
    if (!reply.ok || !data.answer) throw new Error(data.error || 'Chatterbot could not answer.');
    return data.answer;
  }
  const problem = error => error instanceof TypeError ? 'Could not reach Chatterbot. Check your connection.' : error.message;

  /* ----- ask anything ----- */
  const orb = state => { find('#botDialog').dataset.state = state; find('#botStatus').textContent = { idle: 'Ask me anything', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…' }[state]; };
  function bubble(role, content) {
    const node = document.createElement('p');
    node.className = 'bot-msg ' + role;
    node.textContent = content;
    find('#botLog').append(node);
    node.scrollIntoView({ block: 'nearest' });
  }
  function speak(content) {
    if (!window.speechSynthesis) return orb('idle');
    const speech = new SpeechSynthesisUtterance(content);
    speech.onend = speech.onerror = () => orb('idle');
    orb('speaking');
    speechSynthesis.cancel(); speechSynthesis.speak(speech);
  }
  async function ask(question, byVoice) {
    question = String(question || '').trim();
    if (!question) return;
    const mine = ++turn;
    bubble('user', question);
    orb('thinking');
    try {
      const answer = await request({ mode: 'ask', text: question, history });
      if (mine !== turn) return;
      history = [...history, { role: 'user', text: question }, { role: 'assistant', text: answer }].slice(-6);
      bubble('assistant', answer);
      if (byVoice) speak(answer); else orb('idle');
    } catch (error) {
      if (mine !== turn) return;
      bubble('problem', problem(error));
      orb('idle');
    }
  }
  function openBot() {
    if (!auth?.currentUser) return;
    const dialog = find('#botDialog');
    if (find('#botDrawer').open) find('#botDrawer').close();
    if (!dialog.open) { orb('idle'); dialog.showModal(); }
  }
  function listen() {
    if (!Recognition) return bubble('problem', 'Voice is not supported in this browser. Type your question instead.');
    if (dictation) return dictation.stop();
    stopWake();
    window.speechSynthesis?.cancel();
    const recognition = dictation = new Recognition();
    recognition.lang = navigator.language || 'en-IN';
    recognition.onresult = event => ask(event.results[0][0].transcript, true);
    recognition.onerror = event => { if (event.error === 'not-allowed') bubble('problem', 'Allow the microphone to talk to me.'); };
    recognition.onend = () => { dictation = null; if (find('#botDialog').dataset.state === 'listening') orb('idle'); };
    orb('listening');
    recognition.start();
  }
  function closed() {
    turn++;
    dictation?.abort(); dictation = null;
    window.speechSynthesis?.cancel();
  }

  /* ----- "hey chatbot" ----- */
  const micBusy = () => !!document.querySelector('#callOverlay:not(.hidden)') || window.activeVoiceRecorder?.state === 'recording';
  const shouldWake = () => !!Recognition && setting() && !document.hidden && !dictation && !micBusy() && !!auth?.currentUser && !find('#botDialog').open;
  function stopWake() { const old = wake; wake = null; old?.abort(); }
  function syncWake() {
    if (!shouldWake()) return stopWake();
    if (wake) return;
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.lang = 'en-IN';
    recognition.onresult = event => {
      const question = afterWake(event.results[event.results.length - 1][0].transcript);
      if (question === null) return;
      stopWake();
      window.ChatterSounds?.play('bot-open');
      openBot();
      if (question) ask(question, true); else listen();
    };
    recognition.onerror = event => {
      if (event.error !== 'not-allowed' && event.error !== 'service-not-allowed') return;
      setWake(false);
      toast('Allow the microphone to use “Hey chatbot”.');
    };
    recognition.onend = () => { if (wake === recognition) wake = null; };
    wake = recognition;
    try { recognition.start(); } catch { wake = null; }
  }
  function setWake(on) {
    try { localStorage.setItem('chatterx-wake', on ? 'on' : 'off'); } catch {}
    find('#wakeToggle').checked = on;
    syncWake();
  }

  /* ----- side menu inside a chat ----- */
  const view = name => ['botMenu', 'botResult'].forEach(id => find('#' + id).classList.toggle('hidden', id !== name));
  async function runTool(mode) {
    const draft = find('#messageInput').value, messages = getChat()?.messages;
    let body;
    if (mode === 'translate') {
      const source = translateSource(draft, messages, ME());
      if (!source) return toolResult('Type a message first, or wait for one from your friend.');
      body = { mode, text: source.text, language: find('#botLanguage').value };
      find('#botSource').textContent = (source.draft ? 'Your message: ' : 'Their message: ') + source.text;
    } else if (mode === 'improve') {
      if (!draft.trim()) return toolResult('Type your message first, then tap Improve.');
      body = { mode, text: draft };
      find('#botSource').textContent = 'Your message: ' + draft.trim();
    } else {
      body = { mode, messages: recentTexts(messages, ME()) };
      if (!body.messages.length) return toolResult('There is nothing to summarise yet.');
      find('#botSource').textContent = 'The latest messages in this chat';
    }
    const mine = ++turn;
    toolResult('Working…', false, false);
    try {
      const answer = await request(body);
      if (mine === turn) toolResult(answer, mode !== 'summarize', true);
    } catch (error) {
      if (mine === turn) toolResult(problem(error), false, false);
    }
  }
  function toolResult(content, usable = false, copyable = false) {
    view('botResult');
    find('#botAnswer').textContent = content;
    find('#botUse').classList.toggle('hidden', !usable);
    find('#botCopy').classList.toggle('hidden', !copyable);
  }
  function openDrawer() {
    find('#composerMenu').classList.add('hidden');
    find('#emojiPanel').classList.add('hidden');
    find('#botSource').textContent = '';
    view('botMenu');
    find('#botDrawer').showModal();
  }

  const ACTIONS = {
    'chatbot-menu': openDrawer,
    'bot-open': openBot,
    'bot-mic': listen,
    'bot-close': () => find('#botDialog').close(),
    'bot-drawer-close': () => find('#botDrawer').close(),
    'bot-back': () => { turn++; find('#botSource').textContent = ''; view('botMenu'); },
    'bot-translate': () => runTool('translate'),
    'bot-improve': () => runTool('improve'),
    'bot-summarize': () => runTool('summarize'),
    'suggest-replies': () => find('#botDrawer').close(),
    'bot-use': () => { const input = find('#messageInput'); input.value = find('#botAnswer').textContent; find('#botDrawer').close(); autosize(); input.focus(); },
    'bot-copy': async () => { try { await navigator.clipboard.writeText(find('#botAnswer').textContent); find('#botCopy').textContent = 'Copied'; setTimeout(() => { find('#botCopy').textContent = 'Copy'; }, 1500); } catch {} }
  };
  document.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (ACTIONS[action]) ACTIONS[action]();
    // the call and voice note buttons need the microphone straight away
    if (['call', 'video-call', 'voice-postcard'].includes(action) || event.target.closest('[data-call-action="accept"]')) stopWake();
    if (event.target === find('#botDrawer')) find('#botDrawer').close();
  }, true);

  document.addEventListener('DOMContentLoaded', () => {
    find('#botForm').addEventListener('submit', event => {
      event.preventDefault();
      const input = find('#botInput');
      ask(input.value, false);
      input.value = '';
    });
    find('#botDialog').addEventListener('close', closed);
    find('#botDrawer').addEventListener('close', () => { turn++; });
    const toggle = find('#wakeToggle');
    if (!Recognition) return find('#wakeCard').classList.add('hidden');
    toggle.checked = setting();
    toggle.addEventListener('change', () => setWake(toggle.checked));
    setInterval(syncWake, 1500);
    document.addEventListener('visibilitychange', syncWake);
  });
})();
