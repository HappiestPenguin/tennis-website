/**
 * Texteditor der Redaktion – „wie in Word“.
 *
 * Gespeichert wird weiterhin Markdown (einfache Textdateien, siehe lib/markdown.mjs).
 * Wer schreibt, sieht davon aber nichts: Fett ist fett, Überschriften sind groß, Listen sind Listen.
 *
 * Aufbau: Der Text wird in Abschnitte zerlegt.
 *   • Normale Abschnitte (Absatz, Überschrift, Aufzählung) sind direkt bearbeitbar.
 *   • Besondere Bausteine (Bilder, Tabellen, Hinweisboxen, PDF-Dokumente, Sonderformate) erscheinen als
 *     Karte mit Vorschau und „Bearbeiten“-Knopf – sie öffnen ein passendes kleines Formular.
 *
 * Verlustfrei: Unveränderte Abschnitte werden beim Speichern Zeichen für Zeichen so zurückgeschrieben,
 * wie sie waren. Nur was man tatsächlich ändert, wird neu in Markdown übersetzt.
 *
 * „Quelltext“ (für Fortgeschrittene) zeigt das Markdown direkt – als Rückfallebene.
 *
 * Schnittstelle: window.RedaktionTexteditor.erstelle(box, optionen) → { wert(), setze(md) }
 *   optionen: md, renderMarkdown, basis, beiAenderung(md), waehleDatei(accept, fertig, mehrere), toast(text, fehler)
 */
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // Gleiche Muster wie lib/markdown.mjs
  const IMG = String.raw`!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)`;
  const BILD_MIT_LINK = new RegExp(String.raw`(?:\[)?${IMG}(?:\]\(\s*<?([^)\s>]+)>?\s*\))?`, 'g');
  const istDokument = (url = '') => /\.(pdf|docx?|xlsx?|pptx?)(\?|#|$)/i.test(url);
  const RAW_HTML = /^\s*<(div|section|figure|table|iframe|details|aside|p|ul|ol|h\d)\b/i;
  const UL = /^\s*[-*+]\s+/;
  const OL = /^\s*\d+[.)]\s+/;
  const HINWEIS_ARTEN = { WICHTIG: 'Wichtig', HINWEIS: 'Hinweis', TIPP: 'Tipp', ACHTUNG: 'Achtung' };

  // -------------------------------------------------------------------------
  // Markdown in Abschnitte zerlegen (gleiche Regeln wie lib/markdown.mjs)
  // -------------------------------------------------------------------------
  function zerlege(src) {
    const zeilen = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const leer = (l) => /^\s*$/.test(l);
    const startetBlock = (l) =>
      /^#{1,6}\s/.test(l) || /^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l) || UL.test(l) || OL.test(l) || /^\s*>/.test(l) || /^\s*\|.*\|\s*$/.test(l) || RAW_HTML.test(l);
    const out = [];
    let i = 0;
    while (i < zeilen.length) {
      const z = zeilen[i];
      if (leer(z)) {
        i++;
        continue;
      }
      if (RAW_HTML.test(z)) {
        const buf = [];
        while (i < zeilen.length && !leer(zeilen[i])) buf.push(zeilen[i++]);
        out.push({ typ: 'html', md: buf.join('\n') });
        continue;
      }
      if (/^#{1,6}\s/.test(z)) {
        out.push({ typ: 'h', md: z });
        i++;
        continue;
      }
      if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(z)) {
        out.push({ typ: 'hr', md: z });
        i++;
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(z)) {
        const buf = [];
        while (i < zeilen.length && /^\s*\|.*\|\s*$/.test(zeilen[i])) buf.push(zeilen[i++]);
        out.push({ typ: 'tabelle', md: buf.join('\n') });
        continue;
      }
      if (/^\s*>/.test(z)) {
        const buf = [];
        while (i < zeilen.length && /^\s*>/.test(zeilen[i])) buf.push(zeilen[i++]);
        const hinweis = /^\s*>\s?\[!(WICHTIG|ACHTUNG|HINWEIS|TIPP)\]/i.test(buf[0]);
        out.push({ typ: hinweis ? 'hinweis' : 'zitat', md: buf.join('\n') });
        continue;
      }
      if (UL.test(z) || OL.test(z)) {
        const re = OL.test(z) ? OL : UL;
        const buf = [];
        while (i < zeilen.length && (re.test(zeilen[i]) || (!leer(zeilen[i]) && /^\s{2,}\S/.test(zeilen[i])))) buf.push(zeilen[i++]);
        const items = buf.filter((l) => re.test(l)).map((l) => l.replace(re, '').trim());
        const alleDoks = re === UL && items.every((it) => {
          const m = it.match(/^\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)$/);
          return m && istDokument(m[2]);
        });
        out.push({ typ: alleDoks ? 'doks' : 'liste', md: buf.join('\n') });
        continue;
      }
      const buf = [];
      while (i < zeilen.length && !leer(zeilen[i]) && (buf.length === 0 || !startetBlock(zeilen[i]))) buf.push(zeilen[i++]);
      const text = buf.join('\n');
      if (/!\[/.test(text)) {
        const rest = text.replace(BILD_MIT_LINK, '').replace(/\s+/g, '');
        out.push({ typ: rest === '' ? 'bilder' : 'bildtext', md: text });
      } else out.push({ typ: 'p', md: text });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // HTML (bearbeiteter Abschnitt) → Markdown
  // -------------------------------------------------------------------------
  function inlineMd(node) {
    let s = '';
    for (const k of node.childNodes) {
      if (k.nodeType === 3) {
        s += k.nodeValue.replace(/ /g, ' ').replace(/\n/g, ' ');
        continue;
      }
      if (k.nodeType !== 1) continue;
      const tag = k.tagName;
      if (tag === 'BR') {
        s += '\n';
        continue;
      }
      if (tag === 'IMG') {
        s += `![${k.getAttribute('alt') || ''}](${k.dataset.src || k.getAttribute('src')})`;
        continue;
      }
      const innen = inlineMd(k);
      const stil = k.getAttribute('style') || '';
      const fett = tag === 'STRONG' || tag === 'B' || /font-weight:\s*(bold|[6-9]00)/.test(stil);
      const kursiv = tag === 'EM' || tag === 'I' || /font-style:\s*italic/.test(stil);
      if (tag === 'A') {
        const href = k.dataset.href || k.getAttribute('href') || '';
        s += href ? `[${innen}](${href})` : innen;
      } else if (tag === 'CODE') s += '`' + k.textContent + '`';
      else if (fett || kursiv) {
        // Leerzeichen am Rand nach außen ziehen („** text**“ wäre kein Fett)
        const m = innen.match(/^(\s*)([\s\S]*?)(\s*)$/);
        if (!m[2]) s += innen;
        else {
          let t = m[2];
          if (kursiv) t = `_${t}_`;
          if (fett) t = `**${t}**`;
          s += m[1] + t + m[3];
        }
      } else s += innen; // span, font, u … → nur der Text
    }
    return s;
  }

  function blockMd(el) {
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) {
      const t = inlineMd(el).replace(/\n/g, ' ').trim();
      return t ? `${'#'.repeat(Number(tag[1]))} ${t}` : '';
    }
    if (tag === 'UL' || tag === 'OL') {
      const zeilen = [];
      let n = Number(el.getAttribute('start')) || 1; // Liste kann z. B. bei „9.“ beginnen
      const punkte = (liste, tiefe) => {
        for (const li of liste.children) {
          if (li.tagName !== 'LI') continue;
          const kopie = li.cloneNode(true);
          const unter = [...kopie.querySelectorAll(':scope > ul, :scope > ol')];
          unter.forEach((u) => u.remove());
          const t = inlineMd(kopie).trim().replace(/\n/g, '\n  ');
          if (t) zeilen.push(`${tag === 'OL' && tiefe === 0 ? `${n++}.` : '-'} ${t}`);
          [...li.querySelectorAll(':scope > ul, :scope > ol')].forEach((u) => punkte(u, tiefe + 1)); // Unterpunkte (vom Browser) werden flach
        }
      };
      punkte(el, 0);
      return zeilen.join('\n');
    }
    if (tag === 'BLOCKQUOTE') return inlineMd(el).trim().split('\n').map((l) => `> ${l}`).join('\n');
    // P, DIV und alles andere → Absatz
    return inlineMd(el).replace(/[ \t]+\n/g, '\n').trim();
  }

  /**
   * Browser verschachteln beim Bearbeiten manchmal Blöcke (z. B. <p><ul>…</ul></p> nach „Liste“).
   * Dann werden die Teile einzeln umgewandelt: Text-Stücke als Absatz, Blöcke als Block.
   */
  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE)$/;
  function abschnittMd(el) {
    if (!/^(P|DIV)$/.test(el.tagName) || ![...el.children].some((k) => BLOCK.test(k.tagName))) return blockMd(el);
    const teile = [];
    let lauf = document.createElement('p');
    const fertig = () => {
      const t = blockMd(lauf);
      if (t.trim()) teile.push(t);
      lauf = document.createElement('p');
    };
    for (const k of [...el.childNodes]) {
      if (k.nodeType === 1 && BLOCK.test(k.tagName)) {
        fertig();
        const t = abschnittMd(k);
        if (t.trim()) teile.push(t);
      } else lauf.appendChild(k.cloneNode(true));
    }
    fertig();
    return teile.join('\n\n');
  }

  // -------------------------------------------------------------------------
  // Bausteine: Beschriftung, Vorschau und Formular zum Bearbeiten
  // -------------------------------------------------------------------------
  const BAUSTEIN_NAME = {
    bilder: 'Bilder',
    bildtext: 'Text mit Bildern',
    tabelle: 'Tabelle',
    hinweis: 'Hinweisbox',
    doks: 'Dokumente (PDF)',
    zitat: 'Zitat',
    hr: 'Trennlinie',
    html: 'Sonderformat',
  };

  function bilderLesen(md) {
    const liste = [];
    const re = new RegExp(BILD_MIT_LINK.source, 'g');
    let m;
    while ((m = re.exec(md))) liste.push({ alt: m[1], src: m[2], link: m[4] || '' });
    return liste;
  }
  const bilderSchreiben = (liste) => liste.map((b) => (b.link ? `[![${b.alt}](${b.src})](${b.link})` : `![${b.alt}](${b.src})`)).join(' ');

  function hinweisLesen(md) {
    const zeilen = md.split('\n').map((l) => l.replace(/^\s*>\s?/, ''));
    const m = zeilen[0].match(/^\[!(\w+)\]\s*(.*)$/);
    return { art: (m?.[1] || 'HINWEIS').toUpperCase(), titel: m?.[2] || '', text: zeilen.slice(1).join('\n') };
  }
  const hinweisSchreiben = ({ art, titel, text }) =>
    [`> [!${art}]${titel ? ' ' + titel : ''}`, ...String(text || '').replace(/\r/g, '').split('\n').map((l) => (l ? `> ${l}` : '>'))].join('\n').replace(/\n>$/, '');

  function tabelleLesen(md) {
    const zeilen = md.split('\n').filter((l) => l.trim());
    const zelle = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const kopf = zeilen.length > 1 && /^\s*\|?\s*:?-{2,}/.test(zeilen[1]);
    const rows = zeilen.filter((_, i) => !(kopf && i === 1)).map(zelle);
    return { kopf, rows };
  }
  function tabelleSchreiben({ kopf, rows }) {
    const breite = Math.max(1, ...rows.map((r) => r.length));
    const zeile = (r) => `| ${Array.from({ length: breite }, (_, i) => String(r[i] ?? '').replace(/\|/g, '/').trim()).join(' | ')} |`;
    const out = rows.map(zeile);
    if (kopf && out.length) out.splice(1, 0, `|${Array.from({ length: breite }, () => '---').join('|')}|`);
    return out.join('\n');
  }

  function doksLesen(md) {
    return md
      .split('\n')
      .map((l) => l.replace(UL, '').trim().match(/^\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)$/))
      .filter(Boolean)
      .map((m) => ({ titel: m[1], url: m[2] }));
  }
  const doksSchreiben = (liste) => liste.map((d) => `- [${d.titel}](${d.url})`).join('\n');

  /** Kleines Formular-Fenster. inhalt(form) baut es auf, fertig(form) liefert neues Markdown (oder null). */
  function dialog(titel, html, binden, fertig, hinweis = '') {
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'form-dialog ed-dialog te-dialog';
      dlg.innerHTML = `<form method="dialog" class="ed-form"><h2>${esc(titel)}</h2>${hinweis ? `<p class="muted small">${hinweis}</p>` : ''}<div class="te-dialog-inhalt">${html}</div>
        <div class="stack-actions"><button class="btn btn-primary" value="ok">Übernehmen</button><button class="btn btn-secondary" value="cancel" formnovalidate>Abbrechen</button></div></form>`;
      document.body.appendChild(dlg);
      const form = dlg.querySelector('form');
      binden?.(form);
      dlg.addEventListener('close', () => {
        const ok = dlg.returnValue === 'ok';
        const erg = ok ? fertig(form) : null;
        dlg.remove();
        resolve(erg);
      });
      dlg.showModal();
    });
  }

  // -------------------------------------------------------------------------
  // Der Editor
  // -------------------------------------------------------------------------
  function erstelle(box, opt) {
    const render = (md) => opt.renderMarkdown(md).replace(/(src|href)="\/(?!\/)/g, `$1="${opt.basis || ''}/`);
    const orig = new WeakMap(); // Abschnitt → { html, md } beim Laden (für verlustfreies Zurückschreiben)

    box.classList.add('te');
    box.innerHTML = `
      <div class="te-leiste" role="toolbar" aria-label="Formatierung">
        <span class="te-gruppe">
          <button type="button" data-cmd="fett" title="Fett (Strg/⌘ + B)"><b>F</b></button>
          <button type="button" data-cmd="kursiv" title="Kursiv (Strg/⌘ + I)"><i>K</i></button>
          <button type="button" data-cmd="ueberschrift" title="Zwischenüberschrift ein/aus">Überschrift</button>
          <button type="button" data-cmd="liste" title="Aufzählung ein/aus">• Liste</button>
          <button type="button" data-cmd="link" title="Markierten Text verlinken">Link</button>
        </span>
        <span class="te-gruppe">
          <button type="button" data-cmd="bilder" title="Fotos hochladen und einfügen">＋ Fotos</button>
          <button type="button" data-cmd="pdf" title="PDF hochladen und einfügen">＋ PDF</button>
          <button type="button" data-cmd="hinweis" title="Farbige Hinweisbox einfügen">＋ Hinweisbox</button>
          <button type="button" data-cmd="tabelle" title="Tabelle einfügen">＋ Tabelle</button>
        </span>
        <button type="button" class="te-quelltext" data-cmd="quelltext" title="Für Fortgeschrittene: den Text als Markdown-Quelltext bearbeiten" aria-pressed="false">Quelltext</button>
      </div>
      <div class="te-flaeche" contenteditable="true" spellcheck="true" lang="de" role="textbox" aria-multiline="true"></div>
      <textarea class="te-roh" spellcheck="true" lang="de" hidden></textarea>`;
    const flaeche = box.querySelector('.te-flaeche');
    const roh = box.querySelector('.te-roh');
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, false);
    } catch {}

    // ---- Aufbauen -----------------------------------------------------------
    function bausteinEl(typ, md) {
      const el = document.createElement('div');
      el.className = `te-baustein te-baustein--${typ}`;
      el.contentEditable = 'false';
      el._md = md;
      el._typ = typ;
      zeichneBaustein(el);
      return el;
    }
    function zeichneBaustein(el) {
      const anzahl = el._typ === 'bilder' ? ` (${bilderLesen(el._md).length})` : el._typ === 'doks' ? ` (${doksLesen(el._md).length})` : '';
      el.innerHTML = `<div class="te-b-kopf"><span class="te-b-name">${esc(BAUSTEIN_NAME[el._typ] || 'Baustein')}${anzahl}</span>
        <span class="te-b-tools"><button type="button" data-b="bearbeiten">Bearbeiten</button><button type="button" data-b="hoch" title="Nach oben">↑</button><button type="button" data-b="runter" title="Nach unten">↓</button><button type="button" data-b="weg" title="Entfernen">✕</button></span></div>
        <div class="te-b-inhalt">${el._typ === 'hr' ? '<hr>' : render(el._md)}</div>`;
      el.querySelectorAll('img').forEach((img) => (img.onerror = () => img.classList.add('te-fehlt')));
      el.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
    }
    function textEl(typ, md) {
      const tmp = document.createElement('div');
      tmp.innerHTML = opt.renderMarkdown(md);
      const el = tmp.firstElementChild || document.createElement('p');
      el.removeAttribute('id');
      // Links/Bilder: echte Adresse merken, angezeigt wird sie mit Unterordner
      el.querySelectorAll('a').forEach((a) => {
        a.dataset.href = a.getAttribute('href');
        a.removeAttribute('target');
        a.removeAttribute('rel');
        a.removeAttribute('class');
        a.removeAttribute('data-doc');
      });
      el.querySelectorAll('img').forEach((img) => {
        img.dataset.src = img.getAttribute('src');
        img.src = `${opt.basis || ''}${img.dataset.src}`;
      });
      return el;
    }
    function setze(md) {
      flaeche.innerHTML = '';
      for (const b of zerlege(md)) {
        const el = ['p', 'h', 'liste'].includes(b.typ) ? textEl(b.typ, b.md) : bausteinEl(b.typ, b.md);
        flaeche.appendChild(el);
        if (!el._typ) orig.set(el, { html: el.innerHTML, tag: el.tagName, md: b.md });
      }
      raender();
    }
    /** Vor, zwischen und nach Bausteinen muss man schreiben können → leere Absätze ergänzen. */
    function raender() {
      const kinder = [...flaeche.children];
      if (!kinder.length || kinder[0]._typ) flaeche.prepend(document.createElement('p'));
      for (const k of [...flaeche.children]) {
        if (k._typ && (!k.nextElementSibling || k.nextElementSibling._typ)) k.after(document.createElement('p'));
      }
      flaeche.querySelectorAll(':scope > p:empty').forEach((p) => (p.innerHTML = '<br>'));
    }
    /** Lose Texte (z. B. nach dem Löschen) in Absätze packen; Browser-<div> wie Absätze behandeln. */
    function aufraeumen() {
      for (const k of [...flaeche.childNodes]) {
        if (k.nodeType === 3 ? k.nodeValue.trim() : k.nodeType === 1 && !/^(P|DIV|H[1-6]|UL|OL|BLOCKQUOTE)$/.test(k.tagName) && !k._typ) {
          const p = document.createElement('p');
          k.before(p);
          p.appendChild(k);
        }
      }
    }

    // ---- Markdown erzeugen ---------------------------------------------------
    function wert() {
      if (!roh.hidden) return roh.value;
      const teile = [];
      for (const el of flaeche.children) {
        if (el._typ) {
          teile.push(el._md);
          continue;
        }
        const o = orig.get(el);
        const md = o && o.html === el.innerHTML && o.tag === el.tagName ? o.md : abschnittMd(el);
        if (md.trim()) teile.push(md);
      }
      return teile.join('\n\n') + (teile.length ? '\n' : '');
    }
    let letzter = null;
    function gemeldet() {
      const md = wert();
      if (md === letzter) return;
      letzter = md;
      opt.beiAenderung?.(md);
    }
    /** Änderung an einem Baustein (kein Tippen) → wie eine Eingabe melden. */
    const meldeEingabe = () => {
      gemeldet();
      box.dispatchEvent(new Event('input', { bubbles: true }));
    };

    flaeche.addEventListener('input', () => {
      aufraeumen();
      gemeldet();
    });
    // Einfügen aus Word/Webseiten: nur der Text (sonst kommen fremde Schriften und Farben mit)
    flaeche.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    });
    flaeche.addEventListener('drop', (e) => e.preventDefault());

    // ---- Werkzeugleiste ------------------------------------------------------
    const leiste = box.querySelector('.te-leiste');
    leiste.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault(); // Markierung im Text behalten
    });
    /** Abschnitt (direktes Kind der Fläche), in dem gerade der Cursor steht. */
    function aktuellerAbschnitt() {
      const sel = getSelection();
      let n = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
      while (n && n.parentNode !== flaeche) n = n.parentNode;
      return n && n.parentNode === flaeche ? n : null;
    }
    function einfuegen(el, nach) {
      if (nach && nach.parentNode === flaeche) nach.after(el);
      else flaeche.appendChild(el);
      raender();
      meldeEingabe();
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    leiste.addEventListener('click', async (e) => {
      const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
      if (!cmd) return;
      if (cmd === 'quelltext') return umschalten();
      if (!roh.hidden) return opt.toast?.('Bitte zuerst „Quelltext“ wieder ausschalten.', true);
      const hier = aktuellerAbschnitt();
      if (cmd === 'fett') document.execCommand('bold');
      if (cmd === 'kursiv') document.execCommand('italic');
      if (cmd === 'ueberschrift') document.execCommand('formatBlock', false, hier && /^H\d$/.test(hier.tagName) ? 'p' : 'h2');
      if (cmd === 'liste') document.execCommand('insertUnorderedList');
      if (cmd === 'link') {
        const sel = getSelection();
        const a = sel.anchorNode?.parentElement?.closest('a');
        if (a && flaeche.contains(a)) {
          const neu = prompt('Adresse des Links ändern (leer = Link entfernen):', a.dataset.href || a.getAttribute('href'));
          if (neu === null) return;
          if (neu.trim()) {
            a.dataset.href = neu.trim();
            a.setAttribute('href', neu.trim());
          } else a.replaceWith(...a.childNodes);
        } else {
          if (sel.isCollapsed) return opt.toast?.('Bitte zuerst den Text markieren, der zum Link werden soll.', true);
          const url = prompt('Adresse des Links:\n• andere Website: https://…\n• Seite dieser Website: z. B. /termine/ oder /kontakt/');
          if (!url?.trim()) return;
          document.execCommand('createLink', false, url.trim());
          flaeche.querySelectorAll('a:not([data-href])').forEach((x) => (x.dataset.href = x.getAttribute('href')));
        }
      }
      if (cmd === 'bilder') {
        const neu = [];
        opt.waehleDatei('image/*', (url, file) => {
          neu.push({ alt: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), src: url, link: '' });
          clearTimeout(einfuegen.t);
          einfuegen.t = setTimeout(() => einfuegen(bausteinEl('bilder', bilderSchreiben(neu.splice(0))), hier), 300);
        }, true);
      }
      if (cmd === 'pdf') opt.waehleDatei('application/pdf', (url, file) => einfuegen(bausteinEl('doks', doksSchreiben([{ titel: file.name.replace(/\.[^.]+$/, ''), url }])), hier));
      if (cmd === 'hinweis') {
        const md = await bearbeiteHinweis(hinweisSchreiben({ art: 'HINWEIS', titel: '', text: '' }));
        if (md) einfuegen(bausteinEl('hinweis', md), hier);
      }
      if (cmd === 'tabelle') {
        const md = await bearbeiteTabelle(tabelleSchreiben({ kopf: true, rows: [['Spalte 1', 'Spalte 2'], ['', '']] }));
        if (md) einfuegen(bausteinEl('tabelle', md), hier);
      }
      if (['fett', 'kursiv', 'ueberschrift', 'liste', 'link'].includes(cmd)) {
        aufraeumen();
        gemeldet();
        box.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });

    // ---- Bausteine bedienen --------------------------------------------------
    flaeche.addEventListener('click', async (e) => {
      const knopf = e.target.closest('[data-b]');
      const el = e.target.closest('.te-baustein');
      if (!knopf || !el) return;
      e.preventDefault();
      const was = knopf.dataset.b;
      if (was === 'weg') {
        if (!confirm(`${BAUSTEIN_NAME[el._typ] || 'Baustein'} wirklich entfernen?`)) return;
        el.remove();
      }
      if (was === 'hoch') {
        let v = el.previousElementSibling;
        while (v && !v._typ && !v.textContent.trim() && v.previousElementSibling) v = v.previousElementSibling; // leere Absätze überspringen
        if (v) v.before(el);
      }
      if (was === 'runter') {
        let n = el.nextElementSibling;
        while (n && !n._typ && !n.textContent.trim() && n.nextElementSibling) n = n.nextElementSibling;
        if (n) n.after(el);
      }
      if (was === 'bearbeiten') {
        const neu = await (el._typ === 'hinweis'
          ? bearbeiteHinweis(el._md)
          : el._typ === 'bilder'
            ? bearbeiteBilder(el._md)
            : el._typ === 'tabelle'
              ? bearbeiteTabelle(el._md)
              : el._typ === 'doks'
                ? bearbeiteDoks(el._md)
                : bearbeiteRoh(el._md, BAUSTEIN_NAME[el._typ]));
        if (neu === null || neu === undefined) return;
        if (!neu.trim()) el.remove();
        else {
          el._md = neu;
          zeichneBaustein(el);
        }
      }
      raender();
      meldeEingabe();
    });

    // ---- Formulare für Bausteine ---------------------------------------------
    function bearbeiteHinweis(md) {
      const h = hinweisLesen(md);
      return dialog(
        'Hinweisbox',
        `<label class="ed-field"><span>Art</span><select name="art">${Object.entries(HINWEIS_ARTEN).map(([k, l]) => `<option value="${k}"${k === h.art ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
         <label class="ed-field"><span>Überschrift</span><input name="titel" value="${esc(h.titel)}" placeholder="z. B. Neue Kinder sind jederzeit willkommen"></label>
         <label class="ed-field"><span>Text</span><textarea name="text" rows="5">${esc(h.text)}</textarea><small>Fett: **so**. Link: [Text](/kontakt/)</small></label>`,
        null,
        (f) => hinweisSchreiben({ art: f.art.value, titel: f.titel.value.trim(), text: f.text.value.trim() })
      );
    }
    function bearbeiteBilder(md) {
      const liste = bilderLesen(md);
      return dialog(
        'Bilder',
        `<div class="te-bilder"></div><p><button type="button" class="btn btn-small btn-secondary" data-mehr>＋ Weitere Fotos hochladen</button></p>`,
        (f) => {
          const box_ = f.querySelector('.te-bilder');
          const zeichne = () => {
            box_.innerHTML = liste
              .map(
                (b, i) => `<div class="te-bild"><img src="${esc((opt.basis || '') + b.src)}" alt=""><label class="ed-field"><span>Bildbeschreibung</span><input data-i="${i}" value="${esc(b.alt)}"></label>
                <span class="te-b-tools"><button type="button" data-hoch="${i}" title="Nach vorne">↑</button><button type="button" data-runter="${i}" title="Nach hinten">↓</button><button type="button" data-weg="${i}" title="Entfernen">✕</button></span></div>`
              )
              .join('') || '<p class="muted">Keine Bilder mehr – „Übernehmen“ entfernt den Baustein.</p>';
          };
          zeichne();
          box_.addEventListener('input', (e) => e.target.dataset.i && (liste[e.target.dataset.i].alt = e.target.value));
          box_.addEventListener('click', (e) => {
            const t = e.target.closest('button');
            if (!t) return;
            const i = Number(t.dataset.hoch ?? t.dataset.runter ?? t.dataset.weg);
            if (t.dataset.weg != null) liste.splice(i, 1);
            if (t.dataset.hoch != null && i > 0) [liste[i - 1], liste[i]] = [liste[i], liste[i - 1]];
            if (t.dataset.runter != null && i < liste.length - 1) [liste[i + 1], liste[i]] = [liste[i], liste[i + 1]];
            zeichne();
          });
          f.querySelector('[data-mehr]').onclick = () =>
            opt.waehleDatei('image/*', (url, file) => {
              liste.push({ alt: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), src: url, link: '' });
              zeichne();
            }, true);
        },
        () => bilderSchreiben(liste),
        'Mehrere Fotos erscheinen auf der Website als Galerie, ab 3 Fotos auch im Fotoalbum. Die Beschreibung hilft blinden Menschen und erscheint in der Großansicht.'
      );
    }
    function bearbeiteTabelle(md) {
      const t = tabelleLesen(md);
      return dialog(
        'Tabelle',
        `<label class="ed-check"><input type="checkbox" name="kopf"${t.kopf ? ' checked' : ''}> Erste Zeile ist die Überschrift</label><div class="te-tabelle"></div>
         <p class="stack-actions"><button type="button" class="btn btn-small btn-secondary" data-zeile>＋ Zeile</button><button type="button" class="btn btn-small btn-secondary" data-spalte>＋ Spalte</button></p>`,
        (f) => {
          const box_ = f.querySelector('.te-tabelle');
          const zeichne = () => {
            const breite = Math.max(1, ...t.rows.map((r) => r.length));
            box_.innerHTML = `<table>${t.rows
              .map(
                (r, i) =>
                  `<tr>${Array.from({ length: breite }, (_, j) => `<td><input data-r="${i}" data-c="${j}" value="${esc(r[j] ?? '')}"${t.kopf && i === 0 ? ' class="te-kopfzelle"' : ''}></td>`).join('')}<td><button type="button" data-weg="${i}" title="Zeile entfernen">✕</button></td></tr>`
              )
              .join('')}</table>`;
          };
          zeichne();
          box_.addEventListener('input', (e) => {
            const { r, c } = e.target.dataset;
            if (r != null) t.rows[r][c] = e.target.value;
          });
          box_.addEventListener('click', (e) => {
            const b = e.target.closest('[data-weg]');
            if (b) {
              t.rows.splice(Number(b.dataset.weg), 1);
              zeichne();
            }
          });
          f.kopf.onchange = () => {
            t.kopf = f.kopf.checked;
            zeichne();
          };
          f.querySelector('[data-zeile]').onclick = () => {
            t.rows.push(Array.from({ length: Math.max(1, ...t.rows.map((r) => r.length)) }, () => ''));
            zeichne();
            box_.querySelector('tr:last-child input')?.focus();
          };
          f.querySelector('[data-spalte]').onclick = () => {
            t.rows.forEach((r) => r.push(''));
            zeichne();
          };
        },
        () => (t.rows.length ? tabelleSchreiben(t) : ''),
        'Neue Zeilen erscheinen unten. Leere Tabelle = Baustein wird entfernt.'
      );
    }
    function bearbeiteDoks(md) {
      const liste = doksLesen(md);
      return dialog(
        'Dokumente (PDF)',
        `<div class="te-doks"></div><p><button type="button" class="btn btn-small btn-secondary" data-mehr>＋ Weiteres PDF hochladen</button></p>`,
        (f) => {
          const box_ = f.querySelector('.te-doks');
          const zeichne = () => {
            box_.innerHTML = liste
              .map((d, i) => `<div class="te-dok"><label class="ed-field"><span>Name des Dokuments</span><input data-i="${i}" value="${esc(d.titel)}"></label><span class="te-b-tools"><button type="button" data-weg="${i}" title="Entfernen">✕</button></span></div>`)
              .join('') || '<p class="muted">Keine Dokumente mehr – „Übernehmen“ entfernt den Baustein.</p>';
          };
          zeichne();
          box_.addEventListener('input', (e) => e.target.dataset.i && (liste[e.target.dataset.i].titel = e.target.value));
          box_.addEventListener('click', (e) => {
            const b = e.target.closest('[data-weg]');
            if (b) {
              liste.splice(Number(b.dataset.weg), 1);
              zeichne();
            }
          });
          f.querySelector('[data-mehr]').onclick = () =>
            opt.waehleDatei('application/pdf', (url, file) => {
              liste.push({ titel: file.name.replace(/\.[^.]+$/, ''), url });
              zeichne();
            });
        },
        () => doksSchreiben(liste)
      );
    }
    function bearbeiteRoh(md, name) {
      return dialog(
        name || 'Baustein',
        `<label class="ed-field"><span>Inhalt (Markdown)</span><textarea name="roh" rows="10" class="te-mono">${esc(md)}</textarea></label>`,
        null,
        (f) => f.roh.value,
        'Dieser Baustein hat ein besonderes Format. Bitte vorsichtig ändern – das Ergebnis sehen Sie rechts in der Vorschau.'
      );
    }

    // ---- Quelltext (für Fortgeschrittene) ------------------------------------
    function umschalten() {
      const knopf = leiste.querySelector('[data-cmd="quelltext"]');
      if (roh.hidden) {
        roh.value = wert();
        roh.hidden = false;
        flaeche.hidden = true;
        knopf.setAttribute('aria-pressed', 'true');
        leiste.classList.add('te-leiste--roh');
        roh.style.height = 'auto';
        roh.style.height = `${Math.max(240, roh.scrollHeight + 4)}px`;
      } else {
        const md = roh.value;
        roh.hidden = true;
        flaeche.hidden = false;
        knopf.setAttribute('aria-pressed', 'false');
        leiste.classList.remove('te-leiste--roh');
        setze(md);
        gemeldet();
      }
    }
    roh.addEventListener('input', () => gemeldet());

    setze(opt.md || '');
    letzter = wert();
    return { wert, setze };
  }

  window.RedaktionTexteditor = { erstelle, zerlege, blockMd }; // blockMd nur für Tests
})();
