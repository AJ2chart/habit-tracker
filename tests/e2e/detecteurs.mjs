// Détecteurs du contrôle visuel, exécutés dans la page (vérifiés par la partie « selftest »).
// ——— Détecteurs (exécutés dans la page) ———
export function detect() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const label = (el) => {
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
    return `${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''} « ${t.slice(0, 60)} »`;
  };
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Partie réellement visible : un ancêtre qui masque le débordement (overflow hidden/clip) coupe ce qui dépasse.
  // Ce qui est coupé ainsi n'est pas « hors écran » : c'est le détecteur « texte coupé en silence » qui s'en charge.
  const clipBox = (el, r, includeSelf = false) => {
    let left = r.left;
    let right = r.right;
    for (let p = includeSelf ? el : el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') {
        const pr = p.getBoundingClientRect();
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
    }
    return { left, right };
  };
  const scrollsX = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };

  // 1. La page ou un panneau défile de côté.
  const root = document.scrollingElement;
  if (root.scrollWidth > root.clientWidth + 1) out.push(['défilement latéral', `page : ${root.scrollWidth} > ${root.clientWidth}`]);
  for (const el of document.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    // Tout panneau qui défile de côté est signalé, sauf s'il est marqué comme voulu dans le code (data-defile="lateral",
    // ex. la rangée de pastilles du Journal) ; la page entière, elle, ne doit jamais défiler de côté.
    if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1 && el.dataset.defile !== 'lateral') out.push(['défilement latéral', `panneau ${label(el)} : ${el.scrollWidth} > ${el.clientWidth}`]);
  }

  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || scrollsX(el)) continue;
    // Lot 44b : le décor du ciel (soleil au bord de l'écran, halo) dépasse exprès de son cadre ; il ne porte aucun texte.
    if (el.closest('[data-decor="ciel"]') && !el.closest('[data-decor="ciel"]').innerText.trim()) continue;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    // 2. Bloc qui sort de l'écran.
    const vis = clipBox(el, r);
    if (vis.right > vw + 1 || vis.left < -1) out.push(['débordement bloc', `${label(el)} : ${Math.round(r.left)}→${Math.round(r.right)} (largeur ${vw})`]);
    // 2b. Bloc rogné en silence par un conteneur qui masque le débordement (ex. carte aux coins arrondis) :
    // ni hors écran ni texte du conteneur, il échappait aux autres détecteurs (vu : marque « habitude » coupée
    // au bord de la carte « À faire »). Seul le premier élément rogné est signalé, pas chacun de ses enfants.
    const cut = (box, v) => box.right > v.right + 1 || box.left < v.left - 1;
    const parent = el.parentElement;
    const parentCut = parent && parent !== document.body && cut(parent.getBoundingClientRect(), clipBox(parent, parent.getBoundingClientRect()));
    // Exception prévue : un morceau de texte coupé par son propre texte qui affiche « … » (la coupure se voit).
    const ps = parent && getComputedStyle(parent);
    const shownCut = s.display === 'inline' && ps && (ps.textOverflow === 'ellipsis' || (ps.webkitLineClamp && ps.webkitLineClamp !== 'none'));
    if (vis.right > vis.left && cut(r, vis) && !parentCut && !shownCut) out.push(['bloc coupé en silence', `${label(el)} : ${Math.round(r.left)}→${Math.round(r.right)}, visible ${Math.round(vis.left)}→${Math.round(vis.right)}`]);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const hidesX = s.overflowX === 'hidden' || s.overflowX === 'clip';
    const hidesY = s.overflowY === 'hidden' || s.overflowY === 'clip';
    const ellipsis = s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
    const cutX = el.scrollWidth > el.clientWidth + 1;
    const cutY = el.scrollHeight > el.clientHeight + 1;
    // 3. Texte coupé en silence par un conteneur qui masque le débordement.
    if (hasText && ((hidesX && cutX) || (hidesY && cutY)) && !ellipsis) out.push(['texte coupé en silence', label(el)]);
    // 4. Texte court coupé par des points de suspension.
    if (hasText && ellipsis && (cutX || cutY)) {
      const txt = el.innerText.trim();
      if (txt.length <= 24) out.push(['texte court tronqué', `${label(el)} (largeur ${Math.round(r.width)} px)`]);
    }
    // 4 bis. Indication d'un champ vide plus large que le champ : le navigateur la coupe sans rien signaler (vu au lot 44b,
    // « Ajouter une tâche » dans la demi-colonne).
    if (el.tagName === 'INPUT' && el.placeholder && !el.value) {
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const [need, room] = [pen.measureText(el.placeholder).width, el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)];
      if (need > room + 1) out.push(['indication coupée', `« ${el.placeholder} » : ${Math.round(need)} px pour ${Math.round(room)}`]);
    }
    // 5. Mot qui sort de son cadre (texte plus large que son bloc, sans être masqué).
    if (hasText && !hidesX && el.scrollWidth > el.clientWidth + 1 && s.display !== 'inline') out.push(['mot qui déborde', `${label(el)} : ${el.scrollWidth} > ${el.clientWidth}`]);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.textContent.trim() || !n.parentElement || !visible(n.parentElement) || scrollsX(n.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rr = range.getBoundingClientRect();
    const tv = clipBox(n.parentElement, rr, true); // le texte est coupé par son propre bloc aussi
    if (rr.width && (tv.right > vw + 1 || tv.left < -1)) out.push(['texte hors écran', `${label(n.parentElement)} : ${Math.round(rr.left)}→${Math.round(rr.right)}`]);
  }

  // 6a. Bouton avec du texte en pilule (lot 40) : une seule forme, le rectangle arrondi. Les boutons ronds à icône
  // (aussi larges que hauts) et les étiquettes de jour (moins de 28 px de haut) ne sont pas concernés.
  for (const el of document.querySelectorAll('[role=button], button')) {
    if (!visible(el) || !/[\p{L}\d]/u.test(el.innerText)) continue;
    const s = getComputedStyle(el);
    const { width, height } = el.getBoundingClientRect();
    const drawn = parseFloat(s.borderTopWidth) > 0 || s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    if (drawn && height >= 28 && width > height * 1.2 && parseFloat(s.borderTopLeftRadius) >= height / 2 - 1) out.push(['bouton en pilule', `${label(el)} : arrondi ${s.borderTopLeftRadius} pour ${Math.round(height)} px de haut`]);
  }

  // 6b. Analyse : contraste d'au moins 4,5 entre chaque texte et son fond (lot 40 : rouge des baisses à 4,2). Sur un
  // dégradé, la couleur la moins favorable compte ; s'il descend tout droit, seulement celles derrière le texte (lot 49 :
  // titre en haut d'un ciel sombre jugé sur l'orange du bas).
  if (/^\/analyse/.test(location.pathname) || document.body.dataset.contraste) {
    const colors = (css) => (css.match(/rgba?\([^)]+\)/g) ?? []).map((x) => x.match(/[\d.]+/g).map(Number)).filter((x) => (x[3] ?? 1) === 1);
    const lum = (rgb) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (rgb[i] / 255 <= 0.04045 ? rgb[i] / 255 / 12.92 : ((rgb[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
    const behind = (css, box, text) => {
      const stops = [...css.matchAll(/(rgb\([^)]+\)) ([\d.]+)%/g)].map((m) => ({ at: Number(m[2]) / 100, rgb: m[1].match(/[\d.]+/g).map(Number) }));
      if (!/^linear-gradient\((180deg, )?rgb\(/.test(css) || stops.length < 2 || stops.length !== colors(css).length) return colors(css);
      const at = (y) => {
        const i = stops.findIndex((x) => x.at >= y);
        if (i <= 0) return stops.at(i).rgb; // avant le premier repère, ou après le dernier (-1)
        const [a, b] = [stops[i - 1], stops[i]];
        return a.rgb.map((v, k) => v + ((b.rgb[k] - v) * (y - a.at)) / (b.at - a.at));
      };
      const [from, to] = [text.top, text.bottom].map((y) => (y - box.top) / box.height);
      return [at(from), ...stops.filter((x) => x.at > from && x.at < to).map((x) => x.rgb), at(to)];
    };
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      let opacity = 1;
      let backs = [];
      for (let p = el; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (!backs.length) {
          backs = behind(s.backgroundImage, p.getBoundingClientRect(), el.getBoundingClientRect());
          if (!backs.length) backs = colors(s.backgroundColor);
        }
        opacity *= Number(s.opacity);
      }
      const [r, g, b, a = 1] = getComputedStyle(el).color.match(/[\d.]+/g).map(Number);
      const worst = Math.min(...(backs.length ? backs : [[255, 255, 255]]).map((back) => {
        const seen = lum([r, g, b].map((v, i) => v * a * opacity + back[i] * (1 - a * opacity)));
        const under = lum(back);
        return (Math.max(seen, under) + 0.05) / (Math.min(seen, under) + 0.05);
      }));
      if (worst < 4.5) out.push(['contraste faible', `${label(el)} : ${worst.toFixed(2)} (4,5 au moins)`]);
    }
  }

  // 6. Textes cassés.
  const text = document.body.innerText;
  for (const [re, kind] of [
    [/\bundefined\b/g, 'texte « undefined »'],
    [/\bNaN\b/g, 'texte « NaN »'],
    // Vu au lot 57e1 : « Les réunir\u00a0? » écrit tel quel à l'écran (espace insécable mal notée dans le code).
    [/\\(u[0-9a-f]{4}|n\b)/gi, 'code affiché'],
    [/\[object Object\]/g, 'texte « [object Object] »'],
    [/\bnull\b/g, 'texte « null »'],
    [/\bInfinity\b/g, 'texte « Infinity »'],
    [/(?<!,)\b[01] (jours|nuits|créneaux|habitudes|notes|réveils|pages|fois les|semaines|mois cochés|séries)\b/g, 'pluriel faux'],
    // « 08:00 réveil » est une heure, pas « 00 réveils » ; « 0,5 réveil » et « 2,1 réveils » sont justes (lot 35).
    [/(?<![:,])\b([2-9]|\d{2,}) (jour|nuit|créneau|habitude|note|réveil|semaine)\b(?![-’'])/g, 'singulier faux'],
  ]) {
    const m = text.match(re);
    if (m) out.push([kind, [...new Set(m)].join(', ')]);
  }
  return out;
}
