// Live search for the price lookup page. The page works without this file:
// typing and pressing Enter still loads a full page of results.
//
// What this adds: results that update as you type, and a list of the closest
// matches under the search box. To keep it light on the server and steady on
// screen it waits for a short pause in typing, cancels a request that is no
// longer wanted, remembers recent answers, and only redraws when the answer
// is different from what is already showing.
(function () {
  var form = document.querySelector('[data-live-search]');
  var results = document.getElementById('results');
  var list = document.getElementById('suggest');
  if (!form || !results || !list || !window.fetch || !window.AbortController) return;
  var input = form.querySelector('input[name=q]');

  var PAUSE_MS = 200;        // wait this long after the last keystroke
  var REMEMBER_MS = 60000;   // reuse an answer for one minute, then ask again
  var MAX_SUGGESTIONS = 6;

  var remembered = new Map(); // search text, lower case -> { html, at }
  var timer = null;
  var inFlight = null;
  var wanted = input.value.trim().toLowerCase(); // the search the screen should show
  var shownHtml = null;
  var active = -1;           // highlighted suggestion, -1 for none
  var typing = false;        // suggestions only open while the user is typing

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'suggest');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('autocomplete', 'off');

  function closeSuggestions() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function highlight(index) {
    var options = list.children;
    for (var i = 0; i < options.length; i++) {
      options[i].classList.toggle('active', i === index);
      options[i].setAttribute('aria-selected', i === index ? 'true' : 'false');
    }
    active = index;
    if (index >= 0) input.setAttribute('aria-activedescendant', options[index].id);
    else input.removeAttribute('aria-activedescendant');
  }

  // The suggestions are read from the results already on the page, so they
  // cost no extra request. Text is set with textContent, never as HTML.
  function buildSuggestions() {
    list.textContent = '';
    active = -1;
    var rows = results.querySelectorAll('tr[data-part]');
    for (var i = 0; i < rows.length && i < MAX_SUGGESTIONS; i++) {
      var option = document.createElement('li');
      option.id = 'suggest-' + i;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.dataset.part = rows[i].dataset.part;
      var code = document.createElement('span');
      code.className = 'code';
      code.textContent = rows[i].dataset.part;
      var description = document.createElement('span');
      description.className = 'muted';
      description.textContent = rows[i].dataset.description;
      option.appendChild(code);
      option.appendChild(description);
      list.appendChild(option);
    }
    var open = typing && document.activeElement === input && list.children.length > 0;
    list.hidden = !open;
    input.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) input.removeAttribute('aria-activedescendant');
  }

  function show(q, html) {
    if (html !== shownHtml) {
      results.innerHTML = html; // HTML built and escaped by our own server
      shownHtml = html;
    }
    buildSuggestions();
    var address = q ? '/search?q=' + encodeURIComponent(q) : '/search';
    window.history.replaceState(null, '', address);
  }

  function search(q) {
    var key = q.toLowerCase();
    wanted = key;
    if (inFlight) inFlight.abort();
    inFlight = null;

    var known = remembered.get(key);
    if (known && Date.now() - known.at < REMEMBER_MS) {
      show(q, known.html);
      return;
    }

    var request = new AbortController();
    inFlight = request;
    fetch('/search/results?q=' + encodeURIComponent(q), {
      signal: request.signal,
      credentials: 'same-origin',
    })
      .then(function (response) {
        // Logged out, or something went wrong: fall back to a normal page load.
        if (response.redirected || !response.ok) {
          form.submit();
          return null;
        }
        return response.text();
      })
      .then(function (html) {
        if (html === null || wanted !== key) return; // an older answer arriving late
        if (remembered.size >= 50) remembered.clear();
        remembered.set(key, { html: html, at: Date.now() });
        show(q, html);
      })
      .catch(function (error) {
        if (error.name !== 'AbortError') form.submit();
      });
  }

  function searchNow() {
    clearTimeout(timer);
    search(input.value.trim());
  }

  function choose(option) {
    input.value = option.dataset.part;
    typing = false;
    closeSuggestions();
    searchNow();
  }

  input.addEventListener('input', function () {
    typing = true;
    clearTimeout(timer);
    var q = input.value.trim();
    if (q.toLowerCase() === wanted) {
      buildSuggestions();
      return;
    }
    timer = setTimeout(function () { search(q); }, PAUSE_MS);
  });

  input.addEventListener('keydown', function (event) {
    var count = list.children.length;
    if (event.key === 'Escape') {
      // Without this the browser clears the search box, and the results with it.
      event.preventDefault();
      closeSuggestions();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !list.hidden && count > 0) {
      event.preventDefault();
      var step = event.key === 'ArrowDown' ? 1 : -1;
      // Moving past either end returns to "nothing highlighted".
      var next = active + step;
      if (next < -1) next = count - 1;
      if (next >= count) next = -1;
      highlight(next);
    } else if (event.key === 'Enter' && !list.hidden && active >= 0) {
      event.preventDefault();
      choose(list.children[active]);
    }
  });

  // Enter with nothing highlighted, or the Search button: search straight away.
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    typing = false;
    closeSuggestions();
    searchNow();
  });

  // mousedown, not click, so the choice lands before the box loses focus.
  list.addEventListener('mousedown', function (event) {
    var option = event.target.closest('li');
    if (!option) return;
    event.preventDefault();
    choose(option);
  });

  input.addEventListener('blur', closeSuggestions);
})();
