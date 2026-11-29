(function () {
  'use strict';

  const rawPath = window.location.pathname;
  const pagePath = rawPath.toLowerCase();
  const pageKey = 'studyTimer:' + pagePath;
  const sessionsKey = pagePath.endsWith('/software_engineering_guide.html')
    ? 'sweStudySessions'
    : pageKey + ':sessions';
  const activeKey = pageKey + ':active';
  const fileName = decodeURIComponent(rawPath.split('/').pop() || document.title);
  const root = document.createElement('div');
  root.id = 'study-timer-root';
  root.innerHTML = `
    <button id="study-timer-launcher" type="button" aria-expanded="false" aria-controls="study-timer-panel">
      <span>Study timer</span><span id="study-timer-launcher-clock">00:00:00</span>
    </button>
    <section id="study-timer-panel" aria-label="Focused study timer" hidden>
      <div class="study-timer-header">
        <div><h2>Focused study timer</h2><p class="study-timer-file"></p></div>
        <button id="study-timer-close" type="button" aria-label="Close timer">×</button>
      </div>
      <div class="study-timer-content">
        <div class="study-timer-fields">
          <label for="study-timer-subject">Subject
            <input id="study-timer-subject" type="text" maxlength="80" autocomplete="off">
          </label>
          <label for="study-timer-mode">Timer mode
            <select id="study-timer-mode">
              <option value="stopwatch">Stopwatch</option>
              <option value="countdown">Countdown</option>
            </select>
          </label>
          <label id="study-timer-countdown-field" for="study-timer-minutes" hidden>Countdown (minutes)
            <input id="study-timer-minutes" type="number" min="1" max="1440" step="1" value="25" inputmode="numeric">
          </label>
        </div>
        <div id="study-timer-clock" class="study-timer-clock" role="timer" aria-live="off">00:00:00</div>
        <div class="study-timer-controls">
          <button id="study-timer-toggle" type="button">Start</button>
          <button id="study-timer-finish" type="button" disabled>Finish &amp; Save</button>
        </div>
        <p id="study-timer-status" class="study-timer-status" role="status" aria-live="polite">Ready when you are.</p>
        <div class="study-timer-history">
          <h3>Time by subject on this page</h3>
          <div id="study-timer-totals"></div>
          <ol id="study-timer-sessions"></ol>
          <button class="study-timer-clear" id="study-timer-clear" type="button">Clear this page's history</button>
        </div>
      </div>
    </section>`;
  document.body.appendChild(root);

  const launcher = document.getElementById('study-timer-launcher');
  const launcherClock = document.getElementById('study-timer-launcher-clock');
  const panel = document.getElementById('study-timer-panel');
  const closeButton = document.getElementById('study-timer-close');
  const subjectInput = document.getElementById('study-timer-subject');
  const modeInput = document.getElementById('study-timer-mode');
  const countdownField = document.getElementById('study-timer-countdown-field');
  const minutesInput = document.getElementById('study-timer-minutes');
  const clock = document.getElementById('study-timer-clock');
  const toggleButton = document.getElementById('study-timer-toggle');
  const finishButton = document.getElementById('study-timer-finish');
  const status = document.getElementById('study-timer-status');
  const totalsElement = document.getElementById('study-timer-totals');
  const sessionsElement = document.getElementById('study-timer-sessions');
  document.querySelector('.study-timer-file').textContent = 'File: ' + fileName;
  subjectInput.value = document.title;

  let sessions = [];
  let run = null;
  let interval = null;

  function setStatus(message) {
    status.textContent = message;
  }

  function formatTime(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return [hours, minutes, remainder].map(value => String(value).padStart(2, '0')).join(':');
  }

  function validSession(item) {
    return item && typeof item.subject === 'string' &&
      Number.isFinite(item.durationSeconds) && item.durationSeconds > 0 &&
      Number.isFinite(item.endedAt) &&
      (item.mode === 'stopwatch' || item.mode === 'countdown');
  }

  function loadSessions() {
    try {
      const saved = localStorage.getItem(sessionsKey);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new TypeError('Saved study history is not a list.');
      return parsed.filter(validSession);
    } catch (error) {
      setStatus('Could not load this page’s study history: ' + error.message);
      console.error('Could not load study timer history.', error);
      return [];
    }
  }

  function persistSessions(nextSessions) {
    try {
      localStorage.setItem(sessionsKey, JSON.stringify(nextSessions));
      return true;
    } catch (error) {
      setStatus('Could not save study history: ' + error.message);
      console.error('Could not save study timer history.', error);
      return false;
    }
  }

  function persistRun() {
    try {
      if (run) {
        localStorage.setItem(activeKey, JSON.stringify({
          subject: run.subject,
          mode: run.mode,
          elapsedMs: run.elapsedMs,
          startedAt: run.startedAt,
          running: run.running,
          targetMs: Number.isFinite(run.targetMs) ? run.targetMs : null
        }));
      } else {
        localStorage.removeItem(activeKey);
      }
      return true;
    } catch (error) {
      setStatus('Could not save timer state: ' + error.message);
      console.error('Could not save active study timer.', error);
      return false;
    }
  }

  function loadRun() {
    try {
      const saved = localStorage.getItem(activeKey);
      if (!saved) return null;
      const item = JSON.parse(saved);
      if (!item || typeof item.subject !== 'string' || !item.subject.trim() ||
          (item.mode !== 'stopwatch' && item.mode !== 'countdown') ||
          !Number.isFinite(item.elapsedMs) || item.elapsedMs < 0 ||
          !Number.isFinite(item.startedAt) ||
          (item.mode === 'countdown' && (!Number.isFinite(item.targetMs) || item.targetMs < 1000))) {
        throw new TypeError('Saved timer state is invalid.');
      }
      return {
        subject: item.subject,
        mode: item.mode,
        elapsedMs: item.elapsedMs,
        startedAt: item.startedAt,
        running: Boolean(item.running),
        targetMs: item.mode === 'countdown' ? item.targetMs : Infinity
      };
    } catch (error) {
      setStatus('Could not restore the timer: ' + error.message);
      console.error('Could not restore active study timer.', error);
      return null;
    }
  }

  function elapsedMs() {
    if (!run) return 0;
    return run.elapsedMs + (run.running ? Date.now() - run.startedAt : 0);
  }

  function renderHistory() {
    const totals = new Map();
    sessions.forEach(session => {
      totals.set(session.subject, (totals.get(session.subject) || 0) + session.durationSeconds);
    });
    totalsElement.textContent = '';
    [...totals.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([name, seconds]) => {
      const badge = document.createElement('span');
      badge.className = 'study-timer-total';
      badge.textContent = name + ': ' + formatTime(seconds);
      totalsElement.appendChild(badge);
    });

    sessionsElement.textContent = '';
    sessions.slice().sort((a, b) => b.endedAt - a.endedAt).slice(0, 8).forEach(session => {
      const item = document.createElement('li');
      item.textContent = session.subject + ' — ' + formatTime(session.durationSeconds) +
        ' (' + new Date(session.endedAt).toLocaleString() + ')';
      sessionsElement.appendChild(item);
    });
    if (!sessions.length) {
      const item = document.createElement('li');
      item.textContent = 'No sessions recorded yet.';
      sessionsElement.appendChild(item);
    }
  }

  function updateControls() {
    const active = Boolean(run);
    subjectInput.disabled = active;
    modeInput.disabled = active;
    minutesInput.disabled = active;
    toggleButton.textContent = active && run.running ? 'Pause' : active ? 'Resume' : 'Start';
    finishButton.disabled = !active;
  }

  function renderClock() {
    if (!run) {
      clock.textContent = '00:00:00';
      launcherClock.textContent = '00:00:00';
      return;
    }
    const elapsed = elapsedMs();
    if (run.mode === 'countdown') {
      const remaining = run.targetMs - elapsed;
      if (remaining <= 0) {
        finishSession(true);
        return;
      }
      clock.textContent = formatTime(Math.ceil(remaining / 1000));
    } else {
      clock.textContent = formatTime(Math.floor(elapsed / 1000));
    }
    launcherClock.textContent = clock.textContent;
  }

  function finishSession(completed) {
    if (!run) return;
    const currentRun = run;
    const durationMs = Math.min(elapsedMs(), currentRun.targetMs);
    const durationSeconds = Math.floor(durationMs / 1000);
    if (durationSeconds < 1) {
      setStatus('Study for at least one second before saving a session.');
      return;
    }
    const updatedSessions = sessions.concat({
      subject: currentRun.subject,
      durationSeconds: durationSeconds,
      endedAt: Date.now(),
      mode: currentRun.mode
    });
    if (!persistSessions(updatedSessions)) {
      if (currentRun.running) {
        currentRun.elapsedMs = elapsedMs();
        currentRun.startedAt = Date.now();
        currentRun.running = false;
        clearInterval(interval);
        interval = null;
        persistRun();
        updateControls();
      }
      return;
    }

    clearInterval(interval);
    interval = null;
    run = null;
    const activeStateCleared = persistRun();
    const activeStateError = status.textContent;
    updateControls();
    renderClock();
    sessions = updatedSessions;
    renderHistory();
    const savedMessage = completed ? 'Countdown complete — session saved.' : 'Session saved for ' + currentRun.subject + '.';
    setStatus(activeStateCleared ? savedMessage : savedMessage + ' ' + activeStateError);
  }

  function pauseRun(message) {
    if (!run || !run.running) return;
    run.elapsedMs = elapsedMs();
    run.startedAt = Date.now();
    run.running = false;
    clearInterval(interval);
    interval = null;
    const stateSaved = persistRun();
    updateControls();
    renderClock();
    if (message && stateSaved) setStatus(message);
  }

  function toggleTimer() {
    if (run && run.running) {
      pauseRun('Timer paused. Resume when you are ready.');
      return;
    }

    if (!run) {
      const subject = subjectInput.value.trim();
      if (!subject) {
        setStatus('Enter a subject before starting.');
        subjectInput.focus();
        return;
      }
      const mode = modeInput.value;
      const minutes = Number(minutesInput.value);
      if (mode === 'countdown' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) {
        setStatus('Set the countdown to a whole number from 1 to 1440 minutes.');
        minutesInput.focus();
        return;
      }
      run = {
        subject: subject,
        mode: mode,
        elapsedMs: 0,
        startedAt: Date.now(),
        running: true,
        targetMs: mode === 'countdown' ? minutes * 60 * 1000 : Infinity
      };
      setStatus('Focusing on ' + subject + '.');
    } else {
      run.startedAt = Date.now();
      run.running = true;
      setStatus('Timer resumed for ' + run.subject + '.');
    }
    persistRun();
    updateControls();
    renderClock();
    interval = setInterval(renderClock, 250);
  }

  launcher.addEventListener('click', () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    launcher.setAttribute('aria-expanded', String(opening));
    if (opening) subjectInput.focus();
  });
  closeButton.addEventListener('click', () => {
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.focus();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      panel.hidden = true;
      launcher.setAttribute('aria-expanded', 'false');
      launcher.focus();
    }
  });
  modeInput.addEventListener('change', () => {
    countdownField.hidden = modeInput.value !== 'countdown';
  });
  toggleButton.addEventListener('click', toggleTimer);
  finishButton.addEventListener('click', () => finishSession(false));
  document.getElementById('study-timer-clear').addEventListener('click', () => {
    if (!sessions.length || !window.confirm('Clear saved study time for this page?')) return;
    if (persistSessions([])) {
      sessions = [];
      renderHistory();
      setStatus('This page’s study history was cleared.');
    }
  });
  window.addEventListener('pagehide', () => pauseRun('Timer paused when you left this page.'));

  sessions = loadSessions();
  run = loadRun();
  renderHistory();
  updateControls();
  renderClock();
  if (run && run.running) {
    setStatus('Timer continued for ' + run.subject + '.');
    interval = setInterval(renderClock, 250);
  } else if (run) {
    setStatus('Paused session ready to resume.');
  }
})();
