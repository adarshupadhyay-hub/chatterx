/* ChatterX reply suggestions: nothing is sent to the AI until the button is tapped. */
function recentTexts(messages, me) {
  return (messages || [])
    .filter(m => (!m.messageKind || m.messageKind === 'text') && typeof m.text === 'string' && m.text.trim())
    .slice(-10)
    .map(m => ({ mine: m.senderId === me, text: m.text.trim() }));
}

if (typeof module !== 'undefined') module.exports = { recentTexts };

if (typeof document !== 'undefined') (() => {
  const box = document.querySelector('#suggestRow');
  const button = document.querySelector('[data-action="suggest-replies"]');
  let turn = 0; // bumps whenever old suggestions stop being valid

  function clear() {
    turn++;
    box.replaceChildren();
    box.classList.add('hidden');
    button.disabled = false;
  }

  async function suggest() {
    const messages = recentTexts(getChat()?.messages, ME());
    if (!messages.length) return toast('There is no text to reply to yet.');
    clear();
    document.querySelector('#composerMenu').classList.add('hidden');
    document.querySelector('#emojiPanel').classList.add('hidden');
    const mine = turn;
    button.disabled = true;
    box.textContent = 'Thinking…';
    box.classList.remove('hidden');
    try {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() };
      const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
      if (check) headers['X-Firebase-AppCheck'] = check;
      const reply = await fetch(window.CHATTERX_AI_URL || '/api/suggest', {
        method: 'POST',
        headers,
        body: JSON.stringify({ messages })
      });
      const data = await reply.json().catch(() => ({}));
      if (mine !== turn) return;
      if (!reply.ok || !data.suggestions?.length) throw new Error(data.error || 'Could not get suggestions.');
      box.replaceChildren(...data.suggestions.map(text => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'filter-chip';
        chip.textContent = text;
        chip.addEventListener('click', () => {
          const input = document.querySelector('#messageInput');
          input.value = text;
          clear();
          autosize();
          input.focus();
        });
        return chip;
      }));
      button.disabled = false;
    } catch (error) {
      if (mine !== turn) return;
      clear();
      toast(error instanceof TypeError ? 'Could not reach the suggestion service.' : error.message);
    }
  }

  button.addEventListener('click', suggest);
  document.querySelector('#messageForm').addEventListener('submit', clear);
  // Suggestions belong to one chat: drop them when the chat changes or closes.
  const show = showChat, hide = hideChat;
  showChat = id => { if (id !== selectedId) clear(); show(id); };
  hideChat = () => { clear(); hide(); };
})();
