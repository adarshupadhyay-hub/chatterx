// Time Capsules keep their contents in a separate collection, readable only after the reveal.
(() => {
  let unsubscribe = null;
  let owner = null;
  let capsules = [];
  let timer = null;
  let attachment = null;
  let recorder = null;
  let stream = null;
  let chunks = [];

  const stopRecording = () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
  };

  function stop() {
    if (unsubscribe) unsubscribe();
    unsubscribe = null;
    clearTimeout(timer);
    capsules = [];
    owner = null;
    stopRecording();
  }

  const timestampMillis = value => value?.toMillis?.() ?? (value instanceof Date ? value.getTime() : Number(value) || 0);

  function start() {
    if (!currentUser) return;
    if (currentUser.isPreview) {
      if (owner !== currentUser.uid) stop();
      owner = currentUser.uid;
      capsules = Array.isArray(state?.capsules) ? state.capsules : [];
      render();
      return;
    }
    if (!db) return;
    if (unsubscribe && owner === currentUser.uid) {
      render();
      return;
    }
    stop();
    owner = currentUser.uid;
    $('#capsuleList').innerHTML = '<p class="capsule-empty">Finding your capsules…</p>';
    unsubscribe = db.collection('capsules').where('members', 'array-contains', owner).onSnapshot(snapshot => {
      capsules = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })).sort((a, b) => (a.unlockAt?.toMillis() || 0) - (b.unlockAt?.toMillis() || 0));
      render();
    }, error => {
      console.error('Could not load capsules:', error);
      $('#capsuleList').innerHTML = '<p class="capsule-empty">Could not load capsules. Please check that the latest Firestore rules are published.</p>';
    });
  }

  function dateLabel(timestamp) {
    const date = timestamp?.toDate?.() || new Date(timestampMillis(timestamp));
    return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }) : 'Setting the date…';
  }

  function render() {
    const list = $('#capsuleList');
    if (!list) return;
    clearTimeout(timer);
    const now = Date.now();
    list.innerHTML = capsules.map(capsule => {
      const reveal = timestampMillis(capsule.unlockAt) || Infinity;
      const open = reveal <= now;
      const remaining = reveal - now;
      const days = Math.ceil(remaining / 86400000);
      const countdown = days > 1 ? `${days} days to go` : remaining > 3600000 ? `${Math.ceil(remaining / 3600000)} hours to go` : `${Math.max(1, Math.ceil(remaining / 60000))} minutes to go`;
      return `<article class="capsule-card"><div class="capsule-card-top"><span class="capsule-card-icon" aria-hidden="true">✧</span><span class="capsule-badge ${open ? 'is-open' : ''}">${open ? 'READY TO OPEN' : 'SEALED · ' + esc(countdown.toUpperCase())}</span></div><h3>${esc(capsule.title)}</h3><p>${esc(capsule.description || 'A little something for the future.')}</p><div class="capsule-meta"><span>◷ &nbsp;${esc(dateLabel(capsule.unlockAt))}</span><span>◎ &nbsp;${capsule.members.length} ${capsule.members.length === 1 ? 'member' : 'members'}</span></div><button type="button" class="${open ? 'button-primary' : 'button-secondary'} capsule-card-button" data-capsule="${open ? 'open' : 'add'}" data-id="${esc(capsule.id)}">${open ? 'Open capsule ↗' : 'Add a memory ＋'}</button></article>`;
    }).join('') || '<div class="capsule-empty"><span>✧</span><strong>Nothing sealed away yet.</strong><p>Create a capsule and invite friends to leave something for your future selves.</p></div>';
    const next = Math.min(...capsules.map(c => c.unlockAt?.toMillis?.() || Infinity).filter(time => time > now));
    if (Number.isFinite(next)) timer = setTimeout(render, Math.min(60000, Math.max(100, next - now + 100)));
  }
  async function createDialog() {
    if (!currentUser) return;
    showDialog('<h2 class="dialog-title">Create a time capsule ✧</h2><p class="dialog-copy">Choose when your memories can be opened and who can add to them. The date and members can’t be changed after creating it.</p><label class="capsule-label">Capsule name<input class="dialog-input" id="capsuleTitle" maxlength="60" placeholder="A letter to our future selves"></label><label class="capsule-label">A little context <span>(optional)</span><textarea class="dialog-input" id="capsuleDescription" maxlength="200" rows="2" placeholder="What are we celebrating?"></textarea></label><label class="capsule-label">Open on<input class="dialog-input" id="capsuleDate" type="datetime-local"></label><div class="capsule-label">Invite friends <span>(up to 19)</span></div><div id="capsuleFriends" class="capsule-friends">Loading your friends…</div><div class="dialog-actions"><button type="button" class="button-primary" data-capsule="create">Create capsule ↗</button></div>');
    const date = $('#capsuleDate');
    const tomorrow = new Date(Date.now() + 86400000);
    const local = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000);
    date.value = local.toISOString().slice(0, 16);
    if (currentUser.isPreview) {
      $('#capsuleFriends').innerHTML = '<span>Preview capsules stay in your personal space.</span>';
      return;
    }
    try {
      const uid = currentUser.uid;
      const snapshot = await db.collection('users').doc(uid).collection('friends').get();
      const profiles = await Promise.all(snapshot.docs.map(async doc => {
        try {
          const profile = await db.collection('users').doc(doc.id).get();
          return {
            id: doc.id,
            name: profile.data()?.name || 'Friend'
          };
        } catch {
          return {
            id: doc.id,
            name: 'Friend'
          };
        }
      }));
      if (!$('#capsuleFriends') || currentUser?.uid !== uid) return;
      $('#capsuleFriends').innerHTML = profiles.map(friend => `<label class="capsule-friend"><input type="checkbox" value="${esc(friend.id)}"><span>${esc(friend.name)}</span></label>`).join('') || '<span>No friends yet. You can create a capsule for yourself, too.</span>';
    } catch (error) {
      console.error(error);
      if ($('#capsuleFriends')) $('#capsuleFriends').textContent = 'Could not load friends. Try again later.';
    }
  }
  async function create() {
    const title = $('#capsuleTitle')?.value.trim();
    const description = $('#capsuleDescription')?.value.trim() || '';
    const date = new Date($('#capsuleDate')?.value);
    const friends = $$('#capsuleFriends input:checked').map(input => input.value);
    if (!title) return toast('Give your capsule a name.');
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now() + 60000) return toast('Choose a date at least a minute from now.');
    if (friends.length > 19) return toast('Choose up to 19 friends.');
    const button = $('[data-capsule="create"]');
    button.disabled = true;
    if (currentUser.isPreview) {
      state.capsules = Array.isArray(state.capsules) ? state.capsules : [];
      state.capsules.push({
        id: `preview-capsule-${Date.now()}`,
        title: title.slice(0, 60),
        description: description.slice(0, 200),
        creatorId: currentUser.uid,
        creatorName: state.name,
        members: [currentUser.uid],
        unlockAt: date.getTime(),
        entries: []
      });
      save();
      start();
      $('#appDialog').close();
      toast('Your preview capsule is ready ✨');
      return;
    }
    try {
      await db.collection('capsules').add({
        title,
        description,
        creatorId: currentUser.uid,
        creatorName: state.name,
        members: [currentUser.uid, ...friends],
        unlockAt: firebase.firestore.Timestamp.fromDate(date),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      $('#appDialog').close();
      toast('Your capsule is ready for memories ✨');
    } catch (error) {
      console.error('Could not create capsule:', error);
      toast('Could not create the capsule. Check your connection and published Firestore rules.');
      button.disabled = false;
    }
  }

  function addDialog(id) {
    const capsule = capsules.find(item => item.id === id);
    if (!capsule || timestampMillis(capsule.unlockAt) <= Date.now()) return toast('This capsule is ready to open.');
    attachment = null;
    showDialog(`<h2 class="dialog-title">Leave a memory ✧</h2><p class="dialog-copy">For ${esc(capsule.title)} · sealed until ${esc(dateLabel(capsule.unlockAt))}. Once added, memories can’t be edited or removed.</p><textarea class="dialog-input" id="capsuleMemory" rows="4" maxlength="1000" placeholder="Write something for the future…"></textarea><p class="dialog-copy" id="capsuleAttachmentLabel">Add a photo or record a voice note (optional).</p><input type="file" id="capsuleFile" accept="image/*,audio/*" class="hidden"><div class="capsule-tools"><button type="button" class="button-secondary" data-capsule="attach">＋ Photo or audio</button><button type="button" class="button-secondary" data-capsule="record">● Record voice</button></div><div class="dialog-actions"><button type="button" class="button-primary" data-capsule="save" data-id="${esc(id)}">Seal memory ↗</button></div>`);
    $('#capsuleFile').addEventListener('change', event => {
      attachment = event.target.files[0] || null;
      $('#capsuleAttachmentLabel').textContent = attachment ? `Selected: ${attachment.name}` : 'Add a photo or record a voice note (optional).';
    });
  }
  async function record(button) {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      button.textContent = '● Record voice';
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Voice recording isn’t supported in this browser. You can upload an audio file instead.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (stream) stream.getTracks().forEach(track => track.stop());
        stream = null;
        if (!chunks.length) return;
        attachment = new File(chunks, 'voice-note.webm', {
          type: recorder.mimeType || 'audio/webm'
        });
        if ($('#capsuleAttachmentLabel')) $('#capsuleAttachmentLabel').textContent = 'Voice note recorded and ready to seal.';
      };
      recorder.start();
      button.textContent = '■ Stop recording';
      toast('Recording… tap stop when you’re done.');
    } catch (error) {
      console.error(error);
      toast('Could not access your microphone. Check browser permissions.');
    }
  }
  async function upload(file) {
    if (file.type.startsWith('image/')) return uploadToCloudinary(file);
    if (!file.type.startsWith('audio/')) throw new Error('Choose a photo or audio file.');
    if (file.size > 15 * 1024 * 1024) throw new Error('Audio must be 15 MB or smaller.');
    const config = window.CHATTERX_MEDIA_CONFIG || {};
    if (!config.cloudName || !config.uploadPreset) throw new Error('Media upload is not configured.');
    const body = new FormData();
    body.append('file', file);
    body.append('upload_preset', config.uploadPreset);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/video/upload`, {
      method: 'POST',
      body
    });
    const result = await response.json();
    if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Audio upload failed.');
    return {
      url: result.secure_url,
      type: 'audio'
    };
  }
  async function save(id, button) {
    if (recorder?.state === 'recording') return toast('Stop your recording before sealing your memory.');
    const text = $('#capsuleMemory')?.value.trim() || '';
    if (!text && !attachment) return toast('Write a note or add a photo or voice note.');
    button.disabled = true;
    if (currentUser.isPreview) {
      const capsule = capsules.find(item => item.id === id);
      if (!capsule) return toast('That capsule could not be found.');
      if (attachment) {
        button.disabled = false;
        return toast('Media uploads need a signed-in account. Add a written memory in preview.');
      }
      capsule.entries = [...(capsule.entries || []), { name: state.name, text, createdAt: Date.now() }];
      state.capsules = capsules;
      save();
      attachment = null;
      $('#appDialog').close();
      toast('Your memory is sealed ✨');
      return;
    }
    try {
      let mediaUrl = '',
        mediaType = '';
      if (attachment) {
        toast('Uploading your memory…');
        const uploaded = await upload(attachment);
        mediaUrl = uploaded.url;
        mediaType = uploaded.type;
      }
      await db.collection('capsules').doc(id).collection('entries').add({
        authorId: currentUser.uid,
        name: state.name,
        text,
        mediaUrl,
        mediaType,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      attachment = null;
      $('#appDialog').close();
      toast('Your memory is sealed ✨');
    } catch (error) {
      console.error('Could not save memory:', error);
      toast(error.message?.includes('permission') ? 'Could not seal the memory. The capsule may have opened or the rules need publishing.' : (error.message || 'Could not seal your memory.'));
      button.disabled = false;
    }
  }
  async function open(id) {
    const capsule = capsules.find(item => item.id === id);
    if (!capsule || timestampMillis(capsule.unlockAt) > Date.now()) return toast('This capsule is still sealed.');
    showDialog(`<h2 class="dialog-title">${esc(capsule.title)} ✧</h2><p class="dialog-copy">Opened ${esc(dateLabel(capsule.unlockAt))} · memories from your circle</p><div id="capsuleMemories" class="capsule-memories">Opening your capsule…</div>`);
    if (currentUser.isPreview) {
      $('#capsuleMemories').innerHTML = (capsule.entries || []).map(entry => `<article class="capsule-memory"><div class="capsule-memory-author"><span>${esc(initials(entry.name || 'Member'))}</span><strong>${esc(entry.name || 'Member')}</strong></div>${entry.text ? `<p>${esc(entry.text)}</p>` : ''}</article>`).join('') || '<p class="dialog-copy">This capsule was opened without any memories inside.</p>';
      return;
    }
    try {
      const snapshot = await db.collection('capsules').doc(id).collection('entries').orderBy('createdAt').get();
      const container = $('#capsuleMemories');
      if (!container) return;
      container.innerHTML = snapshot.docs.map(doc => {
        const entry = doc.data();
        const media = entry.mediaType === 'audio' && entry.mediaUrl ? `<audio controls preload="metadata" src="${esc(entry.mediaUrl)}"></audio>` : entry.mediaType === 'image' && entry.mediaUrl ? renderMedia(entry.mediaUrl, 'image') : '';
        return `<article class="capsule-memory"><div class="capsule-memory-author"><span>${esc(initials(entry.name || 'Member'))}</span><strong>${esc(entry.name || 'Member')}</strong></div>${entry.text ? `<p>${esc(entry.text)}</p>` : ''}${media}</article>`;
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
    if (action === 'add') addDialog(button.dataset.id);
    if (action === 'attach') $('#capsuleFile')?.click();
    if (action === 'record') record(button);
    if (action === 'save') save(button.dataset.id, button);
    if (action === 'open') open(button.dataset.id);
  });
  $('#appDialog').addEventListener('close', stopRecording);
  window.Capsules = {
    start,
    stop
  };
})();
