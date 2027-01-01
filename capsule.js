/* ChatterX Time Capsules: sealed memories shared with friends, opened together on a chosen date. */
(() => {
  let unsubscribe = null, owner = null, capsules = [], timer = null;
  let attachment = null, recorder = null, stream = null, chunks = [];
  let chosenDate = null;

  const millis = value => tsMs(value);
  const stopRecording = () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
  };
  function stop() {
    unsubscribe?.(); unsubscribe = null;
    clearTimeout(timer);
    capsules = []; owner = null;
    stopRecording();
  }
  function start() {
    if (!db || !currentUser) return;
    if (unsubscribe && owner === currentUser.uid) return render();
    stop();
    owner = currentUser.uid;
    $('#capsuleList').innerHTML = '<p class="capsule-empty">Finding your capsules…</p>';
    unsubscribe = db.collection('capsules').where('members', 'array-contains', owner).onSnapshot(snapshot => {
      capsules = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a, b) => millis(a.unlockAt) - millis(b.unlockAt));
      loadProfiles(capsules.flatMap(capsule => capsule.members || []));
      render();
    }, error => {
      console.error('Could not load capsules:', error);
      $('#capsuleList').innerHTML = '<p class="capsule-empty">Could not load capsules. Make sure the latest Firestore rules are published.</p>';
    });
  }

  const dateLabel = value => {
    const date = new Date(millis(value));
    return Number.isFinite(date.getTime()) && millis(value) ? date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Setting the date…';
  };
  function countdown(ms) {
    const days = Math.floor(ms / 86400000);
    if (days >= 2) return `${days} days`;
    const hours = Math.floor(ms / 3600000);
    if (hours >= 2) return `${hours} hours`;
    return `${Math.max(1, Math.ceil(ms / 60000))} min`;
  }

  function render() {
    const list = $('#capsuleList');
    if (!list || !currentUser) return;
    clearTimeout(timer);
    const now = Date.now();
    list.innerHTML = capsules.map(capsule => {
      const unlock = millis(capsule.unlockAt) || Infinity, open = unlock <= now;
      const created = millis(capsule.createdAt) || now - 3600000;
      const pct = open ? 100 : Math.min(100, Math.max(2, (now - created) / Math.max(1, unlock - created) * 100));
      const members = capsule.members || [];
      const faces = members.slice(0, 4).map(uid => avatar(nameOf(uid, 'Member'), photoOf(uid), 'xs')).join('');
      const more = members.length > 4 ? `<span class="faces-more">+${members.length - 4}</span>` : '';
      return `<article class="capsule-card ${open ? 'is-open' : ''}"><div class="capsule-card-top"><span class="capsule-pill" aria-hidden="true"><i></i><i></i></span><span class="capsule-badge ${open ? 'is-open' : ''}">${open ? 'Ready to open' : 'Sealed · ' + esc(countdown(unlock - now))}</span></div><h3>${esc(capsule.title)}</h3><p>${esc(capsule.description || 'A little something for the future.')}</p><div class="capsule-progress" aria-hidden="true"><i style="width:${pct}%"></i></div><div class="capsule-meta"><span>${icon('calendar')}${esc(dateLabel(capsule.unlockAt))}</span></div><div class="capsule-foot"><span class="faces">${faces}${more}</span><button type="button" class="${open ? 'button-primary' : 'button-secondary'}" data-capsule="${open ? 'open' : 'add'}" data-id="${esc(capsule.id)}">${open ? 'Open capsule' : 'Add a memory'}</button></div></article>`;
    }).join('') || `<div class="empty-note capsule-empty"><span class="empty-ic">${icon('capsule')}</span><strong>Nothing sealed away yet</strong><p>Create a capsule and invite friends to leave something for your future selves.</p></div>`;
    const upcoming = capsules.map(c => millis(c.unlockAt)).filter(t => t > now);
    if (upcoming.length) timer = setTimeout(render, Math.min(30000, Math.max(500, Math.min(...upcoming) - now + 200)));
  }

  /* ---- create ---- */
  const quickDates = [['Tomorrow', 1], ['1 week', 7], ['1 month', 30], ['6 months', 182], ['1 year', 365]];
  const toLocalInput = ms => { const d = new Date(ms - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  function createDialog() {
    chosenDate = Date.now() + 86400000;
    const friends = state.people.map(person => `<label class="person-row check"><input type="checkbox" value="${esc(person.id)}">${avatar(person.name, person.photoURL)}<span><strong>${esc(person.name || 'Friend')}</strong></span></label>`).join('');
    showDialog(`<h2 class="dialog-title">Create a time capsule</h2><p class="dialog-copy">Choose when it opens and who can add memories. The date and members can’t be changed later.</p><p class="dialog-copy">${state?.plus ? 'Your Plus plan allows unlimited capsules.' : `The free plan keeps up to ${CAPSULE_FREE_LIMIT} sealed capsules at a time. ChatterX Plus has no limit.`}</p><label class="field-label">Capsule name<input class="dialog-input" id="capsuleTitle" maxlength="60" placeholder="A letter to our future selves"></label><label class="field-label">A little context <span>(optional)</span><textarea class="dialog-input" id="capsuleDescription" maxlength="200" rows="2" placeholder="What are we celebrating?"></textarea></label><div class="field-label">Opens in</div><div class="chip-row" id="capsuleQuick">${quickDates.map(([label, days], i) => `<button type="button" class="filter-chip ${i === 0 ? 'selected' : ''}" data-capsule="quick" data-days="${days}">${label}</button>`).join('')}</div><input class="dialog-input" id="capsuleDate" type="datetime-local" value="${toLocalInput(chosenDate)}"><div class="field-label">Invite friends <span>(up to 19)</span></div><div class="dialog-list" id="capsuleFriends">${friends || '<p class="dialog-copy">No friends yet. You can still make a capsule for yourself.</p>'}</div><div class="dialog-actions"><button type="button" class="button-primary" data-capsule="create">Create capsule</button></div>`);
    $('#capsuleDate').addEventListener('input', () => $$('#capsuleQuick .filter-chip').forEach(chip => chip.classList.remove('selected')));
  }
  async function create() {
    const title = $('#capsuleTitle')?.value.trim(), description = $('#capsuleDescription')?.value.trim() || '';
    const date = new Date($('#capsuleDate')?.value);
    const friends = $$('#capsuleFriends input:checked').map(input => input.value);
    if (!title) return toast('Give your capsule a name.');
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now() + 60000) return toast('Choose a date at least a minute from now.');
    if (friends.length > 19) return toast('Choose up to 19 friends.');
    if (!state?.plus) {
      const sealed = capsules.filter(item => item.creatorId === currentUser.uid && millis(item.unlockAt) > Date.now()).length;
      if (sealed >= CAPSULE_FREE_LIMIT) {
        closeDialog();
        toast(`The free plan keeps up to ${CAPSULE_FREE_LIMIT} sealed capsules. Get ChatterX Plus for unlimited capsules.`);
        window.openPlusDialog?.();
        return;
      }
    }
    const button = $('[data-capsule="create"]');
    button.disabled = true;
    try {
      await db.collection('capsules').add({
        title, description, creatorId: currentUser.uid, creatorName: state.name,
        members: [currentUser.uid, ...friends], unlockAt: firebase.firestore.Timestamp.fromDate(date),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      if (typeof bumpStat === 'function') bumpStat('capsules');
      closeDialog();
      toast('Your capsule is sealed and waiting ✨');
    } catch (error) {
      console.error('Could not create capsule:', error);
      toast('Could not create the capsule. Check your connection and published Firestore rules.');
      button.disabled = false;
    }
  }

  /* ---- add a memory ---- */
  function addDialog(id) {
    const capsule = capsules.find(item => item.id === id);
    if (!capsule || millis(capsule.unlockAt) <= Date.now()) return toast('This capsule is ready to open.');
    attachment = null;
    showDialog(`<h2 class="dialog-title">Leave a memory</h2><p class="dialog-copy">For <strong>${esc(capsule.title)}</strong> · sealed until ${esc(dateLabel(capsule.unlockAt))}. Memories can’t be edited or removed once sealed.</p><textarea class="dialog-input" id="capsuleMemory" rows="4" maxlength="1000" placeholder="Write something for the future…"></textarea><p class="dialog-copy" id="capsuleAttachmentLabel">Add a photo or record a voice note (optional).</p><input type="file" id="capsuleFile" accept="image/*,audio/*" class="hidden"><div class="capsule-tools"><button type="button" class="button-secondary" data-capsule="attach">${icon('image')}Photo or audio</button><button type="button" class="button-secondary" data-capsule="record">${icon('mic')}Record voice</button></div><div class="dialog-actions"><button type="button" class="button-primary" data-capsule="seal" data-id="${esc(id)}">Seal memory</button></div>`);
    $('#capsuleFile').addEventListener('change', event => {
      attachment = event.target.files[0] || null;
      $('#capsuleAttachmentLabel').textContent = attachment ? `Selected: ${attachment.name}` : 'Add a photo or record a voice note (optional).';
    });
  }
  async function record(button) {
    if (recorder && recorder.state === 'recording') { recorder.stop(); button.innerHTML = `${icon('mic')}Record voice`; return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Voice recording isn’t supported here. You can upload an audio file instead.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = window.capsuleRecorder = new MediaRecorder(stream); // Chatterbot stays off the mic meanwhile
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stream?.getTracks().forEach(track => track.stop());
        stream = null;
        if (!chunks.length) return;
        attachment = new File(chunks, 'voice-note.webm', { type: recorder.mimeType || 'audio/webm' });
        if ($('#capsuleAttachmentLabel')) $('#capsuleAttachmentLabel').textContent = 'Voice note recorded and ready to seal.';
      };
      recorder.start();
      button.innerHTML = `${icon('x')}Stop recording`;
      toast('Recording… tap stop when you’re done.');
    } catch (error) {
      console.error(error);
      toast('Could not access your microphone. Check browser permissions.');
    }
  }
  async function seal(id, button) {
    if (recorder?.state === 'recording') return toast('Stop your recording before sealing.');
    const text = $('#capsuleMemory')?.value.trim() || '';
    if (!text && !attachment) return toast('Write a note or add a photo or voice note.');
    button.disabled = true;
    try {
      let mediaUrl = '', mediaType = '';
      if (attachment) {
        if (!attachment.type.startsWith('image/') && !attachment.type.startsWith('audio/')) throw new Error('Choose a photo or an audio file.');
        const uploaded = await uploadWithToast(attachment, 'Uploading memory');
        mediaUrl = uploaded.url; mediaType = uploaded.type;
      }
      await db.collection('capsules').doc(id).collection('entries').add({
        authorId: currentUser.uid, name: state.name, text, mediaUrl, mediaType,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      attachment = null;
      closeDialog();
      toast('Your memory is sealed ✨');
    } catch (error) {
      console.error('Could not save memory:', error);
      toast(error.message?.includes('permission') ? 'Could not seal the memory. The capsule may have opened, or the rules need publishing.' : (error.message || 'Could not seal your memory.'));
      button.disabled = false;
    }
  }

  /* ---- open ---- */
  async function open(id) {
    const capsule = capsules.find(item => item.id === id);
    if (!capsule || millis(capsule.unlockAt) > Date.now()) return toast('This capsule is still sealed.');
    showDialog(`<div class="unseal"><span class="capsule-pill big" aria-hidden="true"><i></i><i></i></span></div><h2 class="dialog-title">${esc(capsule.title)}</h2><p class="dialog-copy">Opened ${esc(dateLabel(capsule.unlockAt))} · memories from your circle</p><div id="capsuleMemories" class="capsule-memories">Opening your capsule…</div>`);
    try {
      const snapshot = await db.collection('capsules').doc(id).collection('entries').orderBy('createdAt').get();
      const container = $('#capsuleMemories');
      if (!container) return;
      container.innerHTML = snapshot.docs.map((doc, index) => {
        const entry = doc.data();
        const media = entry.mediaUrl ? renderMedia(entry.mediaUrl, entry.mediaType === 'audio' ? 'audio' : 'image') : '';
        return `<article class="capsule-memory" style="animation-delay:${Math.min(index, 8) * 120}ms"><div class="capsule-memory-author">${avatar(entry.name || 'Member', photoOf(entry.authorId), 'xs')}<strong>${esc(entry.name || 'Member')}</strong></div>${entry.text ? `<p>${esc(entry.text)}</p>` : ''}${media}</article>`;
      }).join('') || '<p class="dialog-copy">This capsule was opened without any memories inside.</p>';
    } catch (error) {
      console.error('Could not open capsule:', error);
      if ($('#capsuleMemories')) $('#capsuleMemories').textContent = 'Could not open yet. Check the reveal time and published Firestore rules.';
    }
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-capsule]');
    if (!button) return;
    const action = button.dataset.capsule;
    if (action === 'new') createDialog();
    if (action === 'create') create();
    if (action === 'quick') {
      $$('#capsuleQuick .filter-chip').forEach(chip => chip.classList.toggle('selected', chip === button));
      $('#capsuleDate').value = toLocalInput(Date.now() + Number(button.dataset.days) * 86400000);
    }
    if (action === 'add') addDialog(button.dataset.id);
    if (action === 'attach') $('#capsuleFile')?.click();
    if (action === 'record') record(button);
    if (action === 'seal') seal(button.dataset.id, button);
    if (action === 'open') open(button.dataset.id);
  });
  $('#appDialog')?.addEventListener('close', stopRecording);
  window.Capsules = { start, stop, render };
})();
