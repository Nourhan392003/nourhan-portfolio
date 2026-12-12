/* ============================================================
 * admin-cv.js — the CV card in the dashboard.
 *
 * One job: let her replace the CV PDF without touching GitHub.
 * The PDF goes to Supabase storage (same public bucket as the
 * project images, admin-only writes), and its public URL is saved
 * in portfolio_content under section_key = 'cv'. The public pages
 * read that row and point every "Download CV" button at it.
 * ============================================================ */
(function () {
  'use strict';

  var BUCKET = 'project-images';
  var FOLDER = 'nourhan-portfolio/cv';
  var SECTION = 'cv';
  var MAX_BYTES = 5 * 1024 * 1024;
  var DEFAULT_HREF = 'assets/docs/Nourhan_Ashraf_CV.pdf';
  var currentUrl = null;

  function $(id) { return document.getElementById(id); }
  function sb() { return (window.NP && window.NP.sb) || null; }

  function setError(msg) {
    var box = $('cv-error');
    if (!box) return;
    if (!msg) { box.hidden = true; box.textContent = ''; return; }
    box.hidden = false;
    box.textContent = msg;
  }

  function setBusy(busy) {
    var btn = $('cv-upload-btn');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? 'Uploading…' : 'Upload CV';
  }

  function showCurrent(url, updatedAt) {
    var link = $('cv-current');
    var note = $('cv-updated');
    if (link) {
      link.href = url || DEFAULT_HREF;
      link.textContent = url ? url.split('/').pop() : 'assets/docs/Nourhan_Ashraf_CV.pdf';
    }
    if (note) {
      note.textContent = updatedAt
        ? 'Last replaced ' + new Date(updatedAt).toLocaleString()
        : 'Not replaced from here yet.';
    }
  }

  async function loadCurrent() {
    var client = sb();
    if (!client) return;
    try {
      var res = await client.from('portfolio_content')
        .select('content')
        .eq('section_key', SECTION)
        .maybeSingle();
      var content = (res && res.data && res.data.content) || {};
      currentUrl = content.url || null;
      showCurrent(content.url, content.updated_at);
    } catch (err) {
      showCurrent(null, null);
    }
  }

  async function upload() {
    var client = sb();
    var input = $('cv-file');
    if (!client || !input) return;
    var file = input.files && input.files[0];
    if (!file) { setError('Choose a PDF first.'); return; }
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      setError('That is not a PDF. Export the CV as PDF and try again.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('That PDF is ' + Math.round(file.size / 1024 / 1024) + ' MB. Keep it under 5 MB.');
      return;
    }

    setError(null);
    setBusy(true);
    var stamp = Date.now();
    var path = FOLDER + '/nourhan-ashraf-cv-' + stamp + '.pdf';

    try {
      var up = await client.storage.from(BUCKET).upload(path, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: 'application/pdf'
      });
      if (up && up.error) throw up.error;

      var pub = client.storage.from(BUCKET).getPublicUrl(path);
      var url = pub && pub.data && pub.data.publicUrl;
      if (!url) throw new Error('No public URL came back from storage.');

      var saved = await client.from('portfolio_content').upsert({
        section_key: SECTION,
        content: {
          url: url,
          filename: file.name,
          updated_at: new Date().toISOString(),
          is_visible: true
        }
      }, { onConflict: 'section_key' }).select('section_key');
      if (saved && saved.error) throw saved.error;

      /* The old PDF would otherwise sit in storage for ever: every replace
         writes a new timestamped object. Remove the one we just replaced,
         best effort — a failed cleanup must not fail the upload. */
      if (currentUrl && currentUrl !== url) {
        var marker = '/project-images/';
        var at = currentUrl.indexOf(marker);
        if (at !== -1) {
          var oldPath = currentUrl.slice(at + marker.length);
          try { await client.storage.from(BUCKET).remove([oldPath]); } catch (e) { /* keep going */ }
        }
      }
      currentUrl = url;
      showCurrent(url, new Date().toISOString());
      input.value = '';
      var name = $('cv-file-name');
      if (name) name.textContent = '';
      setError(null);
      var ok = $('cv-ok');
      if (ok) {
        ok.hidden = false;
        ok.textContent = 'Saved. Every Download CV button on the site now serves this file.';
        setTimeout(function () { ok.hidden = true; }, 8000);
      }
    } catch (err) {
      setError('Upload failed: ' + (err && err.message ? err.message : 'unknown error'));
    } finally {
      setBusy(false);
    }
  }

  function bind() {
    var btn = $('cv-upload-btn');
    var input = $('cv-file');
    if (!btn || !input || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', upload);
    input.addEventListener('change', function () {
      var name = $('cv-file-name');
      var file = input.files && input.files[0];
      if (name) name.textContent = file ? file.name : '';
      setError(null);
    });
    loadCurrent();
  }

  function start() {
    bind();
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      bind();
      if ((window.NP && window.NP.sb) || tries > 40) clearInterval(timer);
    }, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
